/**
 * «Неделя здесь» — тёплый снимок динамики одной беседы за 7 дней (модель + fallback).
 */

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { buildChatModelParameters } from "./chatModelParameters.ts";
import { makeServiceClient } from "./cost.ts";
import { normalizeMessageRole } from "./messageRole.ts";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TRANSCRIPT_LINES = 36;
const MAX_USER_EXCERPT_CHARS = 280;

export interface WeeklyReflectionInput {
  conversationId: string;
  conversationTitle: string | null;
}

export interface WeeklyReflectionLinkedPair {
  newClaim: string;
  oldClaim: string;
}

export interface WeeklyReflectionConfirmedItem {
  kind: "event" | "recurrence" | "hypothesis";
  claim: string;
  alternative: string | null;
}

export interface WeekTranscriptLine {
  role: "user" | "assistant";
  content: string;
  day: string;
}

function sinceIsoWeek(): string {
  const since = new Date(Date.now() - WEEK_MS);
  since.setHours(0, 0, 0, 0);
  return since.toISOString();
}

function dayWordRu(n: number): string {
  if (n === 1) return "день";
  if (n >= 2 && n <= 4) return "дня";
  return "дней";
}

function trimExcerpt(text: string, max = MAX_USER_EXCERPT_CHARS): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

/** Evenly sample lines when the week is very chatty. */
export function sampleTranscriptLines(
  lines: WeekTranscriptLine[],
  max: number
): WeekTranscriptLine[] {
  if (lines.length <= max) return lines;
  const out: WeekTranscriptLine[] = [];
  const step = lines.length / max;
  for (let i = 0; i < max; i++) {
    out.push(lines[Math.floor(i * step)]!);
  }
  return out;
}

export async function fetchWeekTranscript(
  supabase: SupabaseClient,
  conversationId: string
): Promise<WeekTranscriptLine[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("sender, role, content, created_at")
    .eq("conversation_id", conversationId)
    .gte("created_at", sinceIsoWeek())
    .order("created_at", { ascending: true })
    .limit(200);

  if (error) {
    console.error("[weeklyReflection] messages:", error.message);
    return [];
  }

  const lines: WeekTranscriptLine[] = [];
  for (const m of data ?? []) {
    const content = (m.content ?? "").trim();
    if (content.length < 2) continue;
    const role = normalizeMessageRole(m);
    lines.push({
      role,
      content: role === "user" ? trimExcerpt(content) : trimExcerpt(content, 200),
      day: m.created_at.slice(0, 10),
    });
  }
  return sampleTranscriptLines(lines, MAX_TRANSCRIPT_LINES);
}

export function buildWeeklyReflectionPrompt(input: {
  title: string;
  transcript: WeekTranscriptLine[];
  activeDays: number;
  confirmedMemory: WeeklyReflectionConfirmedItem[];
  linkedPairs: WeeklyReflectionLinkedPair[];
}): string {
  const title = input.title.trim() || "эта беседа";
  const days = dayWordRu(input.activeDays);

  const transcriptBlock = input.transcript.length
    ? input.transcript
        .map((l) => {
          const who = l.role === "user" ? "Вы" : "StaySee";
          return `[${l.day}] ${who}: ${l.content}`;
        })
        .join("\n")
    : "За неделю в переписке почти не было содержательных реплик.";

  const confirmedBlock = input.confirmedMemory.length
    ? input.confirmedMemory
        .map((item) => item.kind === "hypothesis"
          ? `• Гипотеза: ${item.claim} Альтернатива: ${item.alternative}`
          : `• ${item.claim}`)
        .join("\n")
    : "Подтверждённых фактов пока нет.";

  const pairsBlock = input.linkedPairs.length
    ? `\n\nПЕРЕМЕНЫ, КОТОРЫЕ УЖЕ ПРОИЗОШЛИ (раньше было иначе, сейчас стало так):\n${input.linkedPairs
        .map((p) => `• было: ${p.oldClaim} → стало: ${p.newClaim}`)
        .join("\n")}\nМожете упомянуть это, если оно естественно откликается на неделю ниже -- включая то, связывать ли это с работой здесь, оставляю на ваше усмотрение.`
    : "";

  return `Ты StaySee AI — тёплый, спокойный собеседник для осознанного самонаблюдения.

Задача: написать «Оглянуться за неделю» ТОЛЬКО для одной беседы «${title}».
Это не отчёт и не коучинг. Не ставь диагнозов. Не давай списков советов.
Не используй слова: прогресс, дневник, метрики, цели, шаги к успеху.
Не указывай точное число сообщений или реплик.
Дат в тексте не пиши: ни чисел, ни названий месяцев. День перед репликой нужен только тебе, чтобы видеть порядок.

Формат ответа:
- 2–4 коротких абзаца, русский, обращение на «вы»;
- опишите ДИНАМИКУ недели: к чему возвращались, что смещалось по ощущению, что может откликаться сейчас;
- если неделя тихая — скажите это бережно;
- только факты из данных ниже, ничего не выдумывайте.

Контекст: за 7 дней пользователь заглядывал сюда ${input.activeDays} ${days}.

ПОДТВЕРЖДЁННЫЕ ФАКТЫ И ПАТТЕРНЫ ЭТОЙ БЕСЕДЫ:
${confirmedBlock}${pairsBlock}

ФРАГМЕНТЫ ПЕРЕПИСКИ ЗА НЕДЕЛЮ (только эта комната):
${transcriptBlock}

Верните только текст снимка, без заголовков и markdown.`.trim();
}

export function buildWeeklyReflectionFallback(input: {
  title: string;
  activeDays: number;
  hadTranscript: boolean;
}): string {
  const title = input.title.trim() || "эта беседа";
  const days = dayWordRu(input.activeDays);
  const lines: string[] = [];

  if (input.activeDays === 0 || !input.hadTranscript) {
    lines.push(`В «${title}» эта неделя прошла тихо — без заметных слов в переписке.`);
    lines.push("И тишина тоже может быть опорой, если так ощущается сейчас.");
    return lines.join("\n\n");
  }

  lines.push(`В «${title}» за семь дней вы заглядывали ${input.activeDays} ${days}.`);

  lines.push("Можно без спешки оглянуться — что из этого откликается именно сейчас.");
  return lines.join("\n\n");
}

export function countActiveDays(transcript: WeekTranscriptLine[]): number {
  const days = new Set<string>();
  for (const l of transcript) {
    if (l.role === "user") days.add(l.day);
  }
  return days.size;
}

export interface LinkedPairRow {
  memory_key: string;
  claim: string;
  sensitivity: string;
  replaces_memory_key: string | null;
}

/**
 * "Before -> now" pairs. A pair is dropped when either side is sensitive: the list of confirmed facts already
 * leaves sensitive facts out, and this block must not name one either.
 */
export function selectLinkedPairs(rows: LinkedPairRow[]): WeeklyReflectionLinkedPair[] {
  const byKey = new Map(rows.map((row) => [row.memory_key, row]));
  const pairs: WeeklyReflectionLinkedPair[] = [];
  for (const row of rows) {
    if (!row.replaces_memory_key) continue;
    const old = byKey.get(row.replaces_memory_key);
    if (!old) continue;
    if (row.sensitivity === "sensitive" || old.sensitivity === "sensitive") continue;
    pairs.push({ newClaim: row.claim, oldClaim: old.claim });
  }
  return pairs;
}

export async function fetchLinkedPairsForConversation(
  conversationId: string
): Promise<WeeklyReflectionLinkedPair[]> {
  // memory_v3_dialogue_items is REVOKE ALL ... FROM authenticated (migration
  // 039) -- only service_role may read it. generateWeeklyReflectionText is
  // called with a user-JWT-scoped client, which can never read this table,
  // so this needs its own service-role client rather than the caller's.
  const supabase = makeServiceClient();
  const { data, error } = await supabase
    .from("memory_v3_dialogue_items")
    .select("memory_key, claim, sensitivity, replaces_memory_key")
    .eq("conversation_id", conversationId);

  if (error) {
    console.error("[weeklyReflection] linkedPairs:", error.message);
    return [];
  }

  return selectLinkedPairs((data ?? []) as LinkedPairRow[]);
}

export async function fetchConfirmedMemoryForConversation(
  conversationId: string
): Promise<WeeklyReflectionConfirmedItem[]> {
  // Same reasoning as fetchLinkedPairsForConversation: memory_v3_dialogue_items
  // is REVOKE ALL ... FROM authenticated, so this needs its own service-role
  // client. This file deliberately never touches the user's own private
  // notes table at all -- only confirmed, non-sensitive Memory V3
  // facts/patterns reach this prompt.
  const supabase = makeServiceClient();
  const { data, error } = await supabase
    .from("memory_v3_dialogue_items")
    .select("kind, claim, status, sensitivity, alternative")
    .eq("conversation_id", conversationId);

  if (error) {
    console.error("[weeklyReflection] confirmedMemory:", error.message);
    return [];
  }

  const rows = (data ?? []) as Array<{
    kind: string;
    claim: string;
    status: string;
    sensitivity: string;
    alternative: string | null;
  }>;

  return rows
    .filter((row) => row.sensitivity !== "sensitive")
    .filter((row) =>
      ((row.kind === "event" || row.kind === "recurrence") && row.status === "active") ||
      (row.kind === "hypothesis" && row.status === "supported")
    )
    .map((row) => ({
      kind: row.kind as "event" | "recurrence" | "hypothesis",
      claim: row.claim,
      alternative: row.kind === "hypothesis" ? row.alternative : null,
    }));
}

export async function generateWeeklyReflectionText(
  supabase: SupabaseClient,
  meta: WeeklyReflectionInput,
  model: {
    baseUrl: string;
    model: string;
    apiKey: string;
    extraHeaders?: Record<string, string>;
  },
  /** Every answered call is paid for, also one whose text is thrown away. */
  onUsage?: (usage: { promptTokens: number; completionTokens: number; totalTokens: number }) => void,
): Promise<{ text: string; generated: boolean; unavailable: boolean }> {
  const transcript = await fetchWeekTranscript(supabase, meta.conversationId);
  const confirmedMemory = await fetchConfirmedMemoryForConversation(meta.conversationId);
  const linkedPairs = await fetchLinkedPairsForConversation(meta.conversationId);
  const activeDays = countActiveDays(transcript);
  const title = meta.conversationTitle ?? "эта беседа";
  const hadTranscript = transcript.some((l) => l.role === "user");
  // A week with words and a model that cannot be asked is «unavailable» (03.12.2026): the handler answers 503 and the app saves nothing.
  // The calm text of a quiet week is not a failure and stays.
  const unavailable = hadTranscript;

  if (!model.apiKey) {
    return {
      text: buildWeeklyReflectionFallback({
        title,
        activeDays,
        hadTranscript,
      }),
      generated: false,
      unavailable,
    };
  }

  const prompt = buildWeeklyReflectionPrompt({
    title,
    transcript,
    activeDays,
    confirmedMemory,
    linkedPairs,
  });

  try {
    const res = await fetch(`${model.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${model.apiKey}`,
        "Content-Type": "application/json",
        ...(model.extraHeaders ?? {}),
      },
      body: JSON.stringify({
        model: model.model,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 520,
        // The temperature and the thinking switched off: a reasoning-capable
        // model can spend nearly the whole completion budget on invisible
        // "thinking" tokens, leaving only a few tokens for the visible answer
        // -- seen live: 498 of 520 tokens went to reasoning, and the text came
        // back cut off mid-sentence while still passing the length check below.
        ...buildChatModelParameters(model.model, 0.45),
      }),
    });

    if (!res.ok) {
      console.warn("[weeklyReflection] model HTTP", res.status);
      throw new Error("model_failed");
    }

    const data = await res.json();
    const promptTokens = Number(data.usage?.prompt_tokens) || 0;
    const completionTokens = Number(data.usage?.completion_tokens) || 0;
    onUsage?.({ promptTokens, completionTokens, totalTokens: Number(data.usage?.total_tokens) || promptTokens + completionTokens });
    const out = (data.choices?.[0]?.message?.content ?? "").trim();
    if (out.length < 40) throw new Error("model_empty");

    return { text: out, generated: true, unavailable: false };
  } catch (e) {
    console.warn("[weeklyReflection] fallback:", e);
    return {
      text: buildWeeklyReflectionFallback({
        title,
        activeDays,
        hadTranscript,
      }),
      generated: false,
      unavailable,
    };
  }
}
