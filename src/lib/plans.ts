/**
 * The app's copy of the tariff constructor, supabase/functions/_shared/plans.ts (a test keeps the two identical).
 * What each plan includes; the app reads it to show what is unlocked and what offers to go to payment.
 *
 * Nothing about a plan is decided anywhere else in the code. The chat reads the reply ceiling from here (cost.ts
 * builds TIER_CONFIG from it), the features decide what the server builds into an answer and what the app shows
 * unlocked, the app mirrors this file as src/lib/plans.ts (a test keeps the two identical), and the same numbers are
 * enforced in the database (usage_tier_limits, migrations 085 to 087; a test compares them) and shown on the
 * tariffs page of the site. To change a plan, change it here, in the mirror and in the migration, and the tests say
 * if one of the places was forgotten.
 *
 * No imports: this file is shared with the server.
 */

export type PlanId = "free" | "basic" | "premium";

/**
 * Things a plan can switch on. A locked feature stays visible in the app and offers to go to payment.
 * fileAttachments is the whole attach button: documents (read into text by the browser, so only the app can lock
 * them) and pictures (the server refuses those too).
 */
export const PLAN_FEATURES = ["crossMemory", "conversationDynamics", "voiceInput", "fileAttachments", "monthSummary", "voiceChoice"] as const;
export type PlanFeature = (typeof PLAN_FEATURES)[number];

/**
 * How good the voice input is, from nothing to the best. "device": the free dictation that runs on the person's own
 * device. "ai": dictation recognised by an AI model on Cloud.ru, within the plan's minutes (after them, the device).
 */
export const VOICE_LEVELS = ["none", "device", "ai"] as const;
export type VoiceInputLevel = (typeof VOICE_LEVELS)[number];

/** The AI voice input exists (28-29.11.2026): the app and the site may promise it. */
export const AI_VOICE_BUILT = true;

export interface Plan {
  id: PlanId;
  /** What the person sees. */
  label: string;
  /** Rubles per period; 0 is free. */
  priceRub: number;
  /**
   * The price after the beta, shown crossed out beside the price of today (owner's decision of 30.11.2026: no count of
   * people and no dates are named). null: no discount. The price changes only when the owner says so.
   */
  priceAfterBetaRub: number | null;
  /** Length of a paid period; null for the free plan, whose messages come back after idleness instead. */
  periodDays: number | null;
  /** Free plan: calendar months after the last answered message when the messages come back; null for paid plans. */
  renewAfterIdleMonths: number | null;
  /** Messages per period (free: per renewal). Enforced by the database (usage_tier_limits). */
  messages: number;
  /** Active conversations at the same time. Deleting one frees its place. Enforced by the database. */
  maxConversations: number;
  /** The most tokens one reply may have. */
  maxTokensOutput: number;
  /** The longest typed message, in characters. A longer one is asked to be split. */
  typedCharsLimit: number;
  /** The past conversation sent with a message: whole pairs from the end, about this many characters; the last pair always. */
  historyChars: number;
  /** Minutes of voice on Cloud.ru per period (dictation and «Слушать» together). Enforced by the database. */
  voiceMinutes: number;
  /** Pictures and messages made from a file per period. Enforced by the database. */
  picturesPerPeriod: number;
  filesPerPeriod: number;
  /** The yes-or-no features (voice has levels and is separate). */
  features: Record<Exclude<PlanFeature, "voiceInput">, boolean>;
  /** What the plan gives for voice input; see voiceInputFor for what the person really gets today. */
  voiceInput: VoiceInputLevel;
}

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    label: "Знакомство",
    priceRub: 0,
    priceAfterBetaRub: null,
    periodDays: null,
    renewAfterIdleMonths: 3,
    messages: 30,
    maxConversations: 1,
    maxTokensOutput: 1200,
    typedCharsLimit: 1_500,
    historyChars: 7_500,
    voiceMinutes: 0,
    picturesPerPeriod: 0,
    filesPerPeriod: 0,
    // Only the memory of the conversation itself works, and it is not shown. No memory between conversations,
    // no dynamics, typing only, no pictures.
    features: { crossMemory: false, conversationDynamics: false, fileAttachments: false, monthSummary: false, voiceChoice: false },
    voiceInput: "none",
  },
  basic: {
    id: "basic",
    label: "Стэйси тебя помнит",
    priceRub: 2490,
    priceAfterBetaRub: 3550,
    periodDays: 30,
    renewAfterIdleMonths: null,
    messages: 300,
    maxConversations: 3,
    maxTokensOutput: 1600,
    typedCharsLimit: 2_000,
    historyChars: 11_500,
    voiceMinutes: 100,
    picturesPerPeriod: 30,
    filesPerPeriod: 10,
    features: { crossMemory: true, conversationDynamics: true, fileAttachments: true, monthSummary: false, voiceChoice: false },
    voiceInput: "ai",
  },
  premium: {
    id: "premium",
    label: "Стэйси тебя знает",
    priceRub: 4900,
    priceAfterBetaRub: 6990,
    periodDays: 30,
    renewAfterIdleMonths: null,
    messages: 700,
    maxConversations: 6,
    maxTokensOutput: 2000,
    typedCharsLimit: 2_000,
    historyChars: 13_500,
    voiceMinutes: 240,
    picturesPerPeriod: 70,
    filesPerPeriod: 30,
    features: { crossMemory: true, conversationDynamics: true, fileAttachments: true, monthSummary: true, voiceChoice: true },
    voiceInput: "ai",
  },
};

/**
 * Bought messages: a pack the person adds to any plan, the free one too. It is spent after the plan's own messages,
 * the pack that ends first goes first, and it lives validMonths from the purchase. Enforced by the database
 * (message_packs, migration 090; a test compares the numbers). Payment for it is not connected yet.
 */
export const PACK = {
  messages: 100,
  priceRub: 990,
  validMonths: 12,
  /** The quiet money added to the hidden ceiling per bought message, in dollars. The person never sees it. */
  costAllowancePerMessageUsd: 0.05,
} as const;

/** Bought voice: spent after the plan's minutes, on a paid plan. Enforced by the database (voice_packs, migration 117). */
export const VOICE_PACK = {
  seconds: 3_600,
  priceRub: 390,
  validMonths: 12,
} as const;

/** A dictated message may hold five minutes of speech; a message made from a file, the largest one the app takes. */
export const DICTATED_CHARS_LIMIT = 4_500;
export const FILE_CHARS_LIMIT = 10_000;

/** How a message came to be: it decides how long it may be. */
export type MessageInputKind = "typed" | "dictated" | "file";

export function normalizeInputKind(value: unknown): MessageInputKind {
  return value === "dictated" || value === "file" ? value : "typed";
}

/**
 * The longest message of that kind for the person. An account without a limit has the largest; a plan without voice or
 * files has the typed length whatever the app says.
 */
export function messageCharsLimit(tier: unknown, kind: MessageInputKind, unlimited = false): number {
  if (unlimited) return FILE_CHARS_LIMIT;
  const plan = planFor(tier);
  if (kind === "file" && plan.features.fileAttachments) return FILE_CHARS_LIMIT;
  if (kind === "dictated" && plan.voiceInput !== "none") return DICTATED_CHARS_LIMIT;
  return plan.typedCharsLimit;
}

export function normalizePlanId(value: unknown): PlanId {
  return value === "basic" || value === "premium" ? value : "free";
}

/** The plan of a person by the tier stored for them; anything unknown is the free plan, never a paid one. */
export function planFor(tier: unknown): Plan {
  return PLANS[normalizePlanId(tier)];
}

/** "1 месяц", "3 месяца", "6 месяцев": a number of months written the way it is read. */
export function monthsPhrase(count: number): string {
  const n = Math.abs(Math.floor(count));
  const last = n % 10;
  const word = n % 100 >= 11 && n % 100 <= 14 ? "месяцев" : last === 1 ? "месяц" : last >= 2 && last <= 4 ? "месяца" : "месяцев";
  return `${n} ${word}`;
}

export function isFeatureAvailable(tier: unknown, feature: PlanFeature): boolean {
  const plan = planFor(tier);
  return feature === "voiceInput" ? plan.voiceInput !== "none" : plan.features[feature];
}

/**
 * Memory that follows the person between conversations (profile facts and the lifecycle memory) works only when the
 * plan has it AND the person has not switched it off. The memory of the conversation itself is not affected: it works
 * on every plan.
 */
export function crossMemoryActive(tier: unknown, preferenceOn: boolean): boolean {
  return preferenceOn && isFeatureAvailable(tier, "crossMemory");
}

/**
 * The voice input the person really gets: the plan's level, except that the AI input is given only once it is built
 * (premium has the device one until then) and never to a lower plan.
 */
export function voiceInputFor(tier: unknown, aiBuilt: boolean = AI_VOICE_BUILT): VoiceInputLevel {
  const level = planFor(tier).voiceInput;
  return level === "ai" && !aiBuilt ? "device" : level;
}
