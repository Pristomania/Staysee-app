import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { checkConversationAccess } from "../_shared/conversationAccess.ts";
import {
  hasRecallIntent,
  resolveArchiveRetrievalMode,
  searchConversationArchive,
} from "../_shared/conversationRetrieval.ts";
import { RECALL_GATE_MODEL, askRecallGateWithFallback, resolveRecallGateMode } from "../_shared/recallGate.ts";
import { RERANK_MODEL, resolveRerankThreshold } from "../_shared/reranker.ts";
import { ensureConversationEmbeddings } from "../_shared/messageEmbeddings.ts";
import { logEmbeddingUsage } from "../_shared/embeddingUsage.ts";
import { embeddingAccess, type EmbeddingHostOutcome } from "../_shared/embeddings.ts";
import { buildContextPacket, buildContextPrompt, stampMemoryUsed } from "../_shared/context.ts";
import { claimFileUse, readAttachmentAllowance } from "../_shared/attachmentAllowance.ts";
import { trimHistoryByChars } from "../_shared/historyWindow.ts";
import { sendSpendCeilingAlertSafely } from "../_shared/spendCeilingAlert.ts";
import { claimOwnerReport, claimPaidWork, fileClaimId, forgetOwnerReport, type PaidWork, paidWorkStopped } from "../_shared/paidWork.ts";
import { askAgainWhenBusy, type ReplyPlace, replyPriority, resolveReplyPlaces, waitForReplyPlace } from "../_shared/replyQueue.ts";
import { noteQueueWaitSafely, noteReplyMessageSafely } from "../_shared/loadAlert.ts";
import { startTrialReportIfDue } from "../_shared/trialStart.ts";
import { giveBackTurn, type TakenTurn } from "../_shared/giveBackTurn.ts";
import { beginTurn, readSavedReply, turnKey, turnWasCancelled } from "../_shared/chatTurns.ts";
import { prepareAiDisplayText } from "../_shared/replyDisplayText.ts";
import { fetchConversationCrossMemoryEnabled } from "../_shared/profilePrefs.ts";
import {
  buildMemoryContinuityPrompt,
  buildRecallGroundingPrompt,
  buildRecallPeriodPrompt,
  RECALL_PERIOD_USER_NOTE,
  RECALL_TURN_TEMPERATURE,
  RECALL_USER_NOTE,
  withRecallUserNote,
  collectMemoryCorrectionHints,
  fetchTranscriptForSummary,
  getConversationSummary,
  isSummaryStale,
  shouldEagerRefreshSummary,
  shouldUpdateConversationSummary,
} from "../_shared/memory.ts";
import { runConversationSummaryRefresh } from "../_shared/summaryRefresh.ts";
import { createMemoryV3MessageLoader } from "../_shared/memoryV3/messages.ts";
import { parseMemoryV3ShadowMode } from "../_shared/memoryV3/mode.ts";
import { createMemoryV3ShadowStore } from "../_shared/memoryV3/shadowStore.ts";
import { createMemoryV3LifecycleStore } from "../_shared/memoryV3/lifecycleStore.ts";
import { resolveMemoryV3LifecycleReadEligibility } from "../_shared/memoryV3/lifecycleReadMode.ts";
import { createMemoryV3LifecycleReadStore } from "../_shared/memoryV3/lifecycleReadStore.ts";
import type { MemoryV3LifecycleReadContext } from "../_shared/memoryV3/lifecycleReadStore.ts";
import {
  createMemoryV3OpenRouterAdapter,
  projectSafeMemoryV3TransportDiagnostic,
} from "../_shared/memoryV3/transport.ts";
import {
  createMemoryV3LifecycleOpenRouterAdapter,
  projectSafeMemoryV3LifecycleTransportDiagnostic,
} from "../_shared/memoryV3/lifecycleTransport.ts";
import { runWithOneConflictRetry, withOneTransientRetry } from "../_shared/memoryV3/retry.ts";
import { isLegacySummaryDisabled, withoutLegacySummary } from "../_shared/legacySummaryMode.ts";
import {
  compactLongMessagesForModel,
  isMessageTooLong,
  LONG_MESSAGE_CHARS,
  MAX_MESSAGE_CHARS,
  SUMMARY_MODEL,
} from "../_shared/longMessages.ts";
import { createLongMessageStore, recordLongMessageEvent } from "../_shared/longMessageStore.ts";
import {
  appendPhotoBlocks,
  IMAGE_CALL_KIND,
  imagesAllowedForUser,
  type ImageInput,
  MAX_IMAGES_PER_DAY,
  modelAcceptsImages,
  resolveImagesMode,
  validateImages,
  withImageParts,
} from "../_shared/imageAttachments.ts";
import { hasImagesConsent } from "../_shared/imageConsent.ts";
import {
  countImagesDescribedSince,
  createImageDescriber,
  describeImages,
  IMAGE_DESCRIBE_MODEL,
} from "../_shared/imageDescriber.ts";
import { createLongMessageSummarizer } from "../_shared/longMessageSummarizer.ts";
import { AUX_MODEL_PROFILES, createCloudruFirstFetch, type AuxKind } from "../_shared/cloudruFirstRoute.ts";
import { waitForUserMessageSaved } from "../_shared/turnMessageWait.ts";
import {
  runMemoryV3Shadow,
  runMemoryV3ShadowBackgroundSafely,
} from "../_shared/memoryV3/shadowRunner.ts";
import {
  runMemoryV3LifecycleShadow,
  runMemoryV3LifecycleShadowBackgroundSafely,
} from "../_shared/memoryV3/lifecycleShadowRunner.ts";
import {
  runMemoryV3DialogueShadow,
  runMemoryV3DialogueShadowBackgroundSafely,
} from "../_shared/memoryV3/dialogueShadowRunner.ts";
import {
  createMemoryV3DialogueOpenRouterAdapter,
  projectSafeMemoryV3DialogueTransportDiagnostic,
} from "../_shared/memoryV3/dialogueTransport.ts";
import { createMemoryV3DialogueStore } from "../_shared/memoryV3/dialogueStore.ts";
import { resolveMemoryV3DialogueEligibility } from "../_shared/memoryV3/dialogueMode.ts";
import { createMemoryV3DialogueReadStore } from "../_shared/memoryV3/dialogueReadStore.ts";
import type { MemoryV3DialogueReadContext } from "../_shared/memoryV3/dialogueReadStore.ts";
import {
  sendMemoryV3TelegramAlertSafely,
  type MemoryV3TelegramAlertDiagnostic,
  type MemoryV3TelegramAlertPath,
} from "../_shared/memoryV3/telegramAlert.ts";
import { sendMemoryV3StaleAlertSafely } from "../_shared/memoryV3/staleAlert.ts";
import {
  explainSummaryRefreshDecision,
  isMemoryDiagConversation,
  memoryDiagStart,
  memoryDiagSummaryDecision,
  memoryDiagBackgroundGate,
} from "../_shared/memoryDiag.ts";
import {
  isSummaryDiagConversation,
  summaryDiagStart,
} from "../_shared/summaryDiag.ts";
import {
  buildSurgery1BasePrompt,
  resolveActivePromptLayerId,
} from "../_shared/surgery1Prompt.ts";
import {
  TIER_CONFIG,
  findFallbackProvider,
  isDuplicateRequest,
  makeRequestKey,
  checkRateLimit,
  reserveAiRequest,
  recordTokenUsage,
  estimateTokens,
  trimContextForTier,
  makeServiceClient,
  CALM_ERRORS,
  type UsageTier,
  type ProviderConfig,
} from "../_shared/cost.ts";
import { resolveVerifiedChatUser } from "../_shared/authUser.ts";
import { checkSendingPace } from "../_shared/sendingPace.ts";
import { mapQuotaDenyResponse } from "../_shared/quotaDenyResponse.ts";
import { crossMemoryActive, isFeatureAvailable, messageCharsLimit, normalizeInputKind, planFor } from "../_shared/plans.ts";
import { parseAndStripProtocolSignals } from "../_shared/protocolSignalParser.ts";
import { logProtocolSignals } from "../_shared/protocolEvents.ts";
import { isProtocolSignalsEnabled } from "../_shared/protocolSignalMode.ts";
import { logCrisisContactsFromAssistantReply } from "../_shared/logCrisisContacts.ts";
import { detectCrisisContactsInAssistantReply } from "../_shared/crisisContactLog.ts";
import { buildProtocolSignalPrompt } from "../_shared/protocolSignalPrompt.ts";
import {prepareConversationSafety,safetyPreflightEnabled} from "../_shared/conversationSafetyRuntime.ts";
import {completeSafetyJudge,SAFETY_JUDGE_MODEL} from "../_shared/conversationSafetyTransport.ts";
import {saveSafetyTurn} from "../_shared/conversationSafetySave.ts";
import {
  continuationTokenBudget,
  OUTPUT_TOKEN_CEILING_GUIDANCE,
  responseTokenCeiling,
} from "../_shared/responseBudget.ts";
import { resolveChatModel } from "../_shared/modelRouter.ts";
import { APPROVED_MODEL_DEEPSEEK_V4_PRO_CLOUDRU, APPROVED_MODEL_GPT4O, APPROVED_MODEL_SONNET, assertApprovedRuntimeModel, normalizeApprovedModelId } from "../_shared/approvedModels.ts";
import { withConnectRetry } from "../_shared/connectRetry.ts";
import { CLOUDRU_API_KEY_ENV, CLOUDRU_BASE_URL, hostForModel, isOwnModelOnOpenRouter } from "../_shared/modelHost.ts";
import {
  CLOUDRU_ATTEMPT_TIMEOUT_MS,
  YANDEX_API_KEY_ENV,
  YANDEX_BASE_URL,
  YANDEX_FOLDER_ENV,
  YANDEX_NO_LOGGING_HEADERS,
  createYandexReserveFetch,
  isHostFailure,
  isYandexModelId,
  yandexCostUsd,
  yandexReserveModelId,
  yandexWorstCaseCostUsd,
} from "../_shared/yandexRoute.ts";
import { searchAlertKind, sendProviderAlertSafely, type ProviderAlertKind } from "../_shared/providerAlert.ts";
import {
  BACKGROUND_RESERVE_KIND,
  RESERVE_DAILY_CAP_ENV,
  createReserveSpendMeter,
  createRpcReserveSpendStore,
  reserveDailyCapUsd,
  type ReserveSpendMeter,
} from "../_shared/reserveSpend.ts";
import { MEMORY_V3_MODEL_PROFILES, createMemoryV3RoutedFetch, type MemoryPipeline } from "../_shared/memoryV3/modelRoute.ts";
import { buildChatModelParameters, buildChatModelProviderRoute } from "../_shared/chatModelParameters.ts";
import {
  ensurePublishableReply,
  isPublishableReply,
} from "../_shared/completeReply.ts";
import {
  polishAssistantOutput,
  polishMergedReply,
} from "../_shared/mergeContinuation.ts";
import {
  runReplyRecoveryRoutes,
  type ReplyRecoveryDiagnostics,
} from "../_shared/replyRecovery.ts";
import { logReplyRecoveryEvent } from "../_shared/replyRecoveryDiagnostics.ts";
import {
  logReplyCompletion,
  logSegmentMerge,
} from "../_shared/replyCompletionLog.ts";
import { buildCurrentDateTimePrompt, buildTimeGapPrompt, classifyTimeGap, type TimeGapMeta } from "../_shared/timeGap.ts";
import {
  AI_AUDIT_COGNITIVE_SIGNATURE_VERSION,
  AI_AUDIT_CONSTITUTION_VERSION,
  AI_AUDIT_MEMORY_VERSION,
  getPromptAuditVersion,
} from "../_shared/aiAuditVersions.ts";
import {
  buildUsageLogRow,
  logMemoryV3LifecycleUsage,
  logOpenRouterUsage,
  parseOpenRouterUsage,
} from "../_shared/usageAnalytics.ts";
import { getStructuredTurnMode } from "../_shared/structuredTurnMode.ts";
import {
  applyStructuredShadowCallError,
  finalizeStructuredShadowAudit,
  planStructuredTurnAudit,
  type StructuredTurnDepthMeta,
} from "../_shared/structuredTurnRuntime.ts";
import { callModelStructured } from "../_shared/structuredModelCall.ts";
import {
  inspectOpenRouterMessageContent,
  legacyOpenRouterContent,
} from "../_shared/openRouterContent.ts";
import {
  beginReplyPipelineTrace,
  getReplyPipelineTraceReport,
  isContactSuspicious,
  isReplyPipelineTraceEnabled,
  recordReplyPipelineStage,
} from "../_shared/replyPipelineTrace.ts";

/** The function runtime keeps the work given to it going after the response has left. */
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

/**
 * The reserve of the background work (the memory, the short version of long messages): Yandex, when its key and folder are set; see
 * _shared/yandexRoute.ts (createYandexReserveFetch). Without them there is no reserve. When Yandex fails too, the owner is told once in
 * half an hour which work stands (`failureAlert`).
 */
function yandexReserveFor(failureAlert: ProviderAlertKind): typeof fetch | undefined {
  return createYandexReserveFetch({
    apiKey: Deno.env.get(YANDEX_API_KEY_ENV) ?? "",
    folderId: Deno.env.get(YANDEX_FOLDER_ENV) ?? "",
    onFailure: async () => {
      await sendProviderAlertSafely(failureAlert);
    },
    // The cap of a day for the background work (03.12.2026): the memory and the short versions share it; the reply of the chat is not under it.
    spend: reserveMeter(),
    onCapped: async () => {
      await sendProviderAlertSafely("reserve_capped");
    },
  });
}

/** What the reserve has spent today on the background work. One meter for the whole worker, so that its reading of the database is shared. */
let backgroundReserveMeter: ReserveSpendMeter | undefined;
function reserveMeter(): ReserveSpendMeter {
  backgroundReserveMeter ??= createReserveSpendMeter({ store: createRpcReserveSpendStore(makeServiceClient()), kind: BACKGROUND_RESERVE_KIND, capUsd: reserveDailyCapUsd(Deno.env.get(RESERVE_DAILY_CAP_ENV)) });
  return backgroundReserveMeter;
}

/**
 * The background memory asks Cloud.ru (gpt-oss-120b, a model of its own placement) first: when Cloud.ru refuses or does not answer, the
 * same request goes to the reserve on Yandex (DeepSeek V4.1 Flash, 03.12.2026); see _shared/memoryV3/modelRoute.ts. The owner is told when
 * the reserve fails too, or when there is none (the balance).
 */
function memoryRoutedFetch(pipeline: MemoryPipeline): typeof fetch {
  const cloudruKey = Deno.env.get(CLOUDRU_API_KEY_ENV);
  const reserve = yandexReserveFor("memory_switched");
  return createMemoryV3RoutedFetch({
    profile: MEMORY_V3_MODEL_PROFILES[pipeline],
    ...(cloudruKey ? { cloudru: { apiKey: cloudruKey } } : {}),
    // The slot is called `openrouter` for the time OpenRouter stood in it; the reserve is Yandex now.
    ...(reserve ? { openrouter: { fetchImpl: reserve } } : {}),
    onSwitch: async ({ reason }) => {
      if (!reserve && (reason === "refused" || reason === "paused")) await sendProviderAlertSafely("memory_switched");
    },
  });
}

/**
 * The description of pictures and the short version of long messages ask Cloud.ru (Qwen3.6-35B-A3B, a model of its own placement that sees
 * pictures) first; see _shared/cloudruFirstRoute.ts. When Cloud.ru refuses or does not answer, the short version of a long message goes to
 * the reserve on Yandex (03.12.2026); the pictures have none (a model of Yandex that sees them put the roles of a chat in the wrong order,
 * and the owner decided that pictures may wait), so they are not read. The owner is told once in half an hour.
 */
function auxRoutedFetch(kind: AuxKind): typeof fetch {
  const cloudruKey = Deno.env.get(CLOUDRU_API_KEY_ENV);
  const reserve = kind === "summary" ? yandexReserveFor("aux_switched") : undefined;
  return createCloudruFirstFetch({
    profile: AUX_MODEL_PROFILES[kind],
    ...(cloudruKey ? { cloudru: { apiKey: cloudruKey } } : {}),
    ...(reserve ? { reserve: { fetchImpl: reserve } } : {}),
    onSwitch: async ({ reason }) => {
      if (!reserve && (reason === "refused" || reason === "paused")) await sendProviderAlertSafely("aux_switched");
    },
  });
}

// ── Provider registry ────────────────────────────────────────────────────────

type AiProvider = "openrouter" | "cloudru" | "openai" | "gemini" | "deepseek" | "mistral";

type FullProviderConfig = ProviderConfig;

/** Legacy single-model override; per-depth routing: see _shared/modelRouter.ts */
const CHAT_MODEL = (() => {
  const raw = Deno.env.get("STAYSEE_CHAT_MODEL")?.trim();
  if (!raw) return APPROVED_MODEL_GPT4O;
  assertApprovedRuntimeModel(raw, "STAYSEE_CHAT_MODEL");
  return normalizeApprovedModelId(raw);
})();

const PROVIDERS: Record<AiProvider, FullProviderConfig> = {
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    model: CHAT_MODEL,
    envKey: "OPENROUTER_API_KEY",
    extraHeaders: {
      "HTTP-Referer": "https://staysee.app",
      "X-Title": "StaySee AI",
    },
  },
  // Hosted in Russia: DeepSeek V4 Pro and Kimi K2.6 are asked here after the move (their Cloud.ru names); see _shared/modelHost.ts.
  cloudru: {
    baseUrl: CLOUDRU_BASE_URL,
    model: APPROVED_MODEL_DEEPSEEK_V4_PRO_CLOUDRU,
    envKey: CLOUDRU_API_KEY_ENV,
  },
  openai: {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    envKey: "OPENAI_API_KEY",
  },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-1.5-pro",
    envKey: "GEMINI_API_KEY",
  },
  deepseek: {
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    envKey: "DEEPSEEK_API_KEY",
  },
  mistral: {
    baseUrl: "https://api.mistral.ai/v1",
    model: "mistral-large-latest",
    envKey: "MISTRAL_API_KEY",
  },
};

const ACTIVE_PROVIDER: AiProvider = "openrouter";

// ── Static prompt layers (built once at cold start) ───────────────────────────
// SURGERY1 v3-cognitive: identity + voice v3 + constitution v3 + cognitive signature — surgery1Prompt.ts
// Per-turn: memory context + time gap. The meaning (crisis, medicine, role, attachment, pause, goodbye, grammatical gender) is in
// the text of the prompt; no code reads the words of the message or of the history to decide anything (owner's rule, 20.11.2026).

const BASE_PROMPT = buildSurgery1BasePrompt();
const ACTIVE_PROMPT_LAYER_ID = resolveActivePromptLayerId();

console.log(
  `[staysee-chat] ${ACTIVE_PROMPT_LAYER_ID} BASE tokens≈${estimateTokens(BASE_PROMPT)}`
);

// ── Types ────────────────────────────────────────────────────────────────────

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface RequestBody {
  message: string;
  conversationId?: string;
  userId?: string;
  /** Client-generated idempotency key for duplicate prevention */
  requestId?: string;
  /** Browser pause metadata — injected into system prompt only */
  timeGap?: TimeGapMeta;
  /** Up to three small JPEGs (base64) sent with the message; see imageAttachments.ts */
  images?: unknown;
  /**
   * "images": the site asks whether this person may attach pictures (see the answer below); "report_limit": the person
   * stopped by the spending ceiling presses «Сообщить в поддержку». Neither needs a message.
   */
  capabilities?: unknown;
  /** "typed" (default), "dictated" or "file": how the message came to be, which decides how long it may be. */
  inputKind?: unknown;
}

type MemoryV3LifecycleReadDiagnostic =
  | "load_failed"
  | "invalid_shape"
  | "too_large";

function isMemoryV3LifecycleReadPromptTooLarge(error: unknown): boolean {
  try {
    if (typeof error !== "object" || error === null) return false;
    const name = Object.getOwnPropertyDescriptor(error, "name");
    const message = Object.getOwnPropertyDescriptor(error, "message");
    return Boolean(
      name && "value" in name &&
        name.value === "MemoryV3LifecycleReadPromptError" &&
        message && "value" in message &&
        message.value === "[memory-v3:lifecycle-read-prompt] prompt too large",
    );
  } catch {
    return false;
  }
}

/** Runs on every reply, across all accounts: catches a memory pipeline that
 * has gone completely silent (no error, so the diagnostic-based alert below
 * never fires -- e.g. an eligibility check throwing before ever attempting a
 * reservation). Cheap and best-effort; a failure here must never affect the
 * reply path. Kept outside the alert-scheduling helper below on purpose --
 * that helper's own privacy-boundary tests require it to never reference an
 * identifier by name, and this function's row lookup legitimately carries
 * one (kept only for the database dedup table, never sent to Telegram). */
async function checkMemoryV3StaleConversations(
  svc: ReturnType<typeof makeServiceClient>,
): Promise<void> {
  try {
    const { data, error } = await svc.rpc("flag_memory_v3_stale_conversations");
    if (error || !Array.isArray(data)) return;
    const botToken = Deno.env.get("STAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN");
    const chatId = Deno.env.get("STAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID");
    for (const row of data as Array<{
      user_id: string;
      conversation_id: string;
      scope: string;
      new_message_count: number;
    }>) {
      await sendMemoryV3StaleAlertSafely({
        botToken,
        chatId,
        row: {
          userId: row.user_id,
          conversationId: row.conversation_id,
          scope: row.scope as "dialogue" | "lifecycle",
          newMessageCount: row.new_message_count,
        },
        fetchImpl: globalThis.fetch.bind(globalThis),
      });
    }
  } catch {
    // Best-effort background health check; must never affect the reply path.
  }
}

function logMemoryV3LifecycleReadDiagnostic(
  code: MemoryV3LifecycleReadDiagnostic,
): void {
  console.error(`[memory-v3-lifecycle-read] ${code}`);
  scheduleMemoryV3TelegramAlert("read", code);
}

function scheduleMemoryV3TelegramAlert(
  path: MemoryV3TelegramAlertPath,
  diagnosticCode: MemoryV3TelegramAlertDiagnostic,
): void {
  EdgeRuntime.waitUntil(
    sendMemoryV3TelegramAlertSafely({
      botToken: Deno.env.get("STAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN"),
      chatId: Deno.env.get("STAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID"),
      path,
      diagnosticCode,
      reserveAlertKey: async (key) => {
        const { data, error } = await makeServiceClient().rpc(
          "reserve_memory_v3_alert_window",
          { p_alert_key: key },
        );
        return error === null && data === true;
      },
      fetchImpl: globalThis.fetch.bind(globalThis),
    }),
  );
}

// ── Model call with fallback ─────────────────────────────────────────────────

/**
 * The reserve of the reply, asked when Cloud.ru does not answer (02.12.2026; see _shared/yandexRoute.ts). Not in PROVIDERS on purpose: no
 * setting of the function can make it the main provider. Its model id is built from the folder of the owner when the reply is asked.
 */
const YANDEX_RESERVE_CONFIG: FullProviderConfig = {
  baseUrl: YANDEX_BASE_URL,
  model: "",
  envKey: YANDEX_API_KEY_ENV,
  extraHeaders: { ...YANDEX_NO_LOGGING_HEADERS },
};

async function callModel(
  primaryProvider: string,
  primaryConfig: FullProviderConfig,
  messages: ChatMessage[],
  systemPrompt: string,
  maxTokens: number,
  temperature: number,
  modelOverride?: string,
  fallbackModelOverride?: string,
  images: readonly ImageInput[] = [],
): Promise<{
  content: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  finishReason?: string;
  usage?: { cost?: number; total_tokens?: number };
}> {
  const tried: string[] = [];
  // The reserve exists only when its key and its folder are set (secrets of the function); without them the chain is the old one.
  const reserveModel = Deno.env.get(YANDEX_API_KEY_ENV) ? yandexReserveModelId(Deno.env.get(YANDEX_FOLDER_ENV)) : null;
  // Cloud.ru as a whole did not answer (a network error or silence, a server error, «too many», a refusal of the key or the balance).
  let cloudruHostFailed = false;

  async function attempt(
    provider: string,
    config: FullProviderConfig,
    model: string
  ): Promise<{
    content: string;
    provider: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    finishReason?: string;
    usage?: { cost?: number; total_tokens?: number };
  } | null> {
    // The host follows the model: a Yandex model goes to the reserve, a Cloud.ru model to Cloud.ru, any other model to the provider that was asked.
    if (isYandexModelId(model)) {
      provider = "yandex";
      config = YANDEX_RESERVE_CONFIG;
    } else if (hostForModel(model) === "cloudru") {
      provider = "cloudru";
      config = PROVIDERS.cloudru;
    } else if (provider === "cloudru") {
      provider = "openrouter";
      config = PROVIDERS.openrouter;
    }
    const apiKey = Deno.env.get(config.envKey);
    if (!apiKey) {
      console.warn(`[staysee-chat] no key for ${provider} (env: ${config.envKey})`);
      return null;
    }

    tried.push(provider);
    console.log(`[staysee-chat] calling ${provider} model=${model} maxTokens=${maxTokens}`);

    let res: Response;
    try {
      res = await askAgainWhenBusy(() => withConnectRetry(fetch)(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        // With a reserve behind it Cloud.ru is waited for 30 s, not for ever.
        ...(provider === "cloudru" && reserveModel ? { signal: AbortSignal.timeout(CLOUDRU_ATTEMPT_TIMEOUT_MS) } : {}),
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          ...(config.extraHeaders ?? {}),
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            ...(images.length > 0 && modelAcceptsImages(model) ? withImageParts(messages, images) : messages),
          ],
          max_tokens: maxTokens,
          ...buildChatModelParameters(model, temperature),
          ...(provider === "cloudru" || provider === "yandex" ? {} : { usage: { include: true } }),
          ...(provider === "openrouter" ? { provider: buildChatModelProviderRoute(model) } : {}),
        }),
      }));
    } catch (fetchErr) {
      console.error(`[staysee-chat] fetch error ${provider}:`, fetchErr);
      if (provider === "cloudru" && isHostFailure({ networkError: true })) cloudruHostFailed = true;
      return null;
    }

    if (!res.ok) {
      // The status only: the body of a refusal may repeat the words that were sent, and journals are kept for 90 days.
      await res.body?.cancel().catch(() => {});
      console.error(`[staysee-chat] ${provider} HTTP ${res.status}`);
      if (provider === "cloudru" && isHostFailure({ status: res.status })) cloudruHostFailed = true;
      // No money left or the key is refused: the founder is told in Telegram (once in half an hour), the next model answers.
      if (provider === "cloudru" && (res.status === 402 || res.status === 401 || res.status === 403)) {
        await sendProviderAlertSafely(res.status === 402 ? "balance_empty" : "key_rejected");
      }
      return null;
    }

    const data = await res.json();
    const rawMessageContent = data.choices?.[0]?.message?.content;
    const contentInspect = inspectOpenRouterMessageContent(rawMessageContent);
    const content: string = legacyOpenRouterContent(rawMessageContent);
    const finishReason: string | undefined = data.choices?.[0]?.finish_reason;
    // The provider's content filter (Azure) withheld the answer: what came back is a stub or nothing, never a reply for the person.
    // It is a failed attempt, so the next model in the chain answers; a person in distress must not get «Слышу тебя.» and nothing else.
    if (finishReason === "content_filter") {
      console.error(`[staysee-chat] ${provider} model=${model} content_filter: the answer was withheld by the provider`);
      return null;
    }
    if (!content) {
      console.error(`[staysee-chat] ${provider} empty content, finish=${finishReason ?? "unknown"}`);
      return null;
    }
    if (isReplyPipelineTraceEnabled()) {
      recordReplyPipelineStage("provider_raw_text", contentInspect.joinedText, {
        finishReason,
        model,
        meta: {
          rawKind: contentInspect.rawKind,
          blockCount: contentInspect.blockCount ?? null,
          legacyDiffersFromJoined:
            contentInspect.legacyText !== contentInspect.joinedText,
        },
      });
      recordReplyPipelineStage("adapter_extracted_content", content, {
        finishReason,
        model,
        meta: { rawKind: contentInspect.rawKind },
      });
    }
    const parsed = parseOpenRouterUsage(data);
    console.log(
      `[staysee-chat] ${provider} ok, tokens: ${parsed.totalTokens}` +
        (parsed.cost !== undefined ? ` cost=$${parsed.cost}` : "")
    );
    return {
      content,
      provider,
      model,
      promptTokens:
        parsed.promptTokens ||
        estimateTokens(systemPrompt + messages.map((m) => m.content).join(" ")),
      completionTokens: parsed.completionTokens || estimateTokens(content),
      finishReason,
      // Yandex does not send a cost: counted from its usage (the cached part is cheaper); never by zero.
      usage: {
        cost: provider === "yandex"
          ? yandexCostUsd(data.usage) ?? yandexWorstCaseCostUsd(
            parsed.promptTokens || estimateTokens(systemPrompt + messages.map((m) => m.content).join(" ")),
            parsed.completionTokens || estimateTokens(content),
          )
          : parsed.cost,
        total_tokens: parsed.totalTokens,
      },
    };
  }

  // Try primary
  const primaryModel = modelOverride ?? primaryConfig.model;
  const primaryResult = await attempt(primaryProvider, primaryConfig, primaryModel);
  if (primaryResult) return primaryResult;

  // Cloud.ru as a whole did not answer and the reserve exists: the other model of the same host is not asked (it would wait just as long).
  const skipAlternate = cloudruHostFailed && reserveModel !== null;

  // Try alternate model on same provider before switching providers
  if (!skipAlternate && fallbackModelOverride && fallbackModelOverride !== primaryModel) {
    console.log(`[staysee-chat] primary model failed — model fallback: ${fallbackModelOverride}`);
    const modelFallbackResult = await attempt(primaryProvider, primaryConfig, fallbackModelOverride);
    if (modelFallbackResult) return modelFallbackResult;
  }

  // The reserve of the reply: Yandex (Russia), only when the main model is on Cloud.ru. The owner is told once in half an hour.
  if (reserveModel && hostForModel(primaryModel) === "cloudru") {
    console.log("[staysee-chat] Cloud.ru did not answer — reserve: Yandex");
    const reserveResult = await attempt("yandex", YANDEX_RESERVE_CONFIG, reserveModel);
    if (reserveResult) {
      await sendProviderAlertSafely("chat_switched");
      return reserveResult;
    }
  }

  // DeepSeek V4 Pro and Kimi K2.6 on OpenRouter: when both are unavailable the approved Sonnet answers (private route), as the other
  // models always had a reserve; without it a short failure of the two hosts leaves the person with only «Сейчас не могу ответить».
  if (isOwnModelOnOpenRouter(primaryModel) && primaryModel !== APPROVED_MODEL_SONNET && fallbackModelOverride !== APPROVED_MODEL_SONNET) {
    console.log("[staysee-chat] both own models failed — last resort: Sonnet");
    const lastResort = await attempt("openrouter", PROVIDERS.openrouter, APPROVED_MODEL_SONNET);
    if (lastResort) return lastResort;
  }

  // Fallback chain. With a Cloud.ru model the words of the person do not leave Russia on their own: the foreign providers
  // answer only if STAYSEE_FOREIGN_FALLBACK=1 is set.
  const foreignFallbackAllowed = hostForModel(primaryModel) !== "cloudru" || Deno.env.get("STAYSEE_FOREIGN_FALLBACK") === "1";
  const fallback = foreignFallbackAllowed ? findFallbackProvider([...tried]) : null;
  if (fallback) {
    const fallbackResult = await attempt(fallback.provider, fallback.config as FullProviderConfig, fallback.config.model);
    if (fallbackResult) return fallbackResult;
  }

  // All failed
  return {
    content: CALM_ERRORS.unavailable,
    provider: primaryProvider,
    model: primaryModel,
    promptTokens: 0,
    completionTokens: 0,
  };
}

// ── Handler ──────────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const startMs = Date.now();
  beginReplyPipelineTrace();
  // The places this turn holds while it spends money (paidWork.ts); given back whatever happens, once what was spent
  // is written down: the next turn is checked against what is written.
  let paidWork: Extract<PaidWork, { state: "taken" }> | null = null;
  let attachmentWork: Extract<PaidWork, { state: "taken" }> | null = null;
  // The place in the queue for replies (replyQueue.ts), held until the reply has come.
  let replyPlace: Extract<ReplyPlace, { state: "taken" }> | null = null;
  // What this turn has taken from the person; given back if no reply comes of it (giveBackTurn.ts).
  const taken: TakenTurn = { userId: "", fromPack: null, pictures: 0, fileRequest: null };
  const giveBack = async () => {
    const turn = { ...taken };
    taken.fromPack = null;
    taken.pictures = 0;
    taken.fileRequest = null;
    if (turn.userId) await giveBackTurn(makeServiceClient(), turn);
  };
  // The turn the server keeps while it is being answered (migration 127); ended as failed if no reply gets saved.
  let openTurn: { userId: string; requestId: string } | null = null;
  const failTurn = async () => {
    const turn = openTurn;
    openTurn = null;
    if (!turn) return;
    try {
      await makeServiceClient().rpc("fail_chat_turn", { p_user_id: turn.userId, p_request_id: turn.requestId });
    } catch {
      // A turn that never ends is given back after eight minutes.
    }
  };
  const costsBeingWritten: Promise<unknown>[] = [];
  const writeCost = (written: Promise<unknown>) => {
    costsBeingWritten.push(written);
    EdgeRuntime.waitUntil(written);
  };

  try {
    const body: RequestBody = await req.json();
    const {
      message: typedMessage,
      conversationId,
      userId: requestedUserId,
      requestId,
      timeGap,
    } = body;

    // The text the whole turn works on. Pictures add their description lines to it (see the picture step below).
    let message = typedMessage;
    const isImagesCapabilityCheck = body.capabilities === "images";
    const isLimitReport = body.capabilities === "report_limit";
    const isCancelTurn = body.capabilities === "cancel_turn";
    const hasImages =
      body.images !== undefined &&
      body.images !== null &&
      !(Array.isArray(body.images) && body.images.length === 0);

    if (!isImagesCapabilityCheck && !isLimitReport && !isCancelTurn && (typeof message !== "string" || (message.trim() === "" && !hasImages))) {
      return new Response(
        JSON.stringify({ error: "message is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // One message is at most MAX_MESSAGE_CHARS (the input box enforces it too). Checked before any
    // model, memory or database work, so an oversized request costs nothing.
    if (typeof message === "string" && isMessageTooLong(message)) {
      return new Response(
        JSON.stringify({ error: "message_too_long", maxChars: MAX_MESSAGE_CHARS }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // The model and the host are the server's choice: nothing in the request can change them.
    const providerKey: AiProvider = ACTIVE_PROVIDER;
    const config = PROVIDERS[providerKey];

    const authorizationHeader = req.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    if (!supabaseUrl || !supabaseAnonKey) {
      return new Response(
        JSON.stringify({ error: "service_unavailable" }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const verifiedUser = await resolveVerifiedChatUser({
      authorizationHeader,
      requestedUserId,
      getUser: async (token) => {
        const authClient = createClient(supabaseUrl, supabaseAnonKey, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        });

        const { data, error } = await authClient.auth.getUser(token);

        return {
          user: data.user,
          error,
        };
      },
    });

    if (!verifiedUser.ok) {
      return new Response(
        JSON.stringify({ error: verifiedUser.reason }),
        {
          status: verifiedUser.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const userId = verifiedUser.userId;
    const authToken = verifiedUser.authToken;

    // The site asks once per visit whether this person may attach pictures, so the button is shown to exactly the
    // people the picture step below would accept. Nothing else runs for this request: no limit, no model.
    if (isImagesCapabilityCheck) {
      const imagesAllowed = imagesAllowedForUser(
        resolveImagesMode(Deno.env.get("STAYSEE_IMAGE_ATTACHMENTS")),
        userId,
        Deno.env.get("STAYSEE_IMAGE_ATTACHMENTS_USER_IDS"),
      );
      // Whether the person has already given the picture consent (asked in the app before the first picture).
      let imagesConsent = false;
      if (imagesAllowed) {
        try {
          imagesConsent = await hasImagesConsent(makeServiceClient(), userId);
        } catch {
          console.error("[staysee-chat] images consent unavailable");
        }
      }
      return new Response(
        JSON.stringify({ images: imagesAllowed, imagesConsent }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (isLimitReport) {
      // Once in six hours for a person, kept in the database; a failure is said, so that the person can write by e-mail.
      const reports = makeServiceClient();
      const turn = await claimOwnerReport(reports, userId);
      const sent = turn === "already" || (turn === "send" && await sendSpendCeilingAlertSafely(userId, "asked"));
      if (turn === "send" && !sent) await forgetOwnerReport(reports, userId);
      return new Response(JSON.stringify({ reported: sent }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Legacy rolling summary ("ПАМЯТЬ БЕСЕДЫ") and its phrase-catcher corrections.
    // ON unless STAYSEE_LEGACY_SUMMARY_OFF says otherwise (see legacySummaryMode.ts).
    const legacySummaryOff = isLegacySummaryDisabled(
      userId,
      Deno.env.get("STAYSEE_LEGACY_SUMMARY_OFF"),
    );

    // ── «стоп» (the premium plan): the turn is taken back before its reply is saved ──
    if (isCancelTurn) {
      const key = turnKey(requestId);
      const answer = (status: number, state: string) => new Response(JSON.stringify({ state }), {
        status, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
      if (!key) return answer(400, "unknown");
      const rate = await checkRateLimit(createClient(supabaseUrl, supabaseAnonKey, { global: { headers: { Authorization: `Bearer ${authToken}` } } }), userId);
      if (!(rate.unlimited === true || rate.tier === "premium")) {
        return answer(403, "not_in_plan");
      }
      const { data, error } = await makeServiceClient().rpc("cancel_chat_turn", { p_user_id: userId, p_request_id: key, p_conversation_id: conversationId });
      return error || typeof data !== "string" ? answer(503, "unavailable") : answer(200, data);
    }

    // ── L7: Pace of one account (spam / autoclicker) ────────────────────────
    // Only a message counts: the questions above ask nothing of a model.

    if (!checkSendingPace(userId).allowed) {
      console.warn("[staysee-chat] sending too fast:", userId);
      return new Response(
        JSON.stringify({ content: CALM_ERRORS.tooFast }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── L7: Duplicate prevention ────────────────────────────────────────────

    const dedupKey = requestId ?? (userId ? makeRequestKey(userId, message) : null);
    if (dedupKey && isDuplicateRequest(dedupKey)) {
      console.warn("[staysee-chat] duplicate request blocked:", dedupKey);
      return new Response(
        JSON.stringify({ content: CALM_ERRORS.duplicate }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Note every long message by its length only (never its text), so that over time we can see whether the
    // limit and the context need to grow. Never delays or fails the reply.
    if (message.length > LONG_MESSAGE_CHARS) {
      EdgeRuntime.waitUntil(recordLongMessageEvent(makeServiceClient(), userId, message.length));
    }

    // ── L7: Rate limit check ────────────────────────────────────────────────

    let userTier: UsageTier = "free";

    const userSupabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${authToken}` } },
    });

    const rateLimitResult = await checkRateLimit(userSupabase, userId);
    userTier = rateLimitResult.tier;

    if (conversationId) {
      const access = await checkConversationAccess(userSupabase, conversationId);
      if (!access?.allowed) return new Response(JSON.stringify({error:access ? 'conversation_locked' : 'access_check_unavailable',userMessage:'Беседа сейчас недоступна. Вернись к списку бесед.'}), {
        status:access ? 403 : 503,headers:{...corsHeaders,'Content-Type':'application/json'},
      });
    }

    if (!rateLimitResult.allowed) {
      const mapped = mapQuotaDenyResponse(rateLimitResult.reason, {
        suspended: CALM_ERRORS.suspended,
        rateLimit: CALM_ERRORS.rateLimit,
        freeUsedUp: CALM_ERRORS.freeUsedUp,
        monthUsedUp: CALM_ERRORS.monthUsedUp,
        ceiling: CALM_ERRORS.ceiling,
      }, rateLimitResult.tier);
      console.warn(
        `[staysee-chat] preliminary rate limit for user ${userId}: ${rateLimitResult.reason}`,
      );
      return new Response(JSON.stringify(mapped.body), {
        status: mapped.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── Length by plan, and files of the period (plans.ts, approved 28.11.2026) ─────
    // Before any paid work and before the message is taken, so a refused message costs the person nothing.
    const unlimited = rateLimitResult.unlimited === true;
    // A person has a small number of turns running at once: the money of a turn is written down only after it is spent,
    // so a program sending many together passed every limit.
    const work = await claimPaidWork(makeServiceClient(), userId, "chat", { unlimited });
    if (work.state === "busy") {
      return new Response(JSON.stringify({ content: CALM_ERRORS.busy }), {
        status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (work.state === "unavailable") {
      return new Response(JSON.stringify({ error: "service_unavailable" }), {
        status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    paidWork = work;
    // The money question before paid work that the message check does not cover: every turn of an account without limits
    // (its safety ceiling), and pictures, which are described before the message is taken.
    if (unlimited || (hasImages && isFeatureAvailable(userTier, "fileAttachments"))) {
      const stopped = await paidWorkStopped(makeServiceClient(), userId);
      if (stopped === null) {
        return new Response(JSON.stringify({ error: "service_unavailable" }), {
          status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (stopped) {
        EdgeRuntime.waitUntil(sendSpendCeilingAlertSafely(userId, "hit"));
        const mapped = mapQuotaDenyResponse("cost_cap", {
          suspended: CALM_ERRORS.suspended,
          rateLimit: CALM_ERRORS.rateLimit,
          freeUsedUp: CALM_ERRORS.freeUsedUp,
          monthUsedUp: CALM_ERRORS.monthUsedUp,
          ceiling: CALM_ERRORS.ceiling,
        }, userTier);
        return new Response(JSON.stringify(mapped.body), {
          status: mapped.status, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }
    const inputKind = normalizeInputKind(body.inputKind);
    const maxChars = messageCharsLimit(userTier, inputKind, unlimited);
    if (typeof typedMessage === "string" && typedMessage.trim().length > maxChars) {
      return new Response(JSON.stringify({ error: "message_too_long", maxChars }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const takesFile = inputKind === "file" && !unlimited && isFeatureAvailable(userTier, "fileAttachments");
    // One turn with a file or pictures at a time, on a plan that counts them.
    if (!unlimited && (takesFile || (hasImages && isFeatureAvailable(userTier, "fileAttachments")))) {
      const place = await claimPaidWork(makeServiceClient(), userId, "attachment");
      if (place.state !== "taken") {
        return new Response(JSON.stringify(place.state === "busy" ? { content: CALM_ERRORS.busy } : { error: "service_unavailable" }), {
          status: place.state === "busy" ? 429 : 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      attachmentWork = place;
    }
    const fileId = takesFile ? await fileClaimId(userId, requestId, typedMessage) : undefined;
    if (takesFile) {
      const check = await claimFileUse(makeServiceClient(), userId, fileId, false);
      if (!check?.allowed) {
        return new Response(JSON.stringify(check
          ? { error: "files_month_limit", limit: check.filesLimit }
          : { error: "files_unavailable" }), {
          status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // ── The turn is kept by the server (migration 127) ───────────────────────────────
    // A repeated send of a message already answered gets the saved reply and takes nothing; one still being answered
    // waits. Before the queue, the pictures and the taking of the message.
    const requestKey = turnKey(requestId);
    if (requestKey && conversationId) {
      const standing = await beginTurn(makeServiceClient(), userId, requestKey, conversationId);
      if (standing === "answered") {
        const saved = await readSavedReply(makeServiceClient(), conversationId, requestKey);
        if (saved) {
          return new Response(JSON.stringify({ content: saved.content, userText: saved.userText }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
      if (standing === "cancelled") {
        return new Response(JSON.stringify({ content: "", cancelled: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (standing === "answering") {
        return new Response(JSON.stringify({ content: CALM_ERRORS.busy }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (standing === "new") openTurn = { userId, requestId: requestKey };
    }

    // ── The queue for replies at the busiest moments (replyQueue.ts) ─────────────────
    // Premium first, then basic, free last. Before the message is counted and before any paid work, so a turn that is
    // not let in costs the person nothing.
    // The owner is told of a rush and of long waits (loadAlert.ts); no reply waits for it.
    const replyPlaces = resolveReplyPlaces(Deno.env.get("STAYSEE_REPLY_PLACES"));
    EdgeRuntime.waitUntil(noteReplyMessageSafely(makeServiceClient()));
    const queuedAt = Date.now();
    const place = await waitForReplyPlace(makeServiceClient(), { userId, priority: replyPriority(userTier, unlimited), places: replyPlaces, requestId: openTurn?.requestId ?? null });
    const waitedMs = Date.now() - queuedAt;
    EdgeRuntime.waitUntil(noteQueueWaitSafely({ state: place.state, waitedMs, places: replyPlaces }));
    if (place.state === "busy") {
      console.warn(`[staysee-chat] reply queue full, tier=${userTier}`);
      return new Response(JSON.stringify({ content: CALM_ERRORS.queueFull }), {
        status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (place.state === "taken") replyPlace = place;
    else if (place.state === "unavailable") console.error("[staysee-chat] reply queue unavailable");
    // «стоп» pressed while the message waited: nothing has been taken yet, and nothing is asked of a model.
    if (openTurn && waitedMs >= 2_000 && await turnWasCancelled(makeServiceClient(), userId, openTurn.requestId)) {
      await failTurn();
      return new Response(JSON.stringify({ content: "", cancelled: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── Photos and screenshots (imageAttachments.ts, imageDescriber.ts) ─────────────
    // Each picture is described once by a cheap vision model; the description lines are added to the message
    // text, so every check below and the memory work on text. All or nothing: if one description fails, nothing
    // goes on. This runs before the daily message slot is used, so a refused picture costs the person nothing.
    let turnImages: ImageInput[] = [];
    if (hasImages) {
      const unprocessable = (error: string, extra: Record<string, unknown> = {}) =>
        new Response(JSON.stringify({ error, ...extra }), {
          status: 422,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      // Attaching files belongs to the paid plans; the app shows the button and offers payment, the server is the guard for pictures.
      if (!isFeatureAvailable(userTier, "fileAttachments")) {
        return unprocessable("images_not_in_plan");
      }
      if (!imagesAllowedForUser(
        resolveImagesMode(Deno.env.get("STAYSEE_IMAGE_ATTACHMENTS")),
        userId,
        Deno.env.get("STAYSEE_IMAGE_ATTACHMENTS_USER_IDS"),
      )) {
        return unprocessable("images_disabled");
      }
      const checkedImages = validateImages(body.images);
      if (!checkedImages.ok) return unprocessable("images_invalid", { problem: checkedImages.problem });
      turnImages = checkedImages.images;

      const imageClient = makeServiceClient();
      taken.userId = userId;
      // The picture consent is given in the app, once, before the first picture. Without it (or when it cannot
      // be read) the pictures are refused, never assumed.
      try {
        if (!(await hasImagesConsent(imageClient, userId))) return unprocessable("images_consent_required");
      } catch {
        console.error("[staysee-chat] images consent unavailable");
        return unprocessable("images_unavailable");
      }
      let describedToday: number;
      try {
        describedToday = await countImagesDescribedSince(
          imageClient,
          userId,
          new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        );
      } catch {
        console.error("[staysee-chat] image count unavailable");
        return unprocessable("images_unavailable");
      }
      if (describedToday + turnImages.length > MAX_IMAGES_PER_DAY) return unprocessable("images_daily_limit");
      if (!unlimited) {
        const period = await readAttachmentAllowance(imageClient, userId);
        if (!period) return unprocessable("images_unavailable");
        if (period.picturesUsed + turnImages.length > period.picturesLimit) {
          return unprocessable("images_month_limit", { limit: period.picturesLimit, left: Math.max(0, period.picturesLimit - period.picturesUsed) });
        }
      }

      const imageModel = Deno.env.get("STAYSEE_IMAGE_DESCRIBE_MODEL")?.trim() || IMAGE_DESCRIBE_MODEL;
      // Short codes of why a try failed (never the answer or the picture) and the usage of failed tries the
      // provider billed anyway.
      const failureCodes: string[] = [];
      const billedFailures: Array<{ promptTokens: number; completionTokens: number; costUsd: number; model?: string }> = [];
      const described = await describeImages(
        turnImages,
        createImageDescriber({
          apiKey: Deno.env.get(CLOUDRU_API_KEY_ENV),
          fetchImpl: auxRoutedFetch("image"),
          model: imageModel,
          onFailure: (code, usage, answeredBy) => {
            failureCodes.push(code);
            if (usage) billedFailures.push({ ...usage, ...(answeredBy ? { model: answeredBy } : {}) });
          },
        }),
      );
      // Every call the provider billed is recorded (and so counted against the daily limit), a failed try too.
      const usages = [
        ...described.paid.map((entry) => ({ usage: entry.usage, model: entry.model })),
        ...billedFailures.map((entry) => ({ usage: entry, model: entry.model })),
      ];
      for (const { usage, model: answeredBy } of usages) {
        writeCost(logOpenRouterUsage(imageClient, buildUsageLogRow({
          userId,
          conversationId,
          // The model that really answered (Cloud.ru's, or Gemini when the reserve did): the cost log is not to name the wrong one.
          model: answeredBy ?? imageModel,
          promptTokens: usage?.promptTokens ?? 0,
          completionTokens: usage?.completionTokens ?? 0,
          usage: { cost: usage?.costUsd ?? 0 },
          memoryTokens: 0,
          summaryTokens: 0,
          callKind: IMAGE_CALL_KIND,
        })));
      }
      taken.pictures = usages.length;
      if (!described.descriptions) {
        console.warn(`[staysee-chat] image description failed: ${failureCodes.join(",")}`);
        await giveBack();
        return unprocessable("image_unreadable", { reasons: failureCodes });
      }
      message = appendPhotoBlocks(typedMessage, described.descriptions.map((entry) => entry.description));
    }
    // Every answer after this point carries the text that was used, so the saved message has the description
    // lines that the memory reads.
    const userTextField = turnImages.length > 0 ? { userText: message } : {};

    // ── Authoritative daily reserve (before any provider-backed work) ───────

    let quotaServiceClient: ReturnType<typeof makeServiceClient>;
    try {
      quotaServiceClient = makeServiceClient();
    } catch {
      return new Response(
        JSON.stringify({ error: "service_unavailable" }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const reserveResult = await reserveAiRequest(quotaServiceClient, userId, conversationId);
    if (!reserveResult.allowed) {
      if (reserveResult.reason === 'conversation_locked') return new Response(JSON.stringify({error:'conversation_locked',userMessage:'Беседа будет доступна после оплаты.'}), {
        status:403,headers:{...corsHeaders,'Content-Type':'application/json'},
      });
      const mapped = mapQuotaDenyResponse(reserveResult.reason, {
        suspended: CALM_ERRORS.suspended,
        rateLimit: CALM_ERRORS.rateLimit,
        freeUsedUp: reserveResult.canRenewMessages === false ? CALM_ERRORS.balanceUsedUp : CALM_ERRORS.freeUsedUp,
        monthUsedUp: reserveResult.canRenewMessages === false ? CALM_ERRORS.balanceUsedUp : CALM_ERRORS.monthUsedUp,
        ceiling: CALM_ERRORS.ceiling,
      }, reserveResult.tier);
      // Stopped by money while messages are left: the owner is told at once.
      if (reserveResult.reason === "cost_cap") EdgeRuntime.waitUntil(sendSpendCeilingAlertSafely(userId, "hit"));
      console.warn(
        `[staysee-chat] atomic reserve deny for user ${userId}: ${reserveResult.reason}`,
      );
      return new Response(JSON.stringify(mapped.body), {
        status: mapped.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // The atomic guard may have settled expiry after the preliminary check.
    userTier = reserveResult.tier;
    taken.userId = userId;
    taken.fromPack = reserveResult.fromPack === true;

    // The last free message was just taken: the look back over the conversation starts now (migration 125), while the
    // reply is being made, so that it is there before the person leaves. The database says whether it is due.
    if (userTier === "free" && !unlimited && conversationId) {
      EdgeRuntime.waitUntil(startTrialReportIfDue({
        client: quotaServiceClient, userId, conversationId, message, authToken, supabaseUrl, anonKey: supabaseAnonKey,
      }));
    }

    // The message is taken, so its file is taken too.
    if (takesFile && (await claimFileUse(quotaServiceClient, userId, fileId, true))?.allowed) taken.fileRequest = fileId ?? null;
    // Written down beside the turn: if this worker dies, what was taken is given back (migration 127).
    if (openTurn) {
      await quotaServiceClient.rpc("note_chat_turn", {
        p_user_id: userId, p_request_id: openTurn.requestId, p_from_pack: taken.fromPack, p_pictures: taken.pictures, p_file_request: taken.fileRequest,
      });
    }

    // Durable memory corrections by word patterns were removed here on 20.11.2026 (owner's rule: no decisions by words in app code).
    // The table memory_corrections never got a single row; a wrong remembered fact is the job of the memory itself (Memory V3).

    const tierCfg = TIER_CONFIG[userTier];
    const gapTier = classifyTimeGap(timeGap);
    // The vectors of the search by meaning: Cloud.ru, whatever model writes the replies.
    const embedKeys = embeddingAccess({ cloudruKey: Deno.env.get(CLOUDRU_API_KEY_ENV) });
    const embedAccess = embedKeys && {
      ...embedKeys,
      // A refusal of Cloud.ru is told to the owner, as for the rest of the search.
      onHostOutcome: async (outcome: EmbeddingHostOutcome) => {
        const kind = searchAlertKind(outcome);
        if (kind) await sendProviderAlertSafely(kind);
      },
    };

    // ── L4: Build context packet ────────────────────────────────────────────

    let systemPrompt = BASE_PROMPT;
    let historyMessages: ChatMessage[] = [];
    let memoryItemIds: string[] = [];
    // A turn where the person asks what they said before: the instruction for it stands last in the prompt, and the answer is given colder.
    let recallTurn = false;
    let recallGroundingBlock = "";
    let recallUserNote: string = RECALL_USER_NOTE;
    // Carry packet out of block for background summary task
    let packetForSummary: Awaited<ReturnType<typeof buildContextPacket>> | null = null;
    const smokeDiagSnapshot: Record<string, unknown> = {};

    const hasContext = conversationId && userId && authToken && supabaseUrl && supabaseAnonKey;
    smokeDiagSnapshot.has_context = !!hasContext;

    if (hasContext) {
      try {
        const userSupabase = createClient(supabaseUrl, supabaseAnonKey, {
          global: { headers: { Authorization: `Bearer ${authToken}` } },
        });

        // The small model reads the message (is it a request to remember, and what to search for). It is started now and awaited
        // just before the search, so its time is spent while the context is being built. STAYSEE_RECALL_GATE_MODE: words (default:
        // asked only when the message has words of asking to remember), always, off. Without an answer the old rule by words applies.
        const cloudruKey = Deno.env.get(CLOUDRU_API_KEY_ENV) ?? undefined;
        const recallGateMode = resolveRecallGateMode(Deno.env.get("STAYSEE_RECALL_GATE_MODE"));
        // No reserve: nothing of a message leaves Cloud.ru (28.11.2026). When it refuses, the old rule by words applies.
        const recallGateWanted =
          !!cloudruKey &&
          (recallGateMode === "always" ||
            (recallGateMode === "words" && resolveArchiveRetrievalMode(message) === "full"));
        const recallGatePromise = recallGateWanted
          ? askRecallGateWithFallback(message, { cloudru: cloudruKey ? { apiKey: cloudruKey } : undefined })
          : Promise.resolve(null);

        const builtPacket = await buildContextPacket({
          conversationId,
          userId,
          authToken,
          supabaseUrl,
          supabaseAnonKey,
        });
        let packet = legacySummaryOff ? withoutLegacySummary(builtPacket) : builtPacket;

        // A long message (over 4,000 characters) is read in full for the next 10 replies, then as a
        // short version made once and stored (longMessages.ts). The person always sees the full text.
        // Anything that goes wrong here leaves the full text in place. STAYSEE_LONG_MESSAGE_COMPACTION=off
        // turns it off.
        if (Deno.env.get("STAYSEE_LONG_MESSAGE_COMPACTION") !== "off") {
          const compactionClient = makeServiceClient();
          const summarizeLongMessage = createLongMessageSummarizer({
            apiKey: Deno.env.get(CLOUDRU_API_KEY_ENV),
            fetchImpl: auxRoutedFetch("summary"),
            // Cloud.ru gets 6 s of it (cloudruFirstRoute.ts).
            timeoutMs: 18_000,
          });
          packet = {
            ...packet,
            recentMessages: [...await compactLongMessagesForModel(packet.recentMessages, userId, {
              ...createLongMessageStore(compactionClient),
              summarize: async (text) => {
                const made = await summarizeLongMessage(text);
                if (made?.usage) {
                  EdgeRuntime.waitUntil(logOpenRouterUsage(compactionClient, buildUsageLogRow({
                    userId,
                    conversationId,
                    model: made.model ?? SUMMARY_MODEL,
                    promptTokens: made.usage.promptTokens,
                    completionTokens: made.usage.completionTokens,
                    usage: { cost: made.usage.costUsd },
                    memoryTokens: 0,
                    summaryTokens: 0,
                    callKind: "long_message_summary",
                  })));
                }
                return made;
              },
            })],
          };
        }

        const convTitle = packet.conversationMeta?.title ?? null;
        const memoryDiagEnabled = isMemoryDiagConversation(convTitle);
        const summaryDiagEnabled = isSummaryDiagConversation(convTitle);
        const memoryDiagCtx = memoryDiagEnabled || summaryDiagEnabled
          ? {
              enabled: memoryDiagEnabled,
              conversationId,
              summaryDiag: summaryDiagEnabled
                ? {
                    enabled: true,
                    clientType: "service" as const,
                    path: "eager" as const,
                    title: convTitle,
                  }
                : undefined,
            }
          : undefined;

        const summaryUpdatedAt =
          packet.conversationMeta?.summary_updated_at ?? null;

        if ((memoryDiagEnabled || summaryDiagEnabled) && userId) {
          const svcDiag = makeServiceClient();
          const { count: dbMsgCount } = await svcDiag
            .from("messages")
            .select("id", { count: "exact", head: true })
            .eq("conversation_id", conversationId);
          const { data: lastMsg } = await svcDiag
            .from("messages")
            .select("created_at")
            .eq("conversation_id", conversationId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          const eagerSummary = getConversationSummary(packet.conversationMeta);
          if (memoryDiagEnabled) {
            memoryDiagStart({
              enabled: true,
              userId,
              conversationId,
              requestMessageCount: 1,
              dbMessageCount: dbMsgCount ?? 0,
              lastMessageCreatedAt: (lastMsg?.created_at as string) ?? null,
            });
          }
          if (summaryDiagEnabled) {
            summaryDiagStart({
              enabled: true,
              userId,
              conversationId,
              title: convTitle,
              path: "eager",
              clientType: "service",
              dbMessageCount: dbMsgCount ?? 0,
              currentSummaryBytes: eagerSummary?.length ?? 0,
              currentSummaryUpdatedAt: summaryUpdatedAt,
            });
          }
        }

        const preTranscript = legacySummaryOff
          ? []
          : await fetchTranscriptForSummary(
            userSupabase,
            conversationId,
            summaryUpdatedAt
          );
        smokeDiagSnapshot.pre_transcript_len = preTranscript.length;
        smokeDiagSnapshot.messages_since_summary = packet.messagesSinceSummary;
        const preHints = [
          ...new Set([
            ...packet.corrections,
            ...collectMemoryCorrectionHints(preTranscript),
          ]),
        ];

        if (
          !legacySummaryOff && shouldEagerRefreshSummary({
            conversationSummary: getConversationSummary(packet.conversationMeta),
            summaryUpdatedAt,
            messagesSinceSummary: packet.messagesSinceSummary,
            transcript: preTranscript,
            hasCorrections:
              preHints.length > 0 || packet.durableCorrections.length > 0,
          })
        ) {
          smokeDiagSnapshot.eager_should = true;
          const eagerSummary = getConversationSummary(packet.conversationMeta);
          const eagerExplain = explainSummaryRefreshDecision({
            hasCorrections: preHints.length > 0 || packet.durableCorrections.length > 0,
            conversationSummary: eagerSummary,
            summaryUpdatedAt,
            messagesSinceSummary: packet.messagesSinceSummary,
            transcriptLen: preTranscript.length,
          });
          memoryDiagSummaryDecision({
            enabled: memoryDiagEnabled,
            path: "eager",
            shouldRefresh: true,
            reason: eagerExplain.reason,
            currentSummaryExists: !!eagerSummary?.trim(),
            currentSummaryBytes: eagerSummary?.length ?? 0,
            summaryUpdatedAt,
            transcriptLen: preTranscript.length,
            messagesSinceSummary: packet.messagesSinceSummary,
          });
          const apiKey = Deno.env.get(PROVIDERS[ACTIVE_PROVIDER].envKey);
          smokeDiagSnapshot.eager_api_key = !!apiKey;
          if (apiKey) {
            console.log("[staysee-chat] eager summary refresh (stale or empty)");
            smokeDiagSnapshot.eager_ran = true;
            await runConversationSummaryRefresh({
              supabase: makeServiceClient(),
              conversationId,
              userId,
              previousSummary: getConversationSummary(packet.conversationMeta),
              transcript: preTranscript,
              memoryHints: preHints,
              model: {
                baseUrl: PROVIDERS[ACTIVE_PROVIDER].baseUrl,
                model: PROVIDERS[ACTIVE_PROVIDER].model,
                apiKey,
                extraHeaders: PROVIDERS[ACTIVE_PROVIDER].extraHeaders,
              },
              diag: memoryDiagCtx,
            });
            packet = await buildContextPacket({
              conversationId,
              userId,
              authToken,
              supabaseUrl,
              supabaseAnonKey,
            });
          }
        } else if (memoryDiagEnabled) {
          smokeDiagSnapshot.eager_should = false;
          const eagerSummary = getConversationSummary(packet.conversationMeta);
          const shouldUp = shouldUpdateConversationSummary({
            conversationSummary: eagerSummary,
            summaryUpdatedAt,
            messagesSinceSummary: packet.messagesSinceSummary,
            transcript: preTranscript,
            hasCorrections:
              preHints.length > 0 || packet.durableCorrections.length > 0,
          });
          const explain = explainSummaryRefreshDecision({
            hasCorrections: preHints.length > 0 || packet.durableCorrections.length > 0,
            conversationSummary: eagerSummary,
            summaryUpdatedAt,
            messagesSinceSummary: packet.messagesSinceSummary,
            transcriptLen: preTranscript.length,
          });
          memoryDiagSummaryDecision({
            enabled: true,
            path: "eager",
            shouldRefresh: false,
            reason: shouldUp ? "eager_gate_blocked_first_summary" : explain.reason,
            currentSummaryExists: !!eagerSummary?.trim(),
            currentSummaryBytes: eagerSummary?.length ?? 0,
            summaryUpdatedAt,
            transcriptLen: preTranscript.length,
            messagesSinceSummary: packet.messagesSinceSummary,
          });
        }

        // L7: Trim messages and memory to tier limits
        const byCount = trimContextForTier(
          packet.recentMessages.map((m) => ({ role: m.role, content: m.content })),
          // The profile facts follow the person between conversations: a plan without that memory gets none.
          crossMemoryActive(userTier, true) ? packet.memoryItems : [],
          userTier
        );
        // The plan's share of the past: whole pairs from the end (historyWindow.ts); an account without a limit keeps all.
        const trimmed = {
          ...byCount,
          messages: trimHistoryByChars(byCount.messages, message, unlimited ? null : planFor(userTier).historyChars),
        };

        const embedUsageClient = makeServiceClient();
        const recallGate = await recallGatePromise;
        const recallDecision = recallGate?.decision ?? null;
        if (recallGate) {
          const kind = searchAlertKind({
            served: recallGate.decision !== null || !recallGate.failure,
            refusedStatus: recallGate.refusedStatus,
            switchedBecause: recallGate.switchedBecause,
          });
          if (kind) await sendProviderAlertSafely(kind);
        }
        if (recallGate?.usage) {
          EdgeRuntime.waitUntil(logOpenRouterUsage(embedUsageClient, buildUsageLogRow({
            userId,
            conversationId,
            model: RECALL_GATE_MODEL,
            promptTokens: recallGate.usage.promptTokens,
            completionTokens: recallGate.usage.completionTokens,
            usage: {},
            memoryTokens: 0,
            summaryTokens: 0,
            callKind: "recall_gate",
            audit: { latencyMs: recallGate.latencyMs },
          })));
        }
        console.log(
          `[staysee-chat] recall gate mode=${recallGateMode} asked=${recallGateWanted} answered=${recallDecision !== null} ` +
            `recall=${recallDecision?.recall ?? "-"} ms=${recallGate?.latencyMs ?? "-"} host=${recallGate?.provider ?? "-"}` +
            `${recallGate?.switchedBecause ? ` switched=${recallGate.switchedBecause}` : ""}`
        );
        const archiveSearch = await searchConversationArchive(userSupabase, {
          conversationId,
          query: message,
          excludeTailCount: trimmed.messages.length,
          decision: recallDecision,
          rerank: cloudruKey
            ? {
                apiKey: cloudruKey,
                // The reranker is a paid call too: written into the cost log (the owner's rule: all costs).
                onUsage: (usage) =>
                  logOpenRouterUsage(embedUsageClient, buildUsageLogRow({
                    userId,
                    conversationId,
                    model: RERANK_MODEL,
                    promptTokens: usage.totalTokens,
                    completionTokens: 0,
                    usage: {},
                    memoryTokens: 0,
                    summaryTokens: 0,
                    callKind: "recall_rerank",
                  })),
              }
            : undefined,
          rerankThreshold: resolveRerankThreshold(Deno.env.get("STAYSEE_RERANK_THRESHOLD")),
          onRerankOutcome: async (outcome) => {
            const kind = searchAlertKind({ served: outcome.provider !== null, refusedStatus: outcome.refusedStatus, switchedBecause: outcome.switchedBecause });
            if (kind) await sendProviderAlertSafely(kind);
          },
          // A failure of the search by meaning must not stay silent (it did on 21.11.2026): the founder is told in Telegram.
          onSemanticFailure: async () => {
            await sendProviderAlertSafely("search_failed");
          },
          userId,
          embedConfig: embedAccess
            ? {
                ...embedAccess,
                // The vector of the question is a paid call: its cost goes into the log like every other (the owner's rule: all costs).
                onUsage: (usage) => logEmbeddingUsage(embedUsageClient, { userId, conversationId }, usage),
              }
            : undefined,
          supabaseService: embedAccess ? embedUsageClient : undefined,
        });

        // Preserve corrections through trim — they are high-priority context
        const trimmedPacket = {
          ...packet,
          recentMessages: trimmed.messages.map((m) => ({ ...m, created_at: "" })),
          memoryItems: trimmed.memoryItems,
          corrections: packet.corrections,
          archiveExcerpts: archiveSearch.excerpts,
          userEvidenceQuotes: archiveSearch.userEvidenceQuotes,
        };
        packetForSummary = trimmedPacket;
        smokeDiagSnapshot.has_packet = true;

        let lifecycleCrossMemory: MemoryV3LifecycleReadContext | undefined;
        const lifecycleReadEligibility = resolveMemoryV3LifecycleReadEligibility({
          rawMode: Deno.env.get("STAYSEE_MEMORY_V3_LIFECYCLE_READ_MODE"),
          rawAllowedUserId: Deno.env.get("STAYSEE_MEMORY_V3_LIFECYCLE_READ_USER_ID"),
          userId,
        });
        if (lifecycleReadEligibility.eligible) {
          const crossMemoryOnForRead = await fetchConversationCrossMemoryEnabled(
            makeServiceClient(),
            lifecycleReadEligibility.userId,
            conversationId
          );
          if (crossMemoryActive(userTier, crossMemoryOnForRead)) {
            try {
              const loaded = await createMemoryV3LifecycleReadStore(
                makeServiceClient(),
              ).load(lifecycleReadEligibility.userId);
              if (loaded !== null) lifecycleCrossMemory = loaded;
            } catch {
              logMemoryV3LifecycleReadDiagnostic("load_failed");
            }
          }
        }

        // Additive, independent of the legacy lifecycle read above: this
        // conversation keeps its own dialogue-scoped notebook even when the
        // user disables account-wide cross-memory for other conversations.
        let dialogueMemory: MemoryV3DialogueReadContext | undefined;
        const dialogueReadEligibility = resolveMemoryV3DialogueEligibility({
          rawMode: Deno.env.get("STAYSEE_MEMORY_V3_DIALOGUE_MODE"),
          rawAllowedUserId: Deno.env.get("STAYSEE_MEMORY_V3_DIALOGUE_ALLOWED_USER_ID"),
          userId,
        });
        if (dialogueReadEligibility.eligible && conversationId) {
          try {
            const loadedDialogue = await createMemoryV3DialogueReadStore(
              makeServiceClient(),
            ).load(dialogueReadEligibility.userId, conversationId);
            if (loadedDialogue !== null) dialogueMemory = loadedDialogue;
          } catch {
            console.error("[staysee-chat] dialogue read load_failed");
          }
        }

        let contextPrompt: string;
        let lifecycleCrossMemoryLoaded = false;
        if (lifecycleCrossMemory !== undefined || dialogueMemory !== undefined) {
          try {
            contextPrompt = buildContextPrompt(trimmedPacket, {
              ...(lifecycleCrossMemory !== undefined ? { lifecycleCrossMemory } : {}),
              ...(dialogueMemory !== undefined ? { dialogueMemory } : {}),
            });
            lifecycleCrossMemoryLoaded = true;
          } catch (error) {
            logMemoryV3LifecycleReadDiagnostic(
              isMemoryV3LifecycleReadPromptTooLarge(error)
                ? "too_large"
                : "invalid_shape",
            );
            contextPrompt = buildContextPrompt(trimmedPacket);
          }
        } else {
          contextPrompt = buildContextPrompt(trimmedPacket);
        }

        systemPrompt = [BASE_PROMPT, contextPrompt].join("\n\n");

        if (recallDecision ? recallDecision.recall : hasRecallIntent(message)) {
          // A question about a named time has its own lines and its own instruction (see recallGrounding.ts).
          const recallGrounding = archiveSearch.period
            ? buildRecallPeriodPrompt(archiveSearch.period)
            : buildRecallGroundingPrompt({
              evidenceCount: trimmedPacket.userEvidenceQuotes?.length ?? 0,
              archiveCount: trimmedPacket.archiveExcerpts?.length ?? 0,
            });
          if (archiveSearch.period) recallUserNote = RECALL_PERIOD_USER_NOTE;
          recallTurn = true;
          recallGroundingBlock = recallGrounding;
          console.log(
            `[staysee-chat] recall grounding evidence=${trimmedPacket.userEvidenceQuotes?.length ?? 0} ` +
              `archive=${trimmedPacket.archiveExcerpts?.length ?? 0}`
          );
        }

        const continuity = buildMemoryContinuityPrompt({
          summaryStale: isSummaryStale(
            packet.conversationMeta?.summary_updated_at ?? null
          ),
          longPause: gapTier === "recheck",
        });
        if (continuity) {
          systemPrompt = [systemPrompt, continuity].join("\n\n");
        }

        if (lifecycleCrossMemoryLoaded) {
          memoryItemIds = [];
        } else {
          memoryItemIds = trimmed.memoryItems.map((m) => m.id);
        }
        historyMessages = trimmed.messages;
      } catch (ctxErr) {
        smokeDiagSnapshot.ctx_error = String(ctxErr);
        console.error("[staysee-chat] context build error:", ctxErr);
      }
    }

    const currentDateTimePrompt = buildCurrentDateTimePrompt(timeGap);
    if (currentDateTimePrompt) {
      systemPrompt = [systemPrompt, currentDateTimePrompt].join("\n\n");
    }

    const timeGapPrompt = buildTimeGapPrompt(timeGap);
    if (timeGapPrompt) {
      systemPrompt = [systemPrompt, timeGapPrompt].join("\n\n");
    }
    console.log(`[staysee-chat] time-gap tier: ${gapTier}`);

    // Last, so that it is the freshest thing the model reads before the person's message.
    if (recallGroundingBlock) {
      systemPrompt = [systemPrompt, recallGroundingBlock].join("\n\n");
    }
    const turnTemperature = recallTurn ? Math.min(tierCfg.temperature, RECALL_TURN_TEMPERATURE) : tierCfg.temperature;

    // ── Build message list ───────────────────────────────────────────────────

    const messages: ChatMessage[] =
      historyMessages[historyMessages.length - 1]?.content === message
        ? historyMessages
        : [...historyMessages, { role: "user", content: message }];

    // On a recall turn the person's last message gets the note for the model (not saved, not shown): see recallGrounding.ts.
    let modelMessages = recallTurn ? withRecallUserNote(messages, recallUserNote) : messages;

    // ── L7: Response budget + model call ─────────────────────────────────────
    // Nothing here is decided by the words of the message: the reply may be as long as the tier allows, and the model is the one
    // that is configured (owner's rule, 20.11.2026).

    const outputBudget = responseTokenCeiling(userTier);

    // Explicit opt-in; before rollout this path does not read or write safety data.
    // Uses this conversation's messages, independent of the memory preference.
    const prepareSafety = () => openTurn && userId && conversationId ? prepareConversationSafety({
      enabled:safetyPreflightEnabled(Deno.env.get("STAYSEE_CONVERSATION_SAFETY_MODE")),
      openHint:packetForSummary?.conversationMeta?.metadata?.conversationSafetyOpen===true,
      // The typed words only; photo descriptions are written by another model.
      // A transport disconnect is not the person's explicit DB-backed «Стоп».
      userId,conversationId,text:String(typedMessage).trim(),
    },async(signal)=>{
      const {data,error}=await quotaServiceClient.rpc("load_conversation_safety_from_api",{p_user_id:userId,p_conversation_id:conversationId}).abortSignal(signal!);
      if(error)throw Error("safety_load_unavailable");return data;
    },async(judgeMessages,signal)=>{
      const started=Date.now();
      const judged=await completeSafetyJudge({apiKey:Deno.env.get(CLOUDRU_API_KEY_ENV),messages:judgeMessages,signal,onUsage:usage=>{
        writeCost(logOpenRouterUsage(makeServiceClient(),buildUsageLogRow({userId,conversationId,
          model:SAFETY_JUDGE_MODEL,promptTokens:usage.promptTokens,completionTokens:usage.completionTokens,
          callKind:"conversation_safety_judge",costCategory:"technical",audit:{requestId:requestId??null,latencyMs:Date.now()-started,
            finishReason:usage.finishReason,promptVersion:"conversation-safety-v2",generationStatus:"background",
            errorCode:usage.status==='measured'?null:'safety_usage_'+usage.status},
        })));
      }});
      return judged.content;
    }):Promise.resolve(null);
    const safety=await prepareSafety();
    if(safety?.prompt)systemPrompt=[systemPrompt,safety.prompt].join("\n\n");
    if(safety?.sourceMessage)modelMessages=[safety.sourceMessage,...modelMessages];

    if (isProtocolSignalsEnabled()) {
      systemPrompt = [systemPrompt, buildProtocolSignalPrompt()].join("\n\n");
    }

    systemPrompt = [systemPrompt, OUTPUT_TOKEN_CEILING_GUIDANCE].join("\n\n");

    const modelRoute = resolveChatModel({});
    const turnModel = modelRoute.model;

    const structuredTurnMode = getStructuredTurnMode();
    const structuredShadowPct = Deno.env.get("STAYSEE_STRUCTURED_TURN_SHADOW_PCT");
    const structuredAuditPlan = planStructuredTurnAudit(
      structuredTurnMode,
      turnModel,
      structuredShadowPct
    );

    console.log(
      `[staysee-chat] model=${turnModel} route=${modelRoute.source} maxTokens=${outputBudget} structured_mode=${structuredTurnMode}`
    );

    let result = await callModel(
      providerKey,
      config,
      modelMessages,
      systemPrompt,
      outputBudget,
      turnTemperature,
      turnModel,
      modelRoute.fallbackModel,
      turnImages
    );

    // ── Reply completion routes ─────────────────────────────────────────────
    // The hidden signal tags are taken off BEFORE the reply is checked for completeness: a tag at the end made a whole,
    // good answer look cut off, and the check then shortened the answers that carry a tag (the crisis and the role attacks)
    // to their first sentence. The signals themselves are kept for the log below.
    const firstSegmentSplit = parseAndStripProtocolSignals(result.content?.trim() ?? "");
    const firstSegmentContent = firstSegmentSplit.text;
    const segmentBudget = continuationTokenBudget(userTier);

    const recovery = await runReplyRecoveryRoutes({
      firstSegment: {
        content: firstSegmentContent,
        finishReason: result.finishReason,
      },
      baseModelMessages: modelMessages,
      unavailableMessage: CALM_ERRORS.unavailable,
      callModel: async (messages, kind) => {
        const tokenBudget =
          kind === "auto_continue"
            ? segmentBudget
            : kind === "finalize"
              ? Math.min(320, segmentBudget)
              : outputBudget;
        const retry = await callModel(
          providerKey,
          config,
          messages,
          systemPrompt,
          tokenBudget,
          turnTemperature,
          turnModel,
          modelRoute.fallbackModel
        );
        return {
          content: retry.content ?? "",
          finishReason: retry.finishReason,
        };
      },
      onSegmentMerge: (meta) => logSegmentMerge(meta),
    });

    // The reply has come: the next person in the queue may start.
    await replyPlace?.leave();
    result = {
      ...result,
      content: recovery.content,
      finishReason: recovery.finishReason ?? result.finishReason,
    };

    const autoContinueCount = recovery.autoContinueCount;
    const finalizeCount = recovery.finalizeCount;
    const wasAutoContinued = recovery.wasAutoContinued;
    const wasFinalizeUsed = recovery.wasFinalizeUsed;
    const wasTruncated = recovery.wasTruncated;
    let replyPublishable = false;
    let protocolSignalsForLog: ReturnType<typeof parseAndStripProtocolSignals> | null = null;
    const lengthBeforeMerge = recovery.lengthBeforeMerge;
    let lengthAfterMerge = recovery.lengthAfterMerge;
    const lastMergeStrategy = recovery.lastMergeStrategy;
    const lastOverlapWords = recovery.lastOverlapWords;
    let usedMergeFallback = false;
    const discardedDuplicateCount = recovery.discardedDuplicateCount;
    const mergeStrategies = recovery.mergeStrategies;
    const recoveryDiagnostics: ReplyRecoveryDiagnostics = recovery.diagnostics;

  if (isReplyPipelineTraceEnabled()) {
    recordReplyPipelineStage("after_auto_continue_merge", result.content, {
      finishReason: result.finishReason,
      model: result.model,
      autoContinueUsed: wasAutoContinued,
      finalizeUsed: wasFinalizeUsed,
    });
  }

  let polishedBeforeEnsure = "";

  if (result.content?.trim()) {
    const before = result.content.length;
    polishedBeforeEnsure = polishMergedReply(result.content.trim());
    if (isReplyPipelineTraceEnabled()) {
      recordReplyPipelineStage("after_polish_merged", polishedBeforeEnsure, {
        finishReason: result.finishReason,
        model: result.model,
        autoContinueUsed: wasAutoContinued,
        finalizeUsed: wasFinalizeUsed,
      });
    }
    // Only a reply the model was CUT in (finish_reason "length") is ever trimmed, to its last sentence mark; a reply that stopped by
    // itself goes out as it is (owner's rule, 20.11.2026: no decisions by words, no cutting).
    let safe = ensurePublishableReply(polishedBeforeEnsure, result.finishReason);

      if (
        !isPublishableReply(safe, result.finishReason) &&
        wasAutoContinued &&
        firstSegmentContent.length >= 12
      ) {
        safe = ensurePublishableReply(
          polishAssistantOutput(firstSegmentContent),
          "length"
        );
        usedMergeFallback = true;
        lengthAfterMerge = safe.length;
      }

      if (isReplyPipelineTraceEnabled()) {
        recordReplyPipelineStage("after_ensure_publishable", safe, {
          finishReason: result.finishReason,
          model: result.model,
          autoContinueUsed: wasAutoContinued,
          finalizeUsed: wasFinalizeUsed,
          publishable: isPublishableReply(safe, result.finishReason),
          contactComplete: !isContactSuspicious(safe),
        });
      }

      const signalParse = parseAndStripProtocolSignals(safe);
      safe = signalParse.text;
      const allSignals = [...new Set([...firstSegmentSplit.signals, ...signalParse.signals])];
      if (allSignals.length > 0 || signalParse.leakageSanitized || firstSegmentSplit.leakageSanitized) {
        protocolSignalsForLog = {
          ...signalParse,
          signals: allSignals,
          signalCount: allSignals.length,
          leakageSanitized: signalParse.leakageSanitized || firstSegmentSplit.leakageSanitized,
        };
      }

      result = { ...result, content: safe };

      if (isReplyPipelineTraceEnabled()) {
        recordReplyPipelineStage("after_role_bounded_reply", safe, {
          finishReason: result.finishReason,
          model: result.model,
          autoContinueUsed: wasAutoContinued,
          finalizeUsed: wasFinalizeUsed,
          publishable: isPublishableReply(safe, result.finishReason),
          contactComplete: !isContactSuspicious(safe),
        });
      }

      replyPublishable = isPublishableReply(safe, result.finishReason);
      if (
        wasAutoContinued ||
        wasFinalizeUsed ||
        finalizeCount > 0 ||
        autoContinueCount > 0 ||
        !replyPublishable
      ) {
        logReplyCompletion({
          finishReason: result.finishReason,
          autoContinueSegments: autoContinueCount + finalizeCount,
          finalizeAttempts: finalizeCount,
          autoContinueCount,
          finalizeCount,
          discardedDuplicateCount,
          mergeStrategies,
          lengthBeforeMerge,
          lengthAfterMerge,
          wasAutoContinued,
          wasFinalizeUsed,
          publishable: replyPublishable,
          lastMergeStrategy,
          overlapWords: lastOverlapWords,
          usedMergeFallback,
        });
      }

      if (!replyPublishable) {
        console.error("[staysee-chat] reply still not publishable after completion");
      } else if (autoContinueCount > 0 || finalizeCount > 0 || safe.length < before) {
        console.log(
          `[staysee-chat] completion auto_continue=${autoContinueCount} finalize=${finalizeCount} len=${before}->${safe.length}`
        );
      }
    }

    let structuredDepthMeta: StructuredTurnDepthMeta = structuredAuditPlan.meta;

    if (structuredAuditPlan.shouldAttemptStructuredCall) {
      try {
        const shadowResult = await callModelStructured({
          primaryProvider: providerKey,
          primaryConfig: {
            baseUrl: config.baseUrl,
            model: config.model,
            envKey: config.envKey,
            extraHeaders: config.extraHeaders,
          },
          messages: modelMessages,
          systemPrompt,
          maxTokens: outputBudget,
          temperature: tierCfg.temperature,
          modelOverride: turnModel,
        });

        if (!shadowResult) {
          structuredDepthMeta = applyStructuredShadowCallError(structuredDepthMeta);
        } else {
          structuredDepthMeta = finalizeStructuredShadowAudit(
            structuredDepthMeta,
            shadowResult.model,
            shadowResult.rawContent
          );
          // The audit call is a second full model call and is paid for like any other: record it, so the
          // cost records match the OpenRouter log line by line.
          EdgeRuntime.waitUntil(logOpenRouterUsage(quotaServiceClient, buildUsageLogRow({
            userId,
            conversationId,
            model: shadowResult.model,
            promptTokens: shadowResult.promptTokens,
            completionTokens: shadowResult.completionTokens,
            usage: shadowResult.usage,
            memoryTokens: 0,
            summaryTokens: 0,
            callKind: "structured_turn_shadow",
          })));
        }
      } catch (shadowErr) {
        console.error("[staysee-chat] structured shadow call error:", shadowErr);
        structuredDepthMeta = applyStructuredShadowCallError(structuredDepthMeta);
      }
    }

    console.log(
      `[staysee-chat] depth_meta=${JSON.stringify({
        structured_turn_mode: structuredDepthMeta.structured_turn_mode,
        structured_turn_enabled: structuredDepthMeta.structured_turn_enabled,
        structured_shadow_pct: structuredDepthMeta.structured_shadow_pct,
        structured_shadow_pct_passed: structuredDepthMeta.structured_shadow_pct_passed,
        structured_model_supported: structuredDepthMeta.structured_model_supported,
        structured_attempted: structuredDepthMeta.structured_attempted,
        structured_parse_ok: structuredDepthMeta.structured_parse_ok,
        structured_fallback_reason: structuredDepthMeta.structured_fallback_reason,
        structured_process_contact: structuredDepthMeta.structured_process_contact,
        structured_process_movement: structuredDepthMeta.structured_process_movement,
        structured_process_closure: structuredDepthMeta.structured_process_closure,
        structured_process_certainty: structuredDepthMeta.structured_process_certainty,
        structured_open_figure: structuredDepthMeta.structured_open_figure,
        structured_open_figure_kind: structuredDepthMeta.structured_open_figure_kind,
        structured_model: structuredDepthMeta.structured_model,
      })}`
    );

    const responseMs = Date.now() - startMs;
    const totalTokens = result.promptTokens + result.completionTokens;
    EdgeRuntime.waitUntil(
      recordTokenUsage(quotaServiceClient, userId, totalTokens),
    );
    const modelUnavailable = result.content === CALM_ERRORS.unavailable;
    const replyRecoveryFailed =
      recoveryDiagnostics.failClosedUsed ||
      result.content === CALM_ERRORS.replyNotRecovered;
    const generationStatus = modelUnavailable || replyRecoveryFailed
      ? "error"
      : result.content?.trim()
        ? replyPublishable
          ? "success"
          : "incomplete"
        : "error";
    const errorCode = modelUnavailable
      ? "model_unavailable"
      : replyRecoveryFailed
        ? "reply_not_recovered"
      : generationStatus === "incomplete"
        ? "reply_not_publishable"
        : generationStatus === "error"
          ? "empty_reply"
          : null;
    const errorMessage = modelUnavailable
      ? "All model providers failed"
      : replyRecoveryFailed
        ? "Reply recovery failed after stop+not_publishable"
      : generationStatus === "incomplete"
        ? "Reply failed publishability check"
        : generationStatus === "error" && !result.content?.trim()
          ? "Model returned empty content"
          : null;

    const isCalmFallbackContent =
      result.content === CALM_ERRORS.unavailable ||
      result.content === CALM_ERRORS.replyNotRecovered;

    // ── Background tasks (non-blocking) ─────────────────────────────────────

    const usageLogRow =
      userId
        ? buildUsageLogRow({
            userId,
            conversationId: conversationId ?? null,
            model: result.model,
            promptTokens: result.promptTokens,
            completionTokens: result.completionTokens,
            usage: {
              cost: result.usage?.cost,
              prompt_tokens: result.promptTokens,
              completion_tokens: result.completionTokens,
              total_tokens: result.usage?.total_tokens ?? totalTokens,
            },
            packet: packetForSummary,
            audit: {
              requestId: requestId ?? null,
              finishReason: result.finishReason ?? null,
              latencyMs: responseMs,
              wasTruncated,
              autoContinueUsed: wasAutoContinued,
              finalizeUsed: wasFinalizeUsed,
              promptVersion: getPromptAuditVersion(),
              constitutionVersion: AI_AUDIT_CONSTITUTION_VERSION,
              cognitiveSignatureVersion: AI_AUDIT_COGNITIVE_SIGNATURE_VERSION,
              memoryVersion: AI_AUDIT_MEMORY_VERSION,
              errorCode,
              errorMessage,
              generationStatus,
            },
          })
        : null;

    // Every answered call is paid for, also when the person left before the reply came: written whatever happens next.
    if (usageLogRow) writeCost(logOpenRouterUsage(makeServiceClient(), usageLogRow));

    const clientConnected = !req.signal.aborted;
    const memoryDiagTitle = packetForSummary?.conversationMeta?.title ?? null;
    const memoryDiagOn = isMemoryDiagConversation(memoryDiagTitle);
    memoryDiagBackgroundGate({
      enabled: memoryDiagOn,
      hasPacket: !!packetForSummary,
      hasConversationId: !!conversationId,
      hasResultContent: !!result.content,
      isCalmFallback: isCalmFallbackContent,
      clientConnected,
    });

    if (isReplyPipelineTraceEnabled() && result.content?.trim()) {
      recordReplyPipelineStage("before_http_response", result.content, {
        finishReason: result.finishReason,
        model: result.model,
        generationStatus,
        autoContinueUsed: wasAutoContinued,
        finalizeUsed: wasFinalizeUsed,
        publishable: replyPublishable,
        contactComplete: !isContactSuspicious(result.content),
      });
    }

    const pipelineTrace = getReplyPipelineTraceReport();

    if (conversationId && Object.keys(smokeDiagSnapshot).length > 0) {
      try {
        const svcDiagWrite = makeServiceClient();
        const { data: crow } = await svcDiagWrite
          .from("conversations")
          .select("title, metadata")
          .eq("id", conversationId)
          .maybeSingle();
        if (isMemoryDiagConversation(crow?.title ?? null)) {
          const base =
            crow?.metadata &&
            typeof crow.metadata === "object" &&
            !Array.isArray(crow.metadata)
              ? (crow.metadata as Record<string, unknown>)
              : {};
          smokeDiagSnapshot.ts = new Date().toISOString();
          await svcDiagWrite
            .from("conversations")
            .update({ metadata: { ...base, _smoke_diag: smokeDiagSnapshot } })
            .eq("id", conversationId);
        }
      } catch (diagWriteErr) {
        console.error("[staysee-chat] smoke diag metadata write:", diagWriteErr);
      }
    }

    // ── The pair is kept before anything else is done with it (migration 127) ──
    let turnSaved = false;
    const worthKeeping = !!result.content?.trim() && !isCalmFallbackContent;
    if (openTurn && worthKeeping) {
      const saveArgs={
        p_user_id: userId,
        p_request_id: openTurn.requestId,
        p_user_content: userTextField.userText ?? String(typedMessage).trim(),
        p_ai_content: prepareAiDisplayText(result.content),
        p_sent_at: new Date(startMs).toISOString(),
      };
      const opensFromContacts=safetyPreflightEnabled(Deno.env.get("STAYSEE_CONVERSATION_SAFETY_MODE"))
        && !isCalmFallbackContent && detectCrisisContactsInAssistantReply(saveArgs.p_ai_content).length>0;
      const strict=(safety?.pending||opensFromContacts)?await saveSafetyTurn(safety?.pending??null,async pending=>{
        if(pending)return await quotaServiceClient.rpc("complete_chat_turn_with_safety",{...saveArgs,p_safety:{...pending,openFromAssistantContacts:opensFromContacts}});
        if(opensFromContacts)return await quotaServiceClient.rpc("complete_chat_turn_opening_safety",saveArgs);
        return await quotaServiceClient.rpc("complete_chat_turn_preserving_safety",saveArgs);
      },prepareSafety,()=>quotaServiceClient.rpc("complete_chat_turn_preserving_safety",saveArgs)):null;
      if(strict?.degraded)console.warn("[staysee-chat] safety_state_degraded; reply-only fallback; turn="+strict.outcome?.turn);
      if(strict&&(!strict.ok||strict.outcome?.turn==='missing')){
        if(strict.uncertain){
          // Keep the durable turn pending: a repeat recovers the same request,
          // or the existing eight-minute abandoned-worker path refunds it.
          openTurn=null;
        }else{await giveBack();await failTurn();}
        return new Response(JSON.stringify({content:CALM_ERRORS.unavailable}),{
          status:503,headers:{...corsHeaders,"Content-Type":"application/json"},
        });
      }
      const legacy=strict?null:await quotaServiceClient.rpc("complete_chat_turn",saveArgs);
      const outcome=strict?strict.outcome?.turn:legacy?.data;
      const saveError=legacy?.error;
      if (outcome === "cancelled") {
        // «стоп»: nothing is saved or shown, the message is the person's again.
        await giveBack();
        await failTurn();
        return new Response(JSON.stringify({ content: "", cancelled: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (saveError) console.error("[staysee-chat] turn not saved:", saveError.code ?? "unknown");
      if (outcome === "saved") {
        turnSaved = true;
        openTurn = null;
      }
    }

    if (userId && (clientConnected || turnSaved)) {
      const svc = makeServiceClient();
      const memoryV3ShadowPromise = conversationId &&
          result.content &&
          !isCalmFallbackContent
        ? (async () => {
            // The website saves the turn's messages after it receives the reply, so wait (briefly, at most
            // 10 s, and not before the reply) until this turn's message exists. Otherwise the first message
            // of a conversation could be read before it is saved: invalid_source, an alert, no run.
            await waitForUserMessageSaved({
              load: async () => {
                const { data, error } = await svc
                  .from("messages")
                  .select("content, created_at")
                  .eq("conversation_id", conversationId)
                  .eq("sender", "user")
                  .order("created_at", { ascending: false })
                  .limit(3);
                if (error) throw new Error("messages lookup failed");
                return (data ?? []) as Array<{ content: string; created_at: string }>;
              },
              text: message,
              sinceMs: startMs - 5_000,
            });
            // A plan without memory between conversations writes none (the memory of the conversation itself goes on).
            const crossMemoryOnForWrite = crossMemoryActive(
              userTier,
              await fetchConversationCrossMemoryEnabled(
                svc,
                userId,
                conversationId
              ),
            );
            const dialogueEligibility = resolveMemoryV3DialogueEligibility({
              rawMode: Deno.env.get("STAYSEE_MEMORY_V3_DIALOGUE_MODE"),
              rawAllowedUserId: Deno.env.get("STAYSEE_MEMORY_V3_DIALOGUE_ALLOWED_USER_ID"),
              userId,
            });
            const dialogueMemoryPromise = dialogueEligibility.eligible
              ? runMemoryV3DialogueShadowBackgroundSafely(
                // One second attempt before a failure is reported (the alert below
                // fires only when the retry failed too): a transient model-call
                // failure is retried inside the adapter, a write conflict between
                // overlapping runs re-runs the whole run on fresh state.
                () => runWithOneConflictRetry(() => runMemoryV3DialogueShadow({
                  userId,
                  conversationId,
                  apiKey: Deno.env.get(CLOUDRU_API_KEY_ENV),
                  loadMessages: createMemoryV3MessageLoader(svc),
                  store: createMemoryV3DialogueStore(svc),
                  extractorAdapterFactory: (apiKey) => withOneTransientRetry(
                    createMemoryV3OpenRouterAdapter({
                      apiKey,
                      fetchImpl: memoryRoutedFetch("dialogue"),
                    }),
                    projectSafeMemoryV3TransportDiagnostic,
                  ),
                  reconcilerAdapterFactory: (apiKey) => withOneTransientRetry(
                    createMemoryV3DialogueOpenRouterAdapter({
                      apiKey,
                      fetchImpl: memoryRoutedFetch("dialogue"),
                    }),
                    projectSafeMemoryV3DialogueTransportDiagnostic,
                  ),
                }, (code) => console.error("[memory-v3-dialogue-transport]", code),
                  (usage) => logMemoryV3LifecycleUsage(svc, usage))),
                (code) => {
                  console.error("[memory-v3-dialogue-shadow]", code);
                  scheduleMemoryV3TelegramAlert("write", code);
                },
                () => {
                  console.error("[memory-v3-dialogue-shadow-forced-skip]");
                  scheduleMemoryV3TelegramAlert("write", "forced_skip");
                },
              )
              : Promise.resolve();
            const memoryV3Mode = parseMemoryV3ShadowMode(
              Deno.env.get("STAYSEE_MEMORY_V3_MODE"),
            );
            const lifecycleMemoryPromise = crossMemoryOnForWrite &&
                (memoryV3Mode === "lifecycle_shadow" ||
                  memoryV3Mode === "lifecycle_all")
              ? runMemoryV3LifecycleShadowBackgroundSafely(
                  () => runWithOneConflictRetry(() => runMemoryV3LifecycleShadow({
                    rawMode: memoryV3Mode,
                    rawAllowedUserId: Deno.env.get("STAYSEE_MEMORY_V3_SHADOW_USER_ID"),
                    userId,
                    conversationId,
                    apiKey: Deno.env.get(CLOUDRU_API_KEY_ENV),
                    loadMessages: createMemoryV3MessageLoader(svc),
                    store: createMemoryV3LifecycleStore(svc),
                    extractorAdapterFactory: (apiKey) => withOneTransientRetry(
                      createMemoryV3OpenRouterAdapter({
                        apiKey,
                        fetchImpl: memoryRoutedFetch("lifecycle"),
                      }),
                      projectSafeMemoryV3TransportDiagnostic,
                    ),
                    reconcilerAdapterFactory: (apiKey) => withOneTransientRetry(
                      createMemoryV3LifecycleOpenRouterAdapter({
                        apiKey,
                        fetchImpl: memoryRoutedFetch("lifecycle"),
                      }),
                      projectSafeMemoryV3LifecycleTransportDiagnostic,
                    ),
                  }, (code) => console.error("[memory-v3-lifecycle-transport]", code),
                    (usage) => logMemoryV3LifecycleUsage(svc, usage))),
                  (code) => {
                    console.error("[memory-v3-lifecycle-shadow]", code);
                    scheduleMemoryV3TelegramAlert("write", code);
                  },
                  () => {
                    console.error("[memory-v3-lifecycle-shadow-forced-skip]");
                    scheduleMemoryV3TelegramAlert("write", "forced_skip");
                  },
                )
              : crossMemoryOnForWrite && memoryV3Mode === "shadow"
              ? runMemoryV3ShadowBackgroundSafely(
                  () => runMemoryV3Shadow({
                    rawMode: memoryV3Mode,
                    rawAllowedUserId: Deno.env.get("STAYSEE_MEMORY_V3_SHADOW_USER_ID"),
                    userId,
                    conversationId,
                    apiKey: Deno.env.get(CLOUDRU_API_KEY_ENV),
                    loadMessages: createMemoryV3MessageLoader(svc),
                    store: createMemoryV3ShadowStore(svc),
                    modelAdapterFactory: (apiKey) => createMemoryV3OpenRouterAdapter({
                      apiKey,
                      fetchImpl: memoryRoutedFetch("lifecycle"),
                    }),
                  }),
                  (code) => console.error("[memory-v3-shadow]", code),
                )
              : Promise.resolve();
            return Promise.all([dialogueMemoryPromise, lifecycleMemoryPromise]);
          })()
        : Promise.resolve();

      // Registered on its own, independent waitUntil call -- this pipeline
      // runs two sequential real LLM calls and is the slowest task in the
      // background batch below. If it shared one Promise.all/allSettled with
      // the best-effort logging/analytics tasks, an unrelated change to that
      // list could still contend with or (with plain Promise.all) truncate
      // this one; keeping it separate makes that impossible by construction.
      EdgeRuntime.waitUntil(memoryV3ShadowPromise);

      EdgeRuntime.waitUntil(
        // allSettled, not all: this batch is best-effort logging/analytics
        // where one entry's unhandled rejection must never cut short the
        // others still in flight (all resolve to Promise.resolve() or are
        // independently .catch()-guarded already, so nothing here needs the
        // settled results).
        Promise.allSettled([
          // Stamp memory items used
          memoryItemIds.length > 0 && authToken && supabaseUrl && supabaseAnonKey
            ? stampMemoryUsed(
                createClient(supabaseUrl, supabaseAnonKey, {
                  global: { headers: { Authorization: `Bearer ${authToken}` } },
                }),
                memoryItemIds
              )
            : Promise.resolve(),

          // Rolling summary — full transcript fetch + merge (background)
          !legacySummaryOff &&
          conversationId &&
          packetForSummary &&
          result.content &&
          !isCalmFallbackContent
            ? (async () => {
                try {
                  const transcriptClient = svc;
                  const baseTranscript = conversationId
                    ? await fetchTranscriptForSummary(
                        transcriptClient,
                        conversationId,
                        packetForSummary.conversationMeta?.summary_updated_at ?? null
                      )
                    : messages;
                  const transcriptForSummary: ChatMessage[] = (() => {
                    const tail = baseTranscript.slice(-2);
                    const hasExchange =
                      tail.length === 2 &&
                      tail[0]?.role === "user" &&
                      tail[0].content === message &&
                      tail[1]?.role === "assistant" &&
                      tail[1].content === result.content;
                    if (hasExchange) return baseTranscript;
                    return [
                      ...baseTranscript,
                      { role: "user", content: message },
                      { role: "assistant", content: result.content },
                    ];
                  })();

                  const memoryHints = [
                    ...new Set([
                      ...packetForSummary.corrections,
                      ...collectMemoryCorrectionHints(transcriptForSummary),
                    ]),
                  ];

                  const bgSummary = getConversationSummary(
                    packetForSummary.conversationMeta
                  );
                  const bgShould = shouldUpdateConversationSummary({
                    conversationSummary: bgSummary,
                    summaryUpdatedAt:
                      packetForSummary.conversationMeta?.summary_updated_at ?? null,
                    messagesSinceSummary: packetForSummary.messagesSinceSummary + 2,
                    transcript: transcriptForSummary,
                    hasCorrections:
                      memoryHints.length > 0 ||
                      packetForSummary.durableCorrections.length > 0,
                  });
                  const bgExplain = explainSummaryRefreshDecision({
                    hasCorrections:
                      memoryHints.length > 0 ||
                      packetForSummary.durableCorrections.length > 0,
                    conversationSummary: bgSummary,
                    summaryUpdatedAt:
                      packetForSummary.conversationMeta?.summary_updated_at ?? null,
                    messagesSinceSummary: packetForSummary.messagesSinceSummary + 2,
                    transcriptLen: transcriptForSummary.length,
                  });
                  memoryDiagSummaryDecision({
                    enabled: isMemoryDiagConversation(
                      packetForSummary.conversationMeta?.title ?? null
                    ),
                    path: "background",
                    shouldRefresh: bgShould,
                    reason: bgExplain.reason,
                    currentSummaryExists: !!bgSummary?.trim(),
                    currentSummaryBytes: bgSummary?.length ?? 0,
                    summaryUpdatedAt:
                      packetForSummary.conversationMeta?.summary_updated_at ?? null,
                    transcriptLen: transcriptForSummary.length,
                    messagesSinceSummary: packetForSummary.messagesSinceSummary + 2,
                    clientConnected: clientConnected || turnSaved,
                  });

                  if (!bgShould) {
                    return;
                  }

                  const summaryRefreshPromise = (async () => {
                    try {
                      const summaryApiKey = Deno.env.get(PROVIDERS[ACTIVE_PROVIDER].envKey);
                      if (!summaryApiKey) return;

                      const previousSummary = getConversationSummary(
                        packetForSummary.conversationMeta
                      );
                      await runConversationSummaryRefresh({
                        supabase: svc,
                        conversationId,
                        userId,
                        previousSummary,
                        transcript: transcriptForSummary,
                        memoryHints,
                        model: {
                          baseUrl: PROVIDERS[ACTIVE_PROVIDER].baseUrl,
                          model: PROVIDERS[ACTIVE_PROVIDER].model,
                          apiKey: summaryApiKey,
                          extraHeaders: PROVIDERS[ACTIVE_PROVIDER].extraHeaders,
                        },
                        diag: isMemoryDiagConversation(
                          packetForSummary.conversationMeta?.title ?? null
                        ) || isSummaryDiagConversation(
                          packetForSummary.conversationMeta?.title ?? null
                        )
                          ? {
                              enabled: isMemoryDiagConversation(
                                packetForSummary.conversationMeta?.title ?? null
                              ),
                              conversationId,
                              summaryDiag: isSummaryDiagConversation(
                                packetForSummary.conversationMeta?.title ?? null
                              )
                                ? {
                                    enabled: true,
                                    clientType: "service",
                                    path: "background",
                                    title:
                                      packetForSummary.conversationMeta?.title ??
                                      null,
                                  }
                                : undefined,
                            }
                          : undefined,
                      });
                    } catch (sumErr) {
                      console.error("[staysee-chat] summary update failed:", sumErr);
                    }
                  })();

                  await Promise.allSettled([summaryRefreshPromise]);
                } catch (sumErr) {
                  console.error("[staysee-chat] summary update failed:", sumErr);
                }
              })()
            : Promise.resolve(),

          // Reply recovery route diagnostics (PII-free)
          logReplyRecoveryEvent(svc, {
            requestId: requestId ?? null,
            conversationId: conversationId ?? null,
            userId,
            model: result.model,
            promptVersion: getPromptAuditVersion(),
            constitutionVersion: AI_AUDIT_CONSTITUTION_VERSION,
            diagnostics: recoveryDiagnostics,
          }),

          protocolSignalsForLog
            ? logProtocolSignals(
                svc,
                {
                  userId,
                  conversationId: conversationId ?? null,
                  requestId: requestId ?? null,
                  promptVersion: getPromptAuditVersion(),
                  model: result.model,
                },
                protocolSignalsForLog.signals,
                { leakageSanitized: protocolSignalsForLog.leakageSanitized }
              )
            : Promise.resolve(),

          // Passive post-reply scan: contacts already present in final assistant text only.
          result.content
            ? logCrisisContactsFromAssistantReply(svc, {
                userId,
                conversationId: conversationId ?? null,
                requestId: requestId ?? null,
                assistantMessageId: null,
                promptVersion: getPromptAuditVersion(),
                model: result.model,
                assistantText: result.content,
              }).catch((err) =>
                console.error("[staysee-chat] crisis contact log fail-open:", err)
              )
            : Promise.resolve(),

          // Embed new messages for semantic archive (this chat only)
          conversationId && embedAccess
            ? ensureConversationEmbeddings(svc, {
                conversationId,
                userId,
                embedConfig: {
                  ...embedAccess,
                  // The vectors of the new messages are a paid call too: written into the cost log.
                  onUsage: (usage) => logEmbeddingUsage(svc, { userId, conversationId }, usage),
                },
                maxMessages: 12,
              })
            : Promise.resolve(),

          // Cross-account memory-v3 health check: catches a silently stuck
          // pipeline (no error raised, so the diagnostic-based alert never
          // fires). Cheap and best-effort.
          checkMemoryV3StaleConversations(svc),
        ])
      );
    } else if (userId && !clientConnected && !turnSaved) {
      console.log("[staysee-chat] client disconnected — skip memory, summary");
    }

    // No reply came of this turn: it is given back before the answer, so that the app reads the true count.
    const delivered = !!result.content?.trim() && result.content !== CALM_ERRORS.unavailable && result.content !== CALM_ERRORS.replyNotRecovered;
    if (!delivered) await giveBack();

    return new Response(
      JSON.stringify({
        content: result.content,
        provider: result.provider,
        model: result.model,
        ...userTextField,
        ...(pipelineTrace.length > 0 ? { _replyPipelineTrace: pipelineTrace } : {}),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("[staysee-chat] unexpected error:", err);
    await giveBack();
    return new Response(
      JSON.stringify({ content: CALM_ERRORS.unavailable }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } finally {
    if (openTurn) EdgeRuntime.waitUntil(failTurn());
    EdgeRuntime.waitUntil(Promise.resolve(replyPlace?.leave()));
    const places = [paidWork, attachmentWork].filter((place) => place !== null);
    if (places.length > 0) {
      EdgeRuntime.waitUntil(Promise.allSettled(costsBeingWritten).then(() => Promise.all(places.map((place) => place.release()))));
    }
  }
});
