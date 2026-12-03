/**
 * The reserve of the background work on Yandex AI Studio (03.12.2026): the memory and the short version of long messages ask Cloud.ru
 * first and, when it does not do the job, the same request goes to Yandex (the slot where OpenRouter used to stand, closed on 28.11.2026).
 * Run: npx tsx --test supabase/functions/_shared/yandexReserveFetch.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { YANDEX_BASE_URL, createYandexReserveFetch } from "./yandexRoute.ts";

const FOLDER = "b1gciufm69fg1h3auk7p";
const KEY = "AQVN-fake-key-of-the-test-0123456789abcdef";

/** The request as the adapters of the memory build it for OpenRouter: with its routing, usage flag and reasoning object. */
const memoryRequest = {
  model: "deepseek/deepseek-v4.1-flash",
  messages: [
    { role: "system", content: "Ты извлекаешь факты из беседы." },
    { role: "user", content: "Меня зовут Тимур, у меня собака Бублик." },
  ],
  max_tokens: 900,
  temperature: 0,
  response_format: { type: "json_schema", json_schema: { name: "memory_extractor", strict: true, schema: { type: "object" } } },
  provider: { data_collection: "deny", require_parameters: true },
  usage: { include: true },
  reasoning: { effort: "none" },
};

const yandexAnswer = (overrides: Record<string, unknown> = {}) => ({
  id: "chatcmpl-1",
  model: "gpt://deepseek-v4.1-flash/latest",
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: '{"ok":true}', reasoning_content: "the thinking of the model" } }],
  usage: { prompt_tokens: 1000, completion_tokens: 100, prompt_tokens_details: { cached_tokens: 400 } },
  ...overrides,
});

function recorder(respond: () => Promise<Response> | Response) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return await respond();
  }) as typeof fetch;
  return { calls, fetchImpl };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const send = (reserve: typeof fetch, body: unknown = memoryRequest, init: RequestInit = {}) =>
  reserve("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer sk-or-THE-KEY-OF-ANOTHER-HOST", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    ...init,
  });

describe("the reserve of the background work on Yandex", () => {
  it("does not exist without the key or without a real folder id", () => {
    assert.equal(createYandexReserveFetch({ apiKey: "", folderId: FOLDER }), undefined);
    assert.equal(createYandexReserveFetch({ apiKey: KEY, folderId: "" }), undefined);
    assert.equal(createYandexReserveFetch({ apiKey: KEY, folderId: "../../etc" }), undefined);
    assert.equal(typeof createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER }), "function");
  });

  it("asks Yandex with its own key and the header that switches the logging off, never the host or the key of the caller", async () => {
    const { calls, fetchImpl } = recorder(() => json(yandexAnswer()));
    const reserve = createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl })!;
    await send(reserve);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${YANDEX_BASE_URL}/chat/completions`);
    const headers = calls[0].init.headers as Record<string, string>;
    assert.equal(headers.Authorization, `Bearer ${KEY}`);
    assert.equal(headers["x-data-logging-enabled"], "false");
    assert.ok(!JSON.stringify(calls[0].init).includes("THE-KEY-OF-ANOTHER-HOST"));
    assert.equal(calls[0].init.method, "POST");
  });

  it("sends only what the model needs: its own id, the messages, the size, the temperature, the schema, no thinking", async () => {
    const { calls, fetchImpl } = recorder(() => json(yandexAnswer()));
    await send(createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl })!);
    const body = JSON.parse(String(calls[0].init.body));
    assert.deepEqual(Object.keys(body).sort(), ["max_tokens", "messages", "model", "reasoning_effort", "response_format", "stream", "temperature"]);
    assert.equal(body.model, `gpt://${FOLDER}/deepseek-v4.1-flash/latest`);
    assert.equal(body.reasoning_effort, "none");
    assert.equal(body.stream, false);
    assert.equal(body.max_tokens, 900);
    assert.equal(body.temperature, 0);
    assert.deepEqual(body.messages, memoryRequest.messages);
    assert.deepEqual(body.response_format, memoryRequest.response_format);
  });

  it("leaves out the size, the temperature and the schema the caller did not ask for", async () => {
    const { calls, fetchImpl } = recorder(() => json(yandexAnswer()));
    await send(createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl })!, { model: "x", messages: memoryRequest.messages });
    const body = JSON.parse(String(calls[0].init.body));
    assert.deepEqual(Object.keys(body).sort(), ["messages", "model", "reasoning_effort", "stream"]);
  });

  it("answers in the shape of an OpenRouter answer, with the cost in dollars from the usage of Yandex (the cache counted) and without the thinking", async () => {
    const { fetchImpl } = recorder(() => json(yandexAnswer()));
    const response = await send(createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl })!);
    assert.equal(response.status, 200);
    const shaped = await response.json();
    assert.equal(shaped.choices[0].message.content, '{"ok":true}');
    assert.equal(shaped.choices[0].finish_reason, "stop");
    assert.ok(!("reasoning_content" in shaped.choices[0].message));
    assert.equal(shaped.usage.prompt_tokens, 1000);
    assert.equal(shaped.usage.completion_tokens, 100);
    // 600 uncached x 0.3 + 400 cached x 0.075 + 100 x 0.5 = 260 kopecks per 1000 = 0.26 roubles, at 90 roubles a dollar.
    assert.ok(Math.abs(shaped.usage.cost - 0.26 / 90) < 1e-7, `cost ${shaped.usage.cost}`);
  });

  it("counts the cost of the size of the request, never zero, when Yandex sends no usage", async () => {
    for (const usage of [undefined, { prompt_tokens: "many", completion_tokens: -1 }]) {
      const { fetchImpl } = recorder(() => json(yandexAnswer({ usage })));
      const shaped = await (await send(createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl })!)).json();
      assert.ok(shaped.usage.prompt_tokens > 0, "the prompt is counted by its size");
      assert.equal(shaped.usage.completion_tokens, 900, "the answer is counted at the size the caller allowed");
      assert.ok(shaped.usage.cost > 0, "never zero");
    }
  });

  it("tells the caller and answers with a plain error, not with the words of Yandex, when it refuses or fails", async () => {
    for (const status of [401, 402, 403, 429, 500, 503]) {
      const failures: Array<{ status?: number; networkError?: boolean }> = [];
      const { fetchImpl } = recorder(() => json({ error: { message: "the words of Yandex" } }, status));
      const reserve = createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl, onFailure: (info) => { failures.push(info); } })!;
      const response = await send(reserve);
      assert.equal(response.status, status, `status ${status}`);
      assert.deepEqual(await response.json(), { error: "model_unavailable" });
      assert.deepEqual(failures, [{ status }]);
    }
  });

  it("answers 503 and tells the caller on a network error; the caller's own deadline is not a failure of Yandex", async () => {
    const failures: Array<{ status?: number; networkError?: boolean }> = [];
    const { fetchImpl } = recorder(() => { throw new TypeError("fetch failed"); });
    const reserve = createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl, onFailure: (info) => { failures.push(info); } })!;
    const response = await send(reserve);
    assert.equal(response.status, 503);
    assert.deepEqual(failures, [{ networkError: true }]);

    const controller = new AbortController();
    controller.abort();
    failures.length = 0;
    await assert.rejects(() => send(reserve, memoryRequest, { signal: controller.signal }));
    assert.deepEqual(failures, [], "the deadline of the caller is not reported");
  });

  it("answers 502 and tells the caller when the answer holds no text", async () => {
    const failures: Array<{ status?: number; networkError?: boolean }> = [];
    const { fetchImpl } = recorder(() => json(yandexAnswer({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: null } }] })));
    const reserve = createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl, onFailure: (info) => { failures.push(info); } })!;
    const response = await send(reserve);
    assert.equal(response.status, 502);
    assert.deepEqual(failures, [{ status: 502 }]);
  });

  it("is not stopped by a handler of failures that throws", async () => {
    const { fetchImpl } = recorder(() => json({}, 500));
    const reserve = createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl, onFailure: () => { throw new Error("handler"); } })!;
    assert.equal((await send(reserve)).status, 500);
  });

  it("gives a request that is not json to nobody: it is a failure, not a request to Yandex", async () => {
    const { calls, fetchImpl } = recorder(() => json(yandexAnswer()));
    const reserve = createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl })!;
    const response = await reserve("https://openrouter.ai/api/v1/chat/completions", { method: "POST", body: "not json" });
    assert.equal(calls.length, 0);
    assert.equal(response.status, 400);
  });
});

describe("the place of the reserve in the chat function", () => {
  const source = readFileSync(new URL("../staysee-chat/index.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const memoryRoute = source.slice(source.indexOf("function memoryRoutedFetch"), source.indexOf("function auxRoutedFetch"));
  const auxRoute = source.slice(source.indexOf("function auxRoutedFetch"), source.indexOf("// ── Provider registry"));

  it("hands the reserve to the memory, and the owner is told only when the reserve fails too (or does not exist)", () => {
    assert.match(memoryRoute, /const reserve = yandexReserveFor\("memory_switched"\)/);
    assert.match(memoryRoute, /\.\.\.\(reserve \? \{ openrouter: \{ fetchImpl: reserve \} \} : \{\}\)/);
    assert.match(memoryRoute, /if \(!reserve && \(reason === "refused" \|\| reason === "paused"\)\) await sendProviderAlertSafely\("memory_switched"\)/);
  });

  it("hands the reserve to the short version of long messages only; pictures have none", () => {
    assert.match(auxRoute, /const reserve = kind === "summary" \? yandexReserveFor\("aux_switched"\) : undefined/);
    assert.match(auxRoute, /\.\.\.\(reserve \? \{ reserve: \{ fetchImpl: reserve \} \} : \{\}\)/);
    assert.match(auxRoute, /if \(!reserve && \(reason === "refused" \|\| reason === "paused"\)\) await sendProviderAlertSafely\("aux_switched"\)/);
  });

  it("builds the reserve from the key and the folder of the function, and tells the owner which work stands when it fails", () => {
    const helper = source.slice(source.indexOf("function yandexReserveFor"), source.indexOf("function memoryRoutedFetch"));
    assert.match(helper, /createYandexReserveFetch\(\{/);
    assert.match(helper, /Deno\.env\.get\(YANDEX_API_KEY_ENV\)/);
    assert.match(helper, /Deno\.env\.get\(YANDEX_FOLDER_ENV\)/);
    assert.match(helper, /sendProviderAlertSafely\(failureAlert\)/);
  });
});

describe("the daily cap of the reserve (03.12.2026)", () => {
  const meterOf = (allowed: boolean) => {
    const added: number[] = [];
    return { added, meter: { allowed: async () => allowed, add: async (usd: number) => { added.push(usd); } } };
  };

  it("sends nothing to Yandex when the cap is reached: a plain refusal, the owner told once", async () => {
    const { calls, fetchImpl } = recorder(() => json(yandexAnswer()));
    const { meter, added } = meterOf(false);
    let capped = 0;
    const reserve = createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl, spend: meter, onCapped: () => { capped += 1; } })!;
    const response = await send(reserve);
    assert.equal(calls.length, 0, "not a single request is paid");
    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), { error: "reserve_capped" });
    assert.equal(capped, 1);
    assert.deepEqual(added, []);
  });

  it("tells the meter what a paid answer cost (the cache counted), and nothing when the answer is a failure", async () => {
    const ok = meterOf(true);
    const good = recorder(() => json(yandexAnswer()));
    await send(createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl: good.fetchImpl, spend: ok.meter })!);
    assert.equal(ok.added.length, 1);
    assert.ok(Math.abs(ok.added[0] - 0.26 / 90) < 1e-7, `added ${ok.added[0]}`);

    const bad = meterOf(true);
    const refused = recorder(() => json({}, 503));
    await send(createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl: refused.fetchImpl, spend: bad.meter })!);
    assert.deepEqual(bad.added, []);
  });

  it("is not stopped by a meter or a handler that throws", async () => {
    const { fetchImpl } = recorder(() => json(yandexAnswer()));
    const broken = { allowed: async () => true, add: async () => { throw new Error("db"); } };
    assert.equal((await send(createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl, spend: broken })!)).status, 200);
    const stopped = { allowed: async () => false, add: async () => {} };
    const response = await send(createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl, spend: stopped, onCapped: () => { throw new Error("alert"); } })!);
    assert.equal(response.status, 429);
  });

  it("works as before without a meter", async () => {
    const { calls, fetchImpl } = recorder(() => json(yandexAnswer()));
    assert.equal((await send(createYandexReserveFetch({ apiKey: KEY, folderId: FOLDER, fetchImpl })!)).status, 200);
    assert.equal(calls.length, 1);
  });
});

describe("the cap in the chat function", () => {
  const source = readFileSync(new URL("../staysee-chat/index.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const helper = source.slice(source.indexOf("function yandexReserveFor"), source.indexOf("function memoryRoutedFetch"));

  it("gives the memory and the short versions one meter of the day, with the cap from the setting", () => {
    assert.match(source, /function reserveMeter\(\): ReserveSpendMeter \{/);
    assert.match(source, /backgroundReserveMeter \?\?= createReserveSpendMeter\(\{ store: createRpcReserveSpendStore\(makeServiceClient\(\)\), kind: BACKGROUND_RESERVE_KIND, capUsd: reserveDailyCapUsd\(Deno\.env\.get\(RESERVE_DAILY_CAP_ENV\)\) \}\);/);
    assert.match(helper, /spend: reserveMeter\(\),/);
    assert.match(helper, /onCapped: async \(\) => \{\n\s+await sendProviderAlertSafely\("reserve_capped"\);/);
  });

  it("does not put the reply of the chat under this cap", () => {
    const callModelAt = source.indexOf("async function callModel");
    assert.ok(callModelAt > 0);
    assert.doesNotMatch(source.slice(callModelAt, callModelAt + 20_000), /reserveMeter\(\)|spend:/);
  });
});
