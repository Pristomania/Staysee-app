/**
 * StaySee AI — Cost Control and API Usage Protection (Layer 7)
 *
 * Responsibilities:
 * - Token limit configuration per tier
 * - Rate limit enforcement (requests per user per day)
 * - Fallback provider chain
 * - Usage logging (fire-and-forget, non-blocking)
 * - Context size optimisation helpers
 * - Duplicate request detection via idempotency key
 *
 * All functions are server-side only. Nothing here is exposed to the client.
 *
 * Imported by: supabase/functions/staysee-chat/index.ts
 */

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import { APPROVED_MODEL_GPT4O } from "./approvedModels.ts";
import { PLANS, monthsPhrase } from "./plans.ts";
import { buildUsageLogRow, logOpenRouterUsage } from "./usageAnalytics.ts";
import { effectivePaidTier } from './paidAccess.ts';

// ── Tier definitions ──────────────────────────────────────────────────────────

export type UsageTier = "free" | "basic" | "premium";

interface TierConfig {
  maxTokensOutput: number;       // max completion tokens per request
  maxContextMessages: number;    // how many history messages to include
  maxMemoryItems: number;        // how many memory items to include
  dailyRequestLimit: number;     // hard cap per day
  monthlyTokenLimit: number;     // soft monthly cap
  temperature: number;           // temperature for this tier
}

export const TIER_CONFIG: Record<UsageTier, TierConfig> = {
  free: {
    // Tier ceiling — deep replies use full budget; auto-continue if still cut. Ceilings come from plans.ts.
    maxTokensOutput: PLANS.free.maxTokensOutput,
    maxContextMessages: 18,
    maxMemoryItems: 6,
    dailyRequestLimit: 50,
    monthlyTokenLimit: 200_000,
    temperature: 0.85,
  },
  basic: {
    maxTokensOutput: PLANS.basic.maxTokensOutput,
    maxContextMessages: 24,
    maxMemoryItems: 8,
    dailyRequestLimit: 200,
    monthlyTokenLimit: 1_000_000,
    temperature: 0.85,
  },
  premium: {
    maxTokensOutput: PLANS.premium.maxTokensOutput,
    maxContextMessages: 32,
    maxMemoryItems: 10,
    dailyRequestLimit: 1000,
    monthlyTokenLimit: 5_000_000,
    temperature: 0.82,
  },
};

// ── Fallback provider chain ───────────────────────────────────────────────────

export interface ProviderConfig {
  baseUrl: string;
  model: string;
  envKey: string;
  extraHeaders?: Record<string, string>;
}

// Order matters — first available key wins on fallback
export const FALLBACK_CHAIN: Array<{ provider: string; config: ProviderConfig }> = [
  {
    provider: "openrouter",
    config: {
      baseUrl: "https://openrouter.ai/api/v1",
      model: APPROVED_MODEL_GPT4O,
      envKey: "OPENROUTER_API_KEY",
      extraHeaders: { "HTTP-Referer": "https://staysee.app", "X-Title": "StaySee AI" },
    },
  },
  {
    provider: "openai",
    config: {
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      envKey: "OPENAI_API_KEY",
    },
  },
  {
    provider: "mistral",
    config: {
      baseUrl: "https://api.mistral.ai/v1",
      model: "mistral-small-latest",
      envKey: "MISTRAL_API_KEY",
    },
  },
];

export function findFallbackProvider(
  excludeProviders: string[]
): { provider: string; config: ProviderConfig } | null {
  for (const entry of FALLBACK_CHAIN) {
    if (excludeProviders.includes(entry.provider)) continue;
    const key = Deno.env.get(entry.config.envKey);
    if (key) return entry;
  }
  return null;
}

// ── IP velocity guard (spam / autoclicker protection) ────────────────────────

const ipRequestLog = new Map<string, number[]>();
const IP_WINDOW_MS = 60_000;   // 1 minute window
const IP_MAX_REQUESTS = 10;    // max requests per IP per minute
const MIN_MESSAGE_INTERVAL_MS = 4_000; // min 4s between messages from same IP

export function checkIpVelocity(ip: string): { allowed: boolean; reason?: string } {
  if (!ip || ip === "unknown") return { allowed: true };

  const now = Date.now();
  const timestamps = ipRequestLog.get(ip) ?? [];
  const recent = timestamps.filter((t) => now - t < IP_WINDOW_MS);

  // Too fast (autoclicker)
  if (recent.length > 0 && now - recent[recent.length - 1] < MIN_MESSAGE_INTERVAL_MS) {
    return { allowed: false, reason: "too_fast" };
  }

  // Too many (flood)
  if (recent.length >= IP_MAX_REQUESTS) {
    return { allowed: false, reason: "ip_flood" };
  }

  recent.push(now);
  ipRequestLog.set(ip, recent);

  // Cleanup stale IPs
  if (ipRequestLog.size > 2000) {
    for (const [k, ts] of ipRequestLog) {
      if (ts.every((t) => now - t > IP_WINDOW_MS)) ipRequestLog.delete(k);
    }
  }

  return { allowed: true };
}

// ── Idempotency / duplicate prevention ───────────────────────────────────────

// In-memory store for recent request hashes (cleared on cold start).
// Keeps the last 200 entries; edge function instances are short-lived.
const recentRequestHashes = new Map<string, number>();
const MAX_HASH_CACHE = 200;
const DEDUP_WINDOW_MS = 5_000; // 5 seconds

export function isDuplicateRequest(key: string): boolean {
  const now = Date.now();

  // Evict stale entries when cache grows
  if (recentRequestHashes.size >= MAX_HASH_CACHE) {
    for (const [k, ts] of recentRequestHashes) {
      if (now - ts > DEDUP_WINDOW_MS) recentRequestHashes.delete(k);
    }
  }

  const last = recentRequestHashes.get(key);
  if (last && now - last < DEDUP_WINDOW_MS) return true;

  recentRequestHashes.set(key, now);
  return false;
}

export function makeRequestKey(userId: string, message: string): string {
  // Simple hash: userId + first 120 chars of message
  return `${userId}::${message.slice(0, 120)}`;
}

// ── Rate limit check (DB-backed) ─────────────────────────────────────────────

export interface RateLimitResult {
  /** An account without limits (migration 088). */
  unlimited?: boolean;
  canRenewMessages?: boolean;
  allowed: boolean;
  tier: UsageTier;
  reason?: string;
  fromPack?: boolean;
}

export async function checkRateLimit(
  supabase: SupabaseClient,
  userId: string
): Promise<RateLimitResult> {
  const { data, error } = await supabase
    .from("user_usage_tiers")
    // The row is read whole: naming a column that an older database lacks would fail the check for everybody.
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) return { allowed: false, tier: "free", reason: "limit_check_error" };
  if (!data) return { allowed: false, tier: "free", reason: "missing_tier" };

  const tier = effectivePaidTier(data);

  if (data.is_suspended) {
    return { allowed: false, tier, reason: "suspended" };
  }

  // Marked as unlimited (migration 088): no daily guard either, as in reserve_ai_request.
  if (data.unlimited_usage === true) {
    return { allowed: true, tier, unlimited: true };
  }

  // Check if day has rolled over
  const dayReset = new Date(data.day_reset_at);
  const now = new Date();
  const dayExpired = now.getTime() - dayReset.getTime() > 24 * 60 * 60 * 1000;

  const usedToday = dayExpired ? 0 : (data.daily_requests_used ?? 0);
  const limit = data.access_source === 'purchase' && tier !== data.tier
    ? TIER_CONFIG[tier].dailyRequestLimit
    : data.daily_request_limit ?? TIER_CONFIG[tier].dailyRequestLimit;

  if (usedToday >= limit) {
    return { allowed: false, tier, reason: "daily_limit" };
  }

  return { allowed: true, tier };
}

// ── Usage counter increment (non-blocking, best-effort) ───────────────────────

export async function incrementUsage(
  supabase: SupabaseClient,
  userId: string,
  tokens: number
): Promise<void> {
  // Upsert — creates row if missing (handles new users before trigger fires)
  const { error } = await supabase.rpc("increment_usage", {
    p_user_id: userId,
    p_tokens: tokens,
  });
  if (error) console.error("[cost] incrementUsage:", error.message);
}

// ── Atomic daily reserve + monthly-only token accounting (variant B) ─────────

const RESERVE_ALLOWED_TIERS = new Set<UsageTier>(["free", "basic", "premium"]);
const RESERVE_DENY_REASONS = new Set([
  "conversation_locked",
  "suspended",
  "daily_limit",
  "missing_tier",
  // Migration 085: the plan's message limit, and the money ceiling the person never sees.
  "period_limit",
  "cost_cap",
]);

function failClosedLimitCheck(): RateLimitResult {
  return { allowed: false, tier: "free", reason: "limit_check_error" };
}

export async function reserveAiRequest(
  supabase: SupabaseClient,
  userId: string,
  conversationId?: string,
): Promise<RateLimitResult> {
  let data: unknown;
  let error: { message: string } | null = null;

  try {
    const response = await supabase.rpc(conversationId ? "reserve_ai_request_for_conversation" : "reserve_ai_request", {
      p_user_id: userId,
      ...(conversationId ? {p_conversation_id:conversationId} : {}),
    });
    data = response.data;
    error = response.error;
  } catch {
    return failClosedLimitCheck();
  }

  if (error) return failClosedLimitCheck();
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return failClosedLimitCheck();
  }

  const payload = data as {
    can_renew_messages?: unknown;
    allowed?: unknown;
    tier?: unknown;
    reason?: unknown;
    from_pack?: unknown;
  };

  if (
    typeof payload.tier !== "string" ||
    !RESERVE_ALLOWED_TIERS.has(payload.tier as UsageTier)
  ) {
    return failClosedLimitCheck();
  }
  const tier = payload.tier as UsageTier;
  const canRenewMessages = payload.can_renew_messages;
  if (canRenewMessages !== undefined && typeof canRenewMessages !== 'boolean') return failClosedLimitCheck();
  const renewalPolicy = typeof canRenewMessages === 'boolean' ? {canRenewMessages} : {};

  if (payload.allowed === true) {
    if (payload.reason !== undefined) return failClosedLimitCheck();
    // A message from a bought pack: a failed turn gives it back to that pack (giveBackTurn.ts).
    return { allowed: true, tier, ...renewalPolicy, ...(payload.from_pack !== undefined ? { fromPack: payload.from_pack === true } : {}) };
  }

  if (payload.allowed !== false) return failClosedLimitCheck();
  if (
    typeof payload.reason !== "string" ||
    !RESERVE_DENY_REASONS.has(payload.reason)
  ) {
    return failClosedLimitCheck();
  }

  return { allowed: false, tier, reason: payload.reason, ...renewalPolicy };
}

export async function recordTokenUsage(
  supabase: SupabaseClient,
  userId: string,
  tokens: number,
): Promise<void> {
  try {
    const { error } = await supabase.rpc("add_ai_token_usage", {
      p_user_id: userId,
      p_tokens: tokens,
    });
    if (error) console.error("[cost] recordTokenUsage:", error.message);
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown";
    console.error("[cost] recordTokenUsage:", message);
  }
}

// ── Usage logging (non-blocking) ─────────────────────────────────────────────

export interface UsageLogEntry {
  userId: string;
  conversationId?: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  responseMs: number;
  safetyCategory: string;
  tier: UsageTier;
}

/** @deprecated Prefer logOpenRouterUsage from usageAnalytics.ts */
export async function logUsage(
  serviceSupabase: SupabaseClient,
  entry: UsageLogEntry
): Promise<void> {
  const row = buildUsageLogRow({
    userId: entry.userId,
    conversationId: entry.conversationId,
    model: entry.model,
    promptTokens: entry.promptTokens,
    completionTokens: entry.completionTokens,
  });
  await logOpenRouterUsage(serviceSupabase, row);

  const { error } = await serviceSupabase.from("ai_usage_log").insert({
    user_id: entry.userId,
    conversation_id: entry.conversationId ?? null,
    provider: entry.provider,
    model: entry.model,
    prompt_tokens: entry.promptTokens,
    completion_tokens: entry.completionTokens,
    total_tokens: entry.totalTokens,
    response_ms: entry.responseMs,
    safety_category: entry.safetyCategory,
    tier_snapshot: entry.tier,
  });
  if (error) console.error("[cost] logUsage legacy:", error.message);
}

// ── Token estimation (rough, no tokenizer needed) ────────────────────────────

export { estimateTokens } from "./tokenEstimate.ts";

// ── Context trimming ─────────────────────────────────────────────────────────

export interface TrimmedContext {
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  memoryItems: Array<{ id: string; memory_type: string; content: string; importance: number }>;
}

export function trimContextForTier(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  memoryItems: Array<{ id: string; memory_type: string; content: string; importance: number }>,
  tier: UsageTier
): TrimmedContext {
  const cfg = TIER_CONFIG[tier];

  // Keep only the most recent N messages
  const trimmedMessages = messages.slice(-cfg.maxContextMessages);

  // Keep only top-importance memory items up to limit
  const sortedMemory = [...memoryItems]
    .sort((a, b) => b.importance - a.importance)
    .slice(0, cfg.maxMemoryItems);

  return { messages: trimmedMessages, memoryItems: sortedMemory };
}

// ── Service Supabase client (uses service role — only in edge functions) ──────

export function makeServiceClient(): SupabaseClient {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
  );
}

// ── Calm user-facing error messages ─────────────────────────────────────────

export const CALM_ERRORS = {
  balanceUsedUp: 'Сообщения закончились. Беседа сохранена.',
  /** The hidden spending ceiling before the messages ran out (approved 28-29.11.2026); the app shows a button with it. */
  ceiling: 'Приложение пока в бета-тестировании, поэтому отправка сообщений приостановлена. Нажмите «Сообщить в поддержку», и мы восстановим доступ.',
  unavailable: "Сейчас не могу ответить. Попробуй немного позже.",
  /** stop+not_publishable when repair and retry whole both fail — not a provider outage */
  replyNotRecovered:
    "Сейчас ответ не собрался достаточно надёжно. Давай попробуем ещё раз с этого места.",
  rateLimit: "Ты уже много работаешь со мной сегодня. Дай себе немного пространства — завтра я снова здесь.",
  suspended: "Доступ временно ограничен. Если это ошибка, напиши нам.",
  /** Message limit or hidden spending ceiling reached on the free plan. The numbers live in usage_tier_limits (migration 086: 3 months). */
  freeUsedUp: `Бесплатные сообщения закончились. Новые появятся через ${monthsPhrase(PLANS.free.renewAfterIdleMonths ?? 3)} после последнего сообщения. Чтобы продолжить раньше, нужен тариф.`,
  /** The same for a paid plan: the month's messages are used up. */
  monthUsedUp: "Сообщения на этот месяц закончились. Они вернутся с началом нового периода.",
  duplicate: "Похоже, запрос уже отправляется. Подожди секунду.",
  /** As many turns as allowed are still running (paidWork.ts). Keeps the words the app knows a busy refusal by. */
  busy: "Предыдущее сообщение уже отправляется, я ещё отвечаю. Подожди немного.",
  /** Waited the longest time in the queue for replies (replyQueue.ts); the message is not counted. */
  queueFull: "Сейчас очень много людей пишут одновременно. Подожди минуту и отправь ещё раз: это сообщение не засчитано.",
} as const;
