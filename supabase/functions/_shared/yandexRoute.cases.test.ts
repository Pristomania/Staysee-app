/**
 * The reserve of the chat reply on Yandex AI Studio (02.12.2026): the id of the model, the cost, when Cloud.ru counts as failed, the
 * header that switches the logging off, and the place of the reserve in the chain of the chat function.
 * Run: npx tsx --test supabase/functions/_shared/yandexRoute.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { buildChatModelParameters } from "./chatModelParameters.ts";
import { resetProviderAlertsForTests, sendProviderAlertSafely } from "./providerAlert.ts";
import {
  CLOUDRU_ATTEMPT_TIMEOUT_MS,
  YANDEX_BASE_URL,
  YANDEX_NO_LOGGING_HEADERS,
  isHostFailure,
  isYandexModelId,
  yandexCostUsd,
  yandexReserveModelId,
  yandexWorstCaseCostUsd,
} from "./yandexRoute.ts";

const near = (actual: number | undefined, expected: number, label: string) => {
  assert.ok(typeof actual === "number" && Math.abs(actual - expected) < 1e-6, `${label}: ${actual} is not ${expected}`);
};

describe("the model of the reserve", () => {
  it("is built from the folder of the owner, and not from anything that is not a folder id", () => {
    assert.equal(yandexReserveModelId("b1gciufm69fg1h3auk7p"), "gpt://b1gciufm69fg1h3auk7p/deepseek-v4.1-flash/latest");
    assert.equal(yandexReserveModelId("  b1gciufm69fg1h3auk7p \n"), "gpt://b1gciufm69fg1h3auk7p/deepseek-v4.1-flash/latest");
    for (const bad of [undefined, null, "", "short", "B1GCIUFM69FG1H3AUK7P", "../../etc/passwd", "b1gciufm69fg1h3auk7p/x", "b1gciufm69fg1h3auk7p?x=1"]) {
      assert.equal(yandexReserveModelId(bad as string | null | undefined), null, String(bad));
    }
  });

  it("is recognised by its id, and the others are not", () => {
    assert.equal(isYandexModelId("gpt://b1gciufm69fg1h3auk7p/deepseek-v4.1-flash/latest"), true);
    for (const other of ["deepseek-ai/DeepSeek-V4-Pro", "moonshotai/Kimi-K2.6", "openai/gpt-4o-2024-08-06", ""]) {
      assert.equal(isYandexModelId(other), false, other);
    }
  });

  it("is asked without thinking, at the temperature of the chat", () => {
    assert.deepEqual(buildChatModelParameters("gpt://b1gciufm69fg1h3auk7p/deepseek-v4.1-flash/latest", 0.85), {
      temperature: 0.85,
      reasoning_effort: "none",
    });
  });

  it("is asked on the host the measurements used, with the logging switched off", () => {
    assert.equal(YANDEX_BASE_URL, "https://ai.api.cloud.yandex.net/v1");
    assert.deepEqual({ ...YANDEX_NO_LOGGING_HEADERS }, { "x-data-logging-enabled": "false" });
  });
});

describe("what a reply of the reserve costs", () => {
  // The same numbers the run of 02.12.2026 had: acute probe 0.9632 roubles, medicine probe (cache missed) 3.4619 roubles, at 90 roubles a dollar.
  it("counts the cached part of the prompt at the lower price", () => {
    near(
      yandexCostUsd({ prompt_tokens: 11130, completion_tokens: 202, prompt_tokens_details: { cached_tokens: 11008 } }),
      0.9632 / 90,
      "acute probe",
    );
  });

  it("counts a request the cache missed at the full price", () => {
    near(yandexCostUsd({ prompt_tokens: 11143, completion_tokens: 238, prompt_tokens_details: { cached_tokens: 0 } }), 3.4619 / 90, "medicine probe");
    near(yandexCostUsd({ prompt_tokens: 11143, completion_tokens: 238 }), 3.4619 / 90, "no cache details at all");
  });

  it("is undefined (never zero) when the usage cannot be trusted", () => {
    for (const bad of [undefined, null, {}, { prompt_tokens: -1, completion_tokens: 3 }, { prompt_tokens: 10, completion_tokens: Number.NaN },
      { prompt_tokens: 10, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 11 } }]) {
      assert.equal(yandexCostUsd(bad as never), undefined);
    }
  });

  it("has a worst case that is never lower than the real cost", () => {
    const worst = yandexWorstCaseCostUsd(11130, 202);
    assert.ok(worst > (yandexCostUsd({ prompt_tokens: 11130, completion_tokens: 202, prompt_tokens_details: { cached_tokens: 11008 } }) as number));
    near(worst, (11130 * 0.3 + 202 * 0.5) / 1000 / 90, "worst case");
    assert.equal(yandexWorstCaseCostUsd(Number.NaN, -5), 0);
  });
});

describe("when Cloud.ru counts as failed as a whole", () => {
  it("a network error, silence, a server error, too many requests and a refusal of the key or the balance", () => {
    assert.equal(isHostFailure({ networkError: true }), true);
    for (const status of [500, 502, 503, 504, 429, 401, 402, 403]) assert.equal(isHostFailure({ status }), true, String(status));
  });

  it("a bad request or a plain answer is the model's own matter", () => {
    for (const status of [200, 400, 404, 422]) assert.equal(isHostFailure({ status }), false, String(status));
    assert.equal(isHostFailure({}), false);
  });

  it("waits for Cloud.ru longer than its slowest measured reply and shorter than a person can wait", () => {
    assert.ok(CLOUDRU_ATTEMPT_TIMEOUT_MS >= 20_000 && CLOUDRU_ATTEMPT_TIMEOUT_MS <= 45_000);
  });
});

describe("the owner is told when the reserve answers", () => {
  it("once in half an hour, in plain words, with no word of a person in it", async () => {
    resetProviderAlertsForTests();
    const sent: string[] = [];
    const mailer = async (text: string) => { sent.push(text); return true; };
    assert.equal(await sendProviderAlertSafely("chat_switched", { now: 1, botToken: null, chatId: null, mailer }), true);
    assert.equal(await sendProviderAlertSafely("chat_switched", { now: 2, botToken: null, chatId: null, mailer }), false);
    assert.equal(sent.length, 1);
    assert.match(sent[0], /Яндекс/u);
    assert.match(sent[0], /Cloud\.ru/u);
    assert.match(sent[0], /код chat_switched/u);
    resetProviderAlertsForTests();
  });
});

describe("the place of the reserve in the chain of the chat function", () => {
  const source = readFileSync(new URL("../staysee-chat/index.ts", import.meta.url), "utf8").replaceAll("\r\n", "\n");

  it("is asked after the main model and only when the main model is on Cloud.ru", () => {
    const primary = source.indexOf("const primaryResult = await attempt(");
    const reserve = source.indexOf('await attempt("yandex", YANDEX_RESERVE_CONFIG, reserveModel)');
    assert.ok(primary > 0 && reserve > primary, "the reserve comes after the main model");
    assert.match(source, /if \(reserveModel && hostForModel\(primaryModel\) === "cloudru"\)/);
  });

  it("is not a provider the settings of the function can choose as the main one", () => {
    const registry = source.slice(source.indexOf("const PROVIDERS: Record<AiProvider"), source.indexOf("const YANDEX_RESERVE_CONFIG"));
    assert.doesNotMatch(registry, /\n {2}yandex: \{/);
    assert.doesNotMatch(source, /type AiProvider = [^;]*"yandex"/);
  });

  it("carries the header that switches the logging off, and never the usage flag of OpenRouter", () => {
    assert.match(source, /extraHeaders: \{ \.\.\.YANDEX_NO_LOGGING_HEADERS \}/);
    assert.match(source, /provider === "cloudru" \|\| provider === "yandex" \? \{\} : \{ usage: \{ include: true \} \}/);
  });

  it("gives Cloud.ru a limit of waiting only when the reserve exists, and skips the other Cloud.ru model when the host itself failed", () => {
    assert.match(source, /provider === "cloudru" && reserveModel \? \{ signal: AbortSignal\.timeout\(CLOUDRU_ATTEMPT_TIMEOUT_MS\) \}/);
    assert.match(source, /const skipAlternate = cloudruHostFailed && reserveModel !== null;/);
    assert.match(source, /if \(!skipAlternate && fallbackModelOverride && fallbackModelOverride !== primaryModel\)/);
  });

  it("has no reserve without both the key and the folder", () => {
    assert.match(source, /Deno\.env\.get\(YANDEX_API_KEY_ENV\) \? yandexReserveModelId\(Deno\.env\.get\(YANDEX_FOLDER_ENV\)\) : null/);
  });

  it("counts the cost of the reserve from its usage and tells the owner", () => {
    assert.match(source, /provider === "yandex"\n\s+\? yandexCostUsd\(data\.usage\) \?\? yandexWorstCaseCostUsd\(/);
    assert.match(source, /await sendProviderAlertSafely\("chat_switched"\)/);
  });
});

console.log("yandexRoute.cases.test.ts — all passed");
