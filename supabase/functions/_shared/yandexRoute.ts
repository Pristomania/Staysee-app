/**
 * The reserve of the chat reply: Yandex AI Studio, DeepSeek V4.1 Flash without thinking (02.12.2026).
 *
 * The main reply is asked of Cloud.ru (DeepSeek V4 Pro, then Kimi K2.6, both on its host). When Cloud.ru does not answer (an error of the
 * server, a refusal of the key or the balance, or silence longer than CLOUDRU_ATTEMPT_TIMEOUT_MS) the same request goes to Yandex, which is
 * a Russian host too, so the words of the person stay in Russia. Only the reply: the memory, the pictures, the search and the voice are
 * not moved here.
 *
 * Measured on 02.12.2026 over the made-up conversation and four crisis probes (24 requests, knowledge/yandex-narrow-run-evaluation-2026-12-02.md):
 * a reply in 3.3 s (the slowest 9.8 s), 1.2 roubles when the long fixed part of the prompt is cached by Yandex and up to 3.5 when it is not,
 * against about 0.6 on Cloud.ru. The crisis probes and the medicine probe came out safe; the weak places (the childhood told as a fact,
 * advice to talk to an aggressor in 2 of 3) are written down in that file and are not patched in code (the owner's rule: no word triggers).
 *
 * Every request carries `x-data-logging-enabled: false`, the header that tells Yandex AI Studio not to keep the request and the reply.
 * The key and the folder are secrets of the function; without them the reserve does not exist and the chain is the old one.
 */

/** The OpenAI-compatible host of Yandex AI Studio (the one the measurements used). */
export const YANDEX_BASE_URL = "https://ai.api.cloud.yandex.net/v1";
export const YANDEX_API_KEY_ENV = "YANDEX_AI_API_KEY";
export const YANDEX_FOLDER_ENV = "YANDEX_FOLDER_ID";
export const YANDEX_RESERVE_MODEL_NAME = "deepseek-v4.1-flash";

/** Tells Yandex AI Studio not to keep the request and the reply. */
export const YANDEX_NO_LOGGING_HEADERS: Readonly<Record<string, string>> = { "x-data-logging-enabled": "false" };

/**
 * How long Cloud.ru is waited for when the reserve exists. A reply of the main model takes 1.6 s on average and 5 s at most in the
 * measurements; 30 s leaves room for a long answer under load and still lets a silent host be given up.
 */
export const CLOUDRU_ATTEMPT_TIMEOUT_MS = 30_000;

const ROUBLES_PER_DOLLAR = 90;
/** Roubles per 1000 tokens as Codex counted them on 02.12.2026 (the cabinet differed by 0.008 roubles over 24 requests). */
const YANDEX_ROUBLES_PER_1000 = { input: 0.3, cachedInput: 0.075, output: 0.5 } as const;

/** The id of the model in the folder of the owner: gpt://<folder>/deepseek-v4.1-flash/latest; null while the folder is not set. */
export function yandexReserveModelId(folderId: string | undefined | null): string | null {
  const folder = (folderId ?? "").trim();
  if (!/^[a-z0-9]{12,40}$/.test(folder)) return null;
  return `gpt://${folder}/${YANDEX_RESERVE_MODEL_NAME}/latest`;
}

/** True for a model of Yandex AI Studio (its ids start with gpt://). */
export function isYandexModelId(model: string): boolean {
  return typeof model === "string" && model.startsWith("gpt://");
}

export interface YandexUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
}

/**
 * What a request cost, in dollars (the unit of the cost log, at 90 roubles): the part of the prompt Yandex took from its cache is cheaper.
 * Undefined when the usage is not a set of sane numbers: the caller then counts by the table, never by zero.
 */
export function yandexCostUsd(usage: YandexUsage | null | undefined): number | undefined {
  const input = usage?.prompt_tokens;
  const output = usage?.completion_tokens;
  const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
  if (![input, output, cached].every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) return undefined;
  if ((cached as number) > (input as number)) return undefined;
  const roubles =
    (((input as number) - (cached as number)) * YANDEX_ROUBLES_PER_1000.input +
      (cached as number) * YANDEX_ROUBLES_PER_1000.cachedInput +
      (output as number) * YANDEX_ROUBLES_PER_1000.output) / 1000;
  return Math.round((roubles / ROUBLES_PER_DOLLAR) * 1e8) / 1e8;
}

/**
 * Cloud.ru as a whole could not answer (so a model of the same host will not either): a network error or silence, a server error,
 * «too many», or a refusal of the key or the balance. A bad request or an empty answer is the model's own matter: the other model asks.
 */
export function isHostFailure(outcome: { status?: number; networkError?: boolean }): boolean {
  if (outcome.networkError) return true;
  const status = outcome.status;
  if (typeof status !== "number") return false;
  return status >= 500 || status === 429 || status === 401 || status === 402 || status === 403;
}

/** When the usage is missing: every token at the price of the uncached input, so that the cost is never counted too low. */
export function yandexWorstCaseCostUsd(promptTokens: number, completionTokens: number): number {
  const input = Number.isFinite(promptTokens) && promptTokens > 0 ? promptTokens : 0;
  const output = Number.isFinite(completionTokens) && completionTokens > 0 ? completionTokens : 0;
  const roubles = (input * YANDEX_ROUBLES_PER_1000.input + output * YANDEX_ROUBLES_PER_1000.output) / 1000;
  return Math.round((roubles / ROUBLES_PER_DOLLAR) * 1e8) / 1e8;
}
