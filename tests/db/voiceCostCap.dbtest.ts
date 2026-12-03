import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import { VOICE_PACK } from "../../supabase/functions/_shared/plans.ts";
import { adminClient, createUser, deleteUser, must } from "./helpers.ts";

// Migration 158: the money of the voice is limited like its minutes (owner, 03.12.2026). The reserve on Yandex costs more than the main host, so
// the money of a plan's voice can end before its minutes; then voice_allowance says 'voice_cost_cap' and the app tells the person to write to support.

const DAY = 24 * 60 * 60 * 1000;
/** Roubles a second of the dictation on the main host, at 90 roubles a dollar; the cap is the plan's seconds at this price and a tenth over. */
const USD_PER_SECOND = 0.01 / 90;

interface Voice { allowed: boolean; reason: string | null; limit_seconds: number | null; used_seconds: number; pack_seconds_left: number; voice_spent_usd: number; voice_cap_usd: number | null }

describe("the money of the voice on the real database", () => {
  let admin: SupabaseClient;
  let userId = "";

  before(async () => {
    admin = adminClient();
    userId = await createUser(admin, "voice-cap");
  });

  after(async () => {
    await admin.from("ai_usage_logs").delete().eq("user_id", userId);
    await admin.from("voice_packs").delete().eq("user_id", userId);
    await deleteUser(admin, userId);
  });

  async function plan(tier: "free" | "basic" | "premium", extra: Record<string, unknown> = {}) {
    await admin.from("ai_usage_logs").delete().eq("user_id", userId);
    await admin.from("voice_packs").delete().eq("user_id", userId);
    await must(
      admin.from("user_usage_tiers").update({
        tier, unlimited_usage: false, is_suspended: false, access_source: "manual", paid_access_until: null, cost_reset_at: null,
        period_started_at: new Date(Date.now() - DAY).toISOString(), period_requests_used: 0, daily_requests_used: 0, daily_request_limit: 1000, ...extra,
      }).eq("user_id", userId).select("user_id"),
      "set the plan",
    );
  }
  const rpc = async <T>(name: string, args: Record<string, unknown>) => await must(admin.rpc(name, args), name) as T;
  const voice = () => rpc<Voice>("voice_allowance", { p_user_id: userId });
  const say = (seconds: number, costUsd: number, kind: "voice_dictation" | "voice_speech" = "voice_speech", model = "yandex/speechkit-tts") => rpc("record_voice_usage", {
    p_user_id: userId, p_conversation_id: randomUUID(), p_call_kind: kind, p_model: model, p_cost: costUsd, p_seconds: seconds, p_latency_ms: 1,
  });

  it("holds the plan's seconds at the price of the main host, a tenth over", async () => {
    await plan("basic");
    const basic = await voice();
    assert.equal(basic.limit_seconds, 6000);
    assert.ok(Math.abs(Number(basic.voice_cap_usd) - 6000 * USD_PER_SECOND * 1.1) < 1e-6, String(basic.voice_cap_usd));
    await plan("premium");
    const premium = await voice();
    assert.ok(Math.abs(Number(premium.voice_cap_usd) - 14400 * USD_PER_SECOND * 1.1) < 1e-6, String(premium.voice_cap_usd));
  });

  it("stops the voice when its money is spent while minutes are left, and says so", async () => {
    await plan("basic");
    await say(100, 0.7);
    let now = await voice();
    assert.equal(now.allowed, true, "under the cap");
    await say(10, 0.04, "voice_dictation", "yandex/speechkit-stt");
    now = await voice();
    assert.equal(now.allowed, false);
    assert.equal(now.reason, "voice_cost_cap");
    assert.equal(now.used_seconds, 110, "the minutes are left: only the money is not");
  });

  it("does not count what the chat cost, only the voice", async () => {
    await plan("basic");
    await must(admin.from("ai_usage_logs").insert({ user_id: userId, model: "x", cost: 5 }).select("id"), "chat cost");
    const now = await voice();
    assert.equal(now.allowed, true);
    assert.equal(Number(now.voice_spent_usd), 0);
  });

  it("never trips before the minutes on the main host's own price, and gives the minutes their reason first", async () => {
    await plan("basic");
    for (let n = 0; n < 9; n += 1) await say(600, 600 * USD_PER_SECOND, "voice_dictation", "GigaChat/GigaASR");
    await say(590, 590 * USD_PER_SECOND, "voice_dictation", "GigaChat/GigaASR");
    const nearly = await voice();
    assert.equal(nearly.used_seconds, 5990);
    assert.equal(nearly.allowed, true, "ten seconds of minutes left at the main host's price: the money is not the first to end");
    await say(10, 10 * USD_PER_SECOND, "voice_dictation", "GigaChat/GigaASR");
    assert.equal((await voice()).reason, "minutes_used", "the minutes end first, and they are what the person is told");
  });

  it("adds the bought minutes to the cap", async () => {
    await plan("basic");
    await say(60, 0.74);
    assert.equal((await voice()).reason, "voice_cost_cap");
    await rpc("grant_voice_pack", { p_user_id: userId, p_payment_ref: `db-${randomUUID()}`, p_seconds: VOICE_PACK.seconds });
    const now = await voice();
    assert.equal(now.allowed, true, "the pack brings its share of the money");
    assert.ok(Math.abs(Number(now.voice_cap_usd) - (6000 + VOICE_PACK.seconds) * USD_PER_SECOND * 1.1) < 1e-6);
  });

  it("is given back by the reset of the spending that support makes, the same one that restores the chat", async () => {
    await plan("basic");
    await say(60, 0.74);
    assert.equal((await voice()).reason, "voice_cost_cap");
    await must(admin.from("user_usage_tiers").update({ cost_reset_at: new Date().toISOString() }).eq("user_id", userId).select("user_id"), "support reset");
    const now = await voice();
    assert.equal(now.allowed, true);
    assert.equal(Number(now.voice_spent_usd), 0);
  });

  it("has no cap on an account without limits and none on a plan without voice", async () => {
    await plan("premium", { unlimited_usage: true });
    await say(60, 50);
    const unlimited = await voice();
    assert.equal(unlimited.allowed, true);
    assert.equal(unlimited.voice_cap_usd, null);
    await plan("free");
    assert.equal((await voice()).reason, "no_voice_in_plan");
  });
});
