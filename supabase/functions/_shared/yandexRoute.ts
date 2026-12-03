/**
 * The reserve of the chat reply: Yandex AI Studio, DeepSeek V4.1 Flash without thinking (02.12.2026).
 *
 * The main reply is asked of Cloud.ru (DeepSeek V4 Pro, then Kimi K2.6, both on its host). When Cloud.ru does not answer (an error of the
 * server, a refusal of the key or the balance, or silence longer than CLOUDRU_ATTEMPT_TIMEOUT_MS) the same request goes to Yandex, which is
 * a Russian host too, so the words of the person stay in Russia. The reply is the first work given to it. The background memory and the short
 * version of long messages (03.12.2026) go the same way through createYandexReserveFetch at the end of this file; the pictures, the search
 * by meaning and the voice are not moved here.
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
export const YANDEX_RESERVE_MODEL_NAME: YandexModelName = "deepseek-v4.1-flash";

/** Tells Yandex AI Studio not to keep the request and the reply. */
export const YANDEX_NO_LOGGING_HEADERS: Readonly<Record<string, string>> = { "x-data-logging-enabled": "false" };

/**
 * How long Cloud.ru is waited for when the reserve exists. A reply of the main model takes 1.6 s on average and 5 s at most in the
 * measurements; 30 s leaves room for a long answer under load and still lets a silent host be given up.
 */
export const CLOUDRU_ATTEMPT_TIMEOUT_MS = 30_000;

const ROUBLES_PER_DOLLAR = 90;
/**
 * Roubles with VAT per 1000 tokens, from the price list of Yandex AI Studio of 03.12.2026 (synchronous mode). The first row Codex counted on
 * 02.12.2026 (the cabinet differed by 0.008 roubles over 24 requests). A model asked for the memory is priced here, never at the price of another.
 */
export const YANDEX_MODEL_PRICES = {
  "deepseek-v4.1-flash": { input: 0.3, cachedInput: 0.075, output: 0.5 },
  "aliceai-llm-flash": { input: 0.1, cachedInput: 0.025, output: 0.2 },
  "qwen3.6-35b-a3b": { input: 0.2, cachedInput: 0.05, output: 0.3 },
} as const;
export type YandexModelName = keyof typeof YANDEX_MODEL_PRICES;

/** The id of a model in the folder of the owner: gpt://<folder>/<name>/latest; null while the folder is not set or the model is not priced. */
export function yandexModelId(folderId: string | undefined | null, name: YandexModelName): string | null {
  const folder = (folderId ?? "").trim();
  if (!/^[a-z0-9]{12,40}$/.test(folder) || !(name in YANDEX_MODEL_PRICES)) return null;
  return `gpt://${folder}/${name}/latest`;
}

/** The model of the reserve of the reply: gpt://<folder>/deepseek-v4.1-flash/latest; null while the folder is not set. */
export function yandexReserveModelId(folderId: string | undefined | null): string | null {
  return yandexModelId(folderId, YANDEX_RESERVE_MODEL_NAME);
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
export function yandexCostUsd(usage: YandexUsage | null | undefined, model: YandexModelName = YANDEX_RESERVE_MODEL_NAME): number | undefined {
  const input = usage?.prompt_tokens;
  const output = usage?.completion_tokens;
  const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
  if (![input, output, cached].every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) return undefined;
  if ((cached as number) > (input as number)) return undefined;
  const price = YANDEX_MODEL_PRICES[model];
  const roubles =
    (((input as number) - (cached as number)) * price.input +
      (cached as number) * price.cachedInput +
      (output as number) * price.output) / 1000;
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
export function yandexWorstCaseCostUsd(promptTokens: number, completionTokens: number, model: YandexModelName = YANDEX_RESERVE_MODEL_NAME): number {
  const input = Number.isFinite(promptTokens) && promptTokens > 0 ? promptTokens : 0;
  const output = Number.isFinite(completionTokens) && completionTokens > 0 ? completionTokens : 0;
  const price = YANDEX_MODEL_PRICES[model];
  const roubles = (input * price.input + output * price.output) / 1000;
  return Math.round((roubles / ROUBLES_PER_DOLLAR) * 1e8) / 1e8;
}

// ── The reserve of the background work (03.12.2026) ─────────────────────────────
//
// The memory (the extractors and the reconcilers of Memory V3) and the short version of long messages ask Cloud.ru first; their routes
// (memoryV3/modelRoute.ts, cloudruFirstRoute.ts) hand the request to a "reserve" fetch when Cloud.ru refuses, errs or is silent. The slot
// stood empty after OpenRouter was closed (28.11.2026): the memory simply stopped. Yandex fills it. The adapters build their request for
// OpenRouter (its routing, its usage flag, its reasoning object); here it is turned into a request Yandex takes, and the answer is turned
// back into the shape of an OpenRouter answer, with the cost in dollars counted from the usage (the adapters record it).
// Measured on 02.12.2026 (json_schema with strict, json_object and a plain request all answer on Yandex) and on 22.11.2026 (the memory of
// DeepSeek V4.1 Flash kept 23 of 23 facts, with the same addendum to the extractor the route appends).

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as JsonRecord) : null;
}

/** How long Yandex is waited for by the background work (a reply takes 1-5 s; the callers have their own, shorter, deadlines). */
export const YANDEX_BACKGROUND_TIMEOUT_MS = 40_000;

/** The request of the background work, built for OpenRouter, as Yandex takes it: what the model needs, no thinking, nothing of the other host. */
export function yandexBackgroundRequestBody(body: JsonRecord, modelId: string): JsonRecord {
  return {
    model: modelId,
    messages: body.messages,
    stream: false,
    ...(typeof body.max_tokens === "number" ? { max_tokens: body.max_tokens } : {}),
    ...(typeof body.temperature === "number" ? { temperature: body.temperature } : {}),
    ...(asRecord(body.response_format) ? { response_format: body.response_format } : {}),
    reasoning_effort: "none",
  };
}

/**
 * What Yandex answered, in the shape of an OpenRouter answer. The cost is counted from its usage (the cached part cheaper); when the usage is
 * missing or not sane it is counted at the full price of the estimate, never at zero. Null when the answer holds no text.
 */
export function yandexAnswerToOpenRouterShape(
  answer: unknown,
  estimate: { promptTokens: number; completionTokens: number },
  model: YandexModelName = YANDEX_RESERVE_MODEL_NAME,
): JsonRecord | null {
  const data = asRecord(answer);
  const choice = asRecord(Array.isArray(data?.choices) ? data.choices[0] : null);
  const message = asRecord(choice?.message);
  if (!data || !choice || !message || typeof message.content !== "string") return null;
  const usage = asRecord(data.usage);
  const reported = (key: string) => (typeof usage?.[key] === "number" && Number.isFinite(usage[key] as number) && (usage[key] as number) >= 0 ? (usage[key] as number) : undefined);
  const exact = yandexCostUsd(usage as YandexUsage | null, model);
  const promptTokens = reported("prompt_tokens") ?? estimate.promptTokens;
  const completionTokens = reported("completion_tokens") ?? estimate.completionTokens;
  return {
    id: data.id,
    model: data.model,
    choices: [{ index: 0, finish_reason: choice.finish_reason, message: { role: message.role, content: message.content } }],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
      cost: exact ?? yandexWorstCaseCostUsd(promptTokens, completionTokens, model),
    },
  };
}

export interface YandexReserveFetchOptions {
  apiKey: string;
  folderId: string;
  /** The model of Yandex that does the work; the default is the one of the reserve of the reply. Its price is in YANDEX_MODEL_PRICES. */
  modelName?: YandexModelName;
  /** Where Yandex is asked; the default is its own host. Only the tests and the measuring stand set it. */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Called when Yandex did not do the job either (a refusal, an error, silence, an answer with no text); the caller tells the owner. Never breaks the work. */
  onFailure?: (info: { status?: number; networkError?: boolean }) => void | Promise<void>;
}

/**
 * A fetch for the reserve slot of the routes of the background work. Undefined without the key or the folder: then there is no reserve and the
 * route behaves as it did. A refusal or a failure of Yandex is answered with a plain error and never with the words of Yandex.
 */
export function createYandexReserveFetch(options: YandexReserveFetchOptions): typeof fetch | undefined {
  const modelName = options.modelName ?? YANDEX_RESERVE_MODEL_NAME;
  const modelId = yandexModelId(options.folderId, modelName);
  const apiKey = (options.apiKey ?? "").trim();
  if (!modelId || !apiKey) return undefined;
  const baseUrl = options.baseUrl ?? YANDEX_BASE_URL;
  const doFetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options.timeoutMs ?? YANDEX_BACKGROUND_TIMEOUT_MS;

  const failed = async (info: { status?: number; networkError?: boolean }, status: number): Promise<Response> => {
    try {
      await options.onFailure?.(info);
    } catch (e) {
      console.warn("[yandexReserve] failure handler failed:", e instanceof Error ? e.message : "unknown");
    }
    return new Response(JSON.stringify({ error: "model_unavailable" }), { status });
  };

  return (async (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    let body: JsonRecord;
    try {
      body = JSON.parse(String(init?.body)) as JsonRecord;
    } catch {
      return new Response(JSON.stringify({ error: "bad_request" }), { status: 400 });
    }
    if (!Array.isArray(body.messages)) return new Response(JSON.stringify({ error: "bad_request" }), { status: 400 });

    const outer = init?.signal ?? undefined;
    const signal = outer ? AbortSignal.any([outer, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    // The size of the request counted by characters (about two to a token in Russian), for the case the usage does not come back.
    const estimate = {
      promptTokens: Math.ceil(JSON.stringify(body.messages).length / 2),
      completionTokens: typeof body.max_tokens === "number" ? body.max_tokens : 1000,
    };
    let response: Response;
    try {
      response = await doFetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...YANDEX_NO_LOGGING_HEADERS },
        body: JSON.stringify(yandexBackgroundRequestBody(body, modelId)),
        signal,
      });
    } catch (e) {
      // The caller's own deadline ended the request: nothing more is asked of anyone, and Yandex is not blamed.
      if (outer?.aborted) throw e;
      console.warn("[yandexReserve] failed:", e instanceof Error ? e.name : "unknown");
      return await failed({ networkError: true }, 503);
    }
    if (!response.ok) {
      console.warn(`[yandexReserve] HTTP ${response.status}`);
      return await failed({ status: response.status }, response.status);
    }
    let shaped: JsonRecord | null = null;
    try {
      shaped = yandexAnswerToOpenRouterShape(await response.json(), estimate, modelName);
    } catch {
      shaped = null;
    }
    if (!shaped) return await failed({ status: 502 }, 502);
    return new Response(JSON.stringify(shaped), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
}
