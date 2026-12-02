/**
 * Nothing of a person leaves Cloud.ru (owner's decision of 28.11.2026: the way through OpenRouter is closed). The routes
 * have a place for a reserve, and the app sets none up.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";

import { AUX_MODEL_PROFILES, createCloudruFirstFetch } from "./cloudruFirstRoute.ts";
import { createMemoryV3RoutedFetch, MEMORY_V3_MODEL_PROFILES } from "./memoryV3/modelRoute.ts";
import { resetSearchProvidersForTests } from "./searchProviders.ts";

const OPENROUTER = "https://openrouter.ai/api/v1/chat/completions";
const request = () => ({ method: "POST", headers: {}, body: JSON.stringify({ model: "x", messages: [{ role: "user", content: "личное" }] }) });

/** Records every address asked, by anyone. */
async function watched(work: () => Promise<void>): Promise<string[]> {
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => { asked.push(String(url)); return new Response("{}", { status: 403 }); }) as typeof fetch;
  try {
    await work();
  } finally {
    globalThis.fetch = real;
  }
  return asked;
}

beforeEach(() => resetSearchProvidersForTests());

describe("without a reserve nothing goes anywhere but Cloud.ru", () => {
  const routes = {
    pictures: (cloudru: boolean, onSwitch?: () => void) => createCloudruFirstFetch({ profile: AUX_MODEL_PROFILES.image, ...(cloudru ? { cloudru: { apiKey: "k" } } : {}), ...(onSwitch ? { onSwitch } : {}) }),
    memory: (cloudru: boolean, onSwitch?: () => void) => createMemoryV3RoutedFetch({ profile: MEMORY_V3_MODEL_PROFILES.dialogue, ...(cloudru ? { cloudru: { apiKey: "k" } } : {}), ...(onSwitch ? { onSwitch } : {}) }),
  };

  for (const [name, route] of Object.entries(routes)) {
    it(`${name}: a refusal is a failure, tells the owner, and nothing else is asked, also during the pause`, async () => {
      let told = 0;
      const statuses: number[] = [];
      const asked = await watched(async () => {
        const send = route(true, () => { told += 1; });
        statuses.push((await send(OPENROUTER, request())).status, (await send(OPENROUTER, request())).status);
      });
      assert.deepEqual(statuses, [403, 403]);
      assert.equal(asked.length, 1, "Cloud.ru once, then the pause");
      assert.ok(asked[0].startsWith("https://foundation-models.api.cloud.ru/"), asked[0]);
      assert.equal(told, 2);
    });

    it(`${name}: without a key, and for a body that is not a request, nothing is sent at all`, async () => {
      const statuses: number[] = [];
      const asked = await watched(async () => {
        statuses.push((await route(false)(OPENROUTER, request())).status);
        statuses.push((await route(true)(OPENROUTER, { method: "POST", body: "not json" })).status);
      });
      assert.deepEqual(statuses, [503, 503]);
      assert.deepEqual(asked, []);
    });
  }
});

describe("the app sets up no reserve", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const chat = read("../staysee-chat/index.ts");
  const weekly = read("../weekly-reflection/index.ts");
  const routeCalls = [...chat.matchAll(/create(?:CloudruFirst|MemoryV3Routed)Fetch\(\{[\s\S]*?\n {2}\}\);/g)].map((match) => match[0]);

  it("the routes of the chat get no reserve but the one of Yandex, a Russian host (03.12.2026)", () => {
    assert.equal(routeCalls.length, 2);
    for (const call of routeCalls) {
      // The slot is fed only by the `reserve` of yandexReserveFor (a function of the chat), never by a fetch of its own or a plain global one.
      for (const slot of call.matchAll(/(?:\breserve|\bopenrouter):\s*\{\s*fetchImpl:\s*(\w+(?:\.\w+)*)/g)) assert.equal(slot[1], "reserve", call);
    }
    assert.equal((chat.match(/const reserve = [^;]*yandexReserveFor\(/g) ?? []).length, 2, "the memory and the short versions");
    const yandex = read("./yandexRoute.ts");
    assert.match(yandex, /https:\/\/ai\.api\.cloud\.yandex\.net/);
    assert.doesNotMatch(yandex, /openrouter\.ai|OPENROUTER_API_KEY/);
  });

  it("the chat never reads the key of OpenRouter for a job, and no memory run goes past the route", () => {
    assert.doesNotMatch(chat, /Deno\.env\.get\("OPENROUTER_API_KEY"\)/);
    assert.doesNotMatch(chat, /openrouterKey:|openrouterAccess|rerankFallback/);
    assert.doesNotMatch(chat, /Adapter\(\{\s*apiKey,\s*fetchImpl: globalThis/);
    assert.equal(chat.match(/apiKey: Deno\.env\.get\(CLOUDRU_API_KEY_ENV\)/g)?.length, 5, "pictures, long messages and the three memory runs");
  });

  it("the weekly reflection is written by a model of Cloud.ru and its cost is written down", () => {
    assert.doesNotMatch(weekly, /openrouter\.ai|OPENROUTER_API_KEY/);
    assert.match(weekly, /CLOUDRU_BASE_URL/);
    assert.match(weekly, /APPROVED_MODEL_DEEPSEEK_V4_PRO_CLOUDRU/);
    assert.match(weekly, /callKind: "weekly_reflection"/);
  });

  it("the month summary is written by a model of Cloud.ru and its cost is written down", () => {
    const month = read("../month-summary/index.ts");
    assert.doesNotMatch(month, /openrouter\.ai|OPENROUTER_API_KEY/);
    assert.match(month, /CLOUDRU_BASE_URL/);
    assert.match(month, /APPROVED_MODEL_DEEPSEEK_V4_PRO_CLOUDRU/);
    assert.match(month, /callKind: "month_summary"[\s\S]*callKind: "trial_report"/);
  });
});
