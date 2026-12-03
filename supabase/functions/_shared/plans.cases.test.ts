/**
 * The tariff constructor: one table of what each plan includes (supabase/functions/_shared/plans.ts), its mirror for
 * the app (src/lib/plans.ts), and everything that must say the same: the reply ceilings the chat really uses, the
 * limits the database enforces (migrations 087, 115 and 117), the tariffs page of the site.
 * Run: ./node_modules/.bin/tsx.cmd supabase/functions/_shared/plans.cases.test.ts
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { register } from "node:module";
import { describe, it } from "node:test";

// cost.ts (and its transitive Edge imports) use Deno-style `npm:` specifiers; remap them for local tsx.
register(
  `data:text/javascript,${encodeURIComponent(`
export async function resolve(specifier, context, nextResolve) {
  if (typeof specifier === "string" && specifier.startsWith("npm:")) {
    const rest = specifier.slice(4);
    const bare = rest.startsWith("@") ? "@" + rest.slice(1).split("@")[0] : rest.split("@")[0];
    return nextResolve(bare, context);
  }
  return nextResolve(specifier, context);
}
`)}`,
);
const g = globalThis as typeof globalThis & { Deno?: { env: { get: (key: string) => string | undefined } } };
if (!g.Deno) g.Deno = { env: { get: () => undefined } };

const server = await import("./plans.ts");
const client = await import("../../../src/lib/plans.ts");
const { TIER_CONFIG } = await import("./cost.ts");
const { TARIFFS } = await import("../../../scripts/lib/site-pages.mjs");

const { PLANS, planFor, isFeatureAvailable, normalizePlanId, PLAN_FEATURES, VOICE_LEVELS, voiceInputFor, monthsPhrase } = server;
const { CALM_ERRORS } = await import("./cost.ts");

describe("what each plan includes", () => {
  it("free: one conversation, 1200-token replies, typing only, no cross-conversation memory, no dynamics, no file attachments", () => {
    const free = PLANS.free;
    assert.equal(free.maxConversations, 1);
    assert.equal(free.maxTokensOutput, 1200);
    assert.deepEqual(free.features, { crossMemory: false, conversationDynamics: false, fileAttachments: false, monthSummary: false, voiceChoice: false });
    assert.equal(free.voiceInput, "none");
    assert.equal(free.messages, 30);
    assert.equal(free.priceRub, 0);
    assert.deepEqual([free.typedCharsLimit, free.historyChars, free.voiceMinutes, free.picturesPerPeriod, free.filesPerPeriod], [1500, 7500, 0, 0, 0]);
  });

  it("basic: three conversations, 1600-token replies, memory, dynamics, voice and file attachments", () => {
    const basic = PLANS.basic;
    assert.equal(basic.maxConversations, 3);
    assert.equal(basic.maxTokensOutput, 1600);
    assert.deepEqual(basic.features, { crossMemory: true, conversationDynamics: true, fileAttachments: true, monthSummary: false, voiceChoice: false });
    assert.equal(PLANS.premium.features.monthSummary, true, "the month summary is the premium plan's (28.11.2026)");
    assert.equal(PLANS.premium.features.voiceChoice, true, "the choice of the voice is the premium plan's (03.12.2026)");
    assert.equal(basic.voiceInput, "ai", "dictation recognised on Cloud.ru, within the minutes");
    assert.deepEqual([basic.priceRub, basic.periodDays, basic.messages], [2490, 30, 300]);
    assert.deepEqual([basic.typedCharsLimit, basic.historyChars, basic.voiceMinutes, basic.picturesPerPeriod, basic.filesPerPeriod], [2000, 11500, 100, 30, 10]);
  });

  it("premium: six conversations, 2000-token replies, everything of basic and the good voice input with AI", () => {
    const premium = PLANS.premium;
    assert.equal(premium.maxConversations, 6);
    assert.equal(premium.maxTokensOutput, 2000);
    assert.deepEqual(premium.features, { ...PLANS.basic.features, monthSummary: true, voiceChoice: true });
    assert.equal(premium.voiceInput, "ai");
    assert.deepEqual([premium.priceRub, premium.periodDays, premium.messages], [4900, 30, 700]);
    assert.deepEqual([premium.typedCharsLimit, premium.historyChars, premium.voiceMinutes, premium.picturesPerPeriod, premium.filesPerPeriod], [2000, 13500, 240, 70, 30]);
  });

  it("a higher plan never gives less than a lower one", () => {
    const order = ["free", "basic", "premium"] as const;
    for (let i = 1; i < order.length; i += 1) {
      const lower = PLANS[order[i - 1]];
      const higher = PLANS[order[i]];
      assert.ok(higher.maxConversations >= lower.maxConversations, `${order[i]}: conversations`);
      assert.ok(higher.maxTokensOutput >= lower.maxTokensOutput, `${order[i]}: reply ceiling`);
      assert.ok(higher.messages >= lower.messages, `${order[i]}: messages`);
      for (const feature of Object.keys(lower.features) as Array<keyof typeof lower.features>) {
        assert.ok(!lower.features[feature] || higher.features[feature], `${order[i]}: ${feature}`);
      }
      assert.ok(VOICE_LEVELS.indexOf(higher.voiceInput) >= VOICE_LEVELS.indexOf(lower.voiceInput), `${order[i]}: voice input`);
    }
  });

  it("an unknown or missing plan is treated as free, never as a paid one", () => {
    for (const value of [undefined, null, "", "enterprise", "BASIC ", 7]) {
      assert.equal(planFor(value as never).id, "free", String(value));
      assert.equal(isFeatureAvailable(value as never, "voiceInput"), false, String(value));
    }
    assert.equal(normalizePlanId("basic"), "basic");
    assert.equal(planFor("premium").id, "premium");
  });

  it("every feature has a name the app can show, and a locked one can be told apart", () => {
    assert.deepEqual([...PLAN_FEATURES].sort(), ["conversationDynamics", "crossMemory", "fileAttachments", "monthSummary", "voiceChoice", "voiceInput"]);
    assert.equal(isFeatureAvailable("free", "fileAttachments"), false);
    assert.equal(isFeatureAvailable("basic", "fileAttachments"), true);
    assert.equal(isFeatureAvailable("free", "voiceInput"), false, "typing only on the free plan");
    assert.equal(isFeatureAvailable("basic", "voiceInput"), true);
    assert.equal(isFeatureAvailable("premium", "voiceInput"), true);
  });

  it("the AI voice input is built and belongs to the paid plans", () => {
    assert.equal(voiceInputFor("free"), "none");
    assert.equal(voiceInputFor("basic"), "ai");
    assert.equal(voiceInputFor("premium"), "ai");
    assert.equal(voiceInputFor("premium", false), "device", "were it switched off, premium would still have voice");
    assert.equal(voiceInputFor(undefined, true), "none", "an unknown plan is the free one");
  });

  it("a message may be as long as its kind allows on that plan", () => {
    const { messageCharsLimit, normalizeInputKind } = server;
    assert.deepEqual(["typed", "dictated", "file"].map((kind) => messageCharsLimit("free", kind as never)), [1500, 1500, 1500]);
    assert.deepEqual(["typed", "dictated", "file"].map((kind) => messageCharsLimit("basic", kind as never)), [2000, 4500, 10000]);
    assert.deepEqual(["typed", "dictated", "file"].map((kind) => messageCharsLimit("premium", kind as never)), [2000, 4500, 10000]);
    assert.equal(messageCharsLimit("free", "typed", true), 10000, "an account without a limit");
    assert.deepEqual([undefined, "x", "file", "dictated"].map(normalizeInputKind), ["typed", "typed", "file", "dictated"]);
  });
});

describe("months are written correctly", () => {
  it("1 месяц, 2 to 4 месяца, the rest месяцев", () => {
    const expected: Record<number, string> = { 1: "1 месяц", 2: "2 месяца", 3: "3 месяца", 4: "4 месяца", 5: "5 месяцев", 6: "6 месяцев", 11: "11 месяцев", 12: "12 месяцев", 21: "21 месяц", 22: "22 месяца" };
    for (const [count, text] of Object.entries(expected)) assert.equal(monthsPhrase(Number(count)), text, count);
  });

  it("the refusal of the free plan says when the messages come back, from the plans table", () => {
    const months = PLANS.free.renewAfterIdleMonths!;
    assert.ok(CALM_ERRORS.freeUsedUp.includes(`через ${monthsPhrase(months)} после последнего сообщения`), CALM_ERRORS.freeUsedUp);
    assert.ok(CALM_ERRORS.freeUsedUp.startsWith("Бесплатные сообщения закончились."));
  });
});

describe("the chat uses these numbers", () => {
  it("the reply ceilings the chat applies are the plans' ceilings", () => {
    for (const id of ["free", "basic", "premium"] as const) {
      assert.equal(TIER_CONFIG[id].maxTokensOutput, PLANS[id].maxTokensOutput, id);
    }
  });
});

describe("the app's copy of the table is the server's", () => {
  it("is identical", () => {
    assert.deepEqual(client.PLANS, PLANS);
    assert.deepEqual(client.PACK, server.PACK, "the bought messages are the same on both sides");
    assert.deepEqual(client.VOICE_PACK, server.VOICE_PACK);
    assert.deepEqual([client.DICTATED_CHARS_LIMIT, client.FILE_CHARS_LIMIT], [server.DICTATED_CHARS_LIMIT, server.FILE_CHARS_LIMIT]);
    for (const tier of ["free", "basic", "premium"] as const) {
      for (const kind of ["typed", "dictated", "file"] as const) assert.equal(client.messageCharsLimit(tier, kind), server.messageCharsLimit(tier, kind));
    }
    assert.deepEqual([...client.PLAN_FEATURES], [...PLAN_FEATURES]);
    assert.deepEqual([...client.VOICE_LEVELS], [...VOICE_LEVELS]);
    assert.equal(client.AI_VOICE_BUILT, server.AI_VOICE_BUILT, "the flag that says the AI voice exists is the same on both sides");
    for (const value of [undefined, "free", "basic", "premium", "x"]) {
      assert.equal(client.planFor(value as never).id, planFor(value as never).id);
    }
  });
});

describe("the database and the site say the same", () => {
  const dir = new URL("../../migrations/", import.meta.url);
  const sql = (suffix: string) => {
    const file = readdirSync(dir).find((name) => name.endsWith(suffix));
    assert.ok(file, `migration ${suffix} exists`);
    return readFileSync(new URL(file!, dir), "utf8");
  };

  it("conversations per plan match migration 087", () => {
    const rows = sql("_087_plan_features.sql");
    const rooms = (tier: string) => Number(new RegExp(`UPDATE public\\.usage_tier_limits\\s+SET max_conversations\\s*=\\s*(\\d+)\\s+WHERE tier\\s*=\\s*'${tier}'`, "i").exec(rows)?.[1]);
    assert.equal(rooms("free"), PLANS.free.maxConversations, "free rooms");
    assert.equal(rooms("basic"), PLANS.basic.maxConversations, "basic rooms");
    assert.equal(Number(/\(\s*'premium'\s*,\s*'month'\s*,\s*\d+\s*,\s*[\d.]+\s*,\s*(\d+)\s*\)/i.exec(rows)?.[1]), PLANS.premium.maxConversations, "premium rooms");
  });

  it("messages, pictures, files and the hidden ceilings are those of migration 117; the ceilings stay out of the app", () => {
    const text = sql("_117_tariffs_2026_11.sql");
    const rubles: Record<string, number> = { free: 100, basic: 1200, premium: 2700 };
    for (const id of ["free", "basic", "premium"] as const) {
      const row = new RegExp(`SET period_request_limit = (\\d+),\\s+cost_cap_usd = ([\\d.]+),\\s+pictures_limit = (\\d+),\\s+files_limit = (\\d+)\\s+WHERE tier = '${id}'`).exec(text);
      assert.ok(row, id);
      assert.deepEqual([Number(row![1]), Number(row![3]), Number(row![4])], [PLANS[id].messages, PLANS[id].picturesPerPeriod, PLANS[id].filesPerPeriod], id);
      assert.equal(Math.round(Number(row![2]) * 90), rubles[id], `${id}: ceiling`);
    }
    assert.equal(JSON.stringify(PLANS).includes("cost_cap"), false);
  });

  it("the last definition of each order function asks the prices of the plans and the packs", () => {
    // Whoever redefines an order function later must keep these amounts (premium 4 900 since 30.11.2026).
    const dir = new URL("../../migrations/", import.meta.url);
    const all = readdirSync(dir).filter((name) => name.endsWith(".sql")).sort().map((name) => readFileSync(new URL(name, dir), "utf8")).join("\n");
    const expected = [PLANS.basic.priceRub, PLANS.premium.priceRub, server.PACK.priceRub, server.VOICE_PACK.priceRub].map((rub) => rub * 100);
    for (const name of ["create_billing_live_order", "create_robokassa_test_order"]) {
      const body = all.slice(all.lastIndexOf(`FUNCTION public.${name}(`.replace("FUNCTION", "OR REPLACE FUNCTION"))).split("$$;")[0];
      const amounts = ["basic", "premium", "pack100", "voice60"].map((product) => Number(new RegExp(`WHEN '${product}' THEN v_amount:=(\\d+)`).exec(body)?.[1]));
      assert.deepEqual(amounts, expected, name);
    }
  });

  it("the voice minutes are those of migration 150, the bought voice that of 117", () => {
    // Migration 115 made the column; migration 150 set the minutes of 30.11.2026.
    const limits = sql("_150_voice_minutes.sql");
    const seconds = /CASE tier WHEN 'basic' THEN (\d+) WHEN 'premium' THEN (\d+) ELSE 0 END/.exec(limits);
    assert.deepEqual([Number(seconds?.[1]), Number(seconds?.[2])], [PLANS.basic.voiceMinutes * 60, PLANS.premium.voiceMinutes * 60]);
    assert.deepEqual([PLANS.basic.voiceMinutes, PLANS.premium.voiceMinutes], [100, 240]);
    const text = sql("_117_tariffs_2026_11.sql");
    assert.equal(Number(/p_seconds integer DEFAULT (\d+)/.exec(text)?.[1]), server.VOICE_PACK.seconds);
    assert.equal(Number(/interval '(\d+) months'/.exec(text.slice(text.indexOf("grant_voice_pack")))?.[1]), server.VOICE_PACK.validMonths);
    assert.equal(server.VOICE_PACK.priceRub, 390);
  });

  it("the bought messages match migrations 090 and 117: 100 messages, 12 months, the quiet allowance per message", () => {
    const first = sql("_090_message_packs.sql");
    const text = sql("_117_tariffs_2026_11.sql");
    assert.equal(Number(/p_messages\s+int\s+DEFAULT\s+(\d+)/i.exec(first)?.[1]), server.PACK.messages, "default size of a pack");
    assert.equal(Number(/p_messages\s*\*\s*([\d.]+)/i.exec(text)?.[1]), server.PACK.costAllowancePerMessageUsd, "allowance per message");
    assert.equal(Number(/interval\s+'(\d+) months'/i.exec(text.slice(text.indexOf("grant_message_pack(")))?.[1]), server.PACK.validMonths, "validity");
    assert.equal(server.PACK.priceRub, 990);
  });

  it("the free messages come back after the same number of months in the plans table and in migration 086", () => {
    const text = sql("_086_free_tariff_renewal.sql");
    const months = /SET renew_after_idle_months\s*=\s*(\d+)\s+WHERE tier\s*=\s*'free'/i.exec(text);
    assert.equal(Number(months?.[1]), PLANS.free.renewAfterIdleMonths);
    assert.equal(PLANS.basic.renewAfterIdleMonths, null, "a paid plan renews by its own period, not by idleness");
    assert.equal(PLANS.premium.renewAfterIdleMonths, null);
    assert.equal(TARIFFS.free.renewMonths, PLANS.free.renewAfterIdleMonths, "the site says the same");
  });

  it("the tariffs page of the site shows the same numbers", () => {
    assert.equal(TARIFFS.free.messages, PLANS.free.messages);
    assert.equal(TARIFFS.basic.messages, PLANS.basic.messages);
    assert.equal(TARIFFS.basic.priceRub, PLANS.basic.priceRub);
    assert.equal(TARIFFS.basic.periodDays, PLANS.basic.periodDays);
    assert.equal(TARIFFS.premium.messages, PLANS.premium.messages);
    assert.equal(TARIFFS.premium.priceRub, PLANS.premium.priceRub);
    assert.equal(TARIFFS.premium.periodDays, PLANS.premium.periodDays);
  });

  it("the site and the app agree on every plan's conversations, labels and what is open or closed", () => {
    for (const id of ["free", "basic", "premium"] as const) {
      const site = TARIFFS[id];
      const plan = PLANS[id];
      assert.equal(site.label, plan.label, `${id}: name`);
      assert.equal(site.conversations, plan.maxConversations, `${id}: conversations`);
      assert.deepEqual(
        site.features,
        { ...plan.features, voiceInput: plan.voiceInput !== "none" },
        `${id}: what is open and what is closed`,
      );
    }
  });
});
