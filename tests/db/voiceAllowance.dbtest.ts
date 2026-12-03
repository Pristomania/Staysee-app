import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createUser, deleteUser, must } from "./helpers.ts";
import { PLANS } from "../../supabase/functions/_shared/plans.ts";

// Migration 115: the minutes of voice (dictation and «Слушать» together) of a plan, counted from the seconds of audio
// written with the costs, in the period of the plan; the quiet ceiling of money stops the voice too.

interface Allowance {
  tier: string;
  unlimited: boolean;
  allowed: boolean;
  reason: string | null;
  limit_seconds: number | null;
  used_seconds: number;
  pack_seconds_left?: number;
  /** Migration 158: what the voice cost this period and the most it may cost (null for an account without limits). */
  voice_spent_usd?: number;
  voice_cap_usd?: number | null;
}

const DAY = 24 * 60 * 60 * 1000;

const BASIC = PLANS.basic.voiceMinutes * 60;

describe("voice allowance on the real database", () => {
  let admin: SupabaseClient;
  let userId = "";

  before(async () => {
    admin = adminClient();
    userId = await createUser(admin, "voice");
  });

  after(async () => {
    await admin.from("ai_usage_logs").delete().eq("user_id", userId);
    await deleteUser(admin, userId);
  });

  async function plan(tier: "free" | "basic" | "premium", extra: Record<string, unknown> = {}) {
    await admin.from("ai_usage_logs").delete().eq("user_id", userId);
    await must(
      admin.from("user_usage_tiers").update({
        tier, unlimited_usage: false, is_suspended: false, access_source: "manual", paid_access_until: null,
        period_started_at: new Date(Date.now() - DAY).toISOString(), ...extra,
      }).eq("user_id", userId).select("user_id"),
      "set the plan",
    );
  }

  async function spend(seconds: number, options: { cost?: number; ago?: number } = {}) {
    await must(
      admin.from("ai_usage_logs").insert({
        user_id: userId, model: "GigaChat/GigaASR", call_kind: "voice_dictation", cost_category: "automatic",
        cost: options.cost ?? 0, audio_seconds: seconds,
        created_at: new Date(Date.now() - (options.ago ?? 0)).toISOString(),
      }).select("id"),
      "write a voice cost",
    );
  }

  async function allowance(): Promise<Allowance> {
    return await must(admin.rpc("voice_allowance", { p_user_id: userId }), "voice_allowance") as Allowance;
  }

  it("gives each paid plan the minutes of the tariff constructor (migration 150)", async () => {
    await plan("basic");
    const { voice_spent_usd: spent, voice_cap_usd: cap, ...basic } = await allowance();
    assert.deepEqual(basic, { tier: "basic", unlimited: false, allowed: true, reason: null, limit_seconds: BASIC, used_seconds: 0, pack_seconds_left: 0 });
    assert.equal(spent, 0);
    assert.ok(Math.abs(Number(cap) - BASIC * (0.01 / 90) * 1.1) < 1e-9, "the cap of the money of the voice (migration 158)");
    await plan("premium");
    assert.equal((await allowance()).limit_seconds, PLANS.premium.voiceMinutes * 60);
  });

  it("gives the free plan no voice", async () => {
    await plan("free");
    const result = await allowance();
    assert.equal(result.allowed, false);
    assert.equal(result.reason, "no_voice_in_plan");
  });

  it("counts the seconds of the period and stops when they are out", async () => {
    await plan("basic");
    await spend(BASIC - 9.5);
    await spend(500, { ago: 3 * DAY });
    let result = await allowance();
    assert.equal(result.allowed, true);
    assert.equal(result.used_seconds, BASIC - 9.5, "an earlier period is not counted");
    await spend(10);
    result = await allowance();
    assert.equal(result.allowed, false);
    assert.equal(result.reason, "minutes_used");
  });

  it("starts a month plan again after thirty days", async () => {
    await plan("basic", { period_started_at: new Date(Date.now() - 31 * DAY).toISOString() });
    await spend(BASIC, { ago: 2 * DAY });
    const result = await allowance();
    assert.equal(result.used_seconds, 0);
    assert.equal(result.allowed, true);
  });

  it("stops at the quiet ceiling of money", async () => {
    await plan("basic");
    await spend(1, { cost: 1000 });
    const result = await allowance();
    assert.equal(result.allowed, false);
    assert.equal(result.reason, "cost_cap");
  });

  it("stops a suspended person", async () => {
    await plan("premium", { is_suspended: true });
    assert.equal((await allowance()).reason, "suspended");
  });

  it("does not limit an unlimited account, and still counts", async () => {
    await plan("premium", { unlimited_usage: true });
    await spend(9000, { cost: 1000 });
    const { voice_spent_usd: spent, voice_cap_usd: cap, ...premium } = await allowance();
    assert.deepEqual(premium, { tier: "premium", unlimited: true, allowed: true, reason: null, limit_seconds: null, used_seconds: 9000, pack_seconds_left: 0 });
    assert.equal(Number(spent), 1000, "it still counts");
    assert.equal(cap, null, "and has no cap");
  });

  it("cannot be asked with the public key", { skip: !process.env.SUPABASE_ANON_KEY }, async () => {
    const visitor = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false } });
    const result = await visitor.rpc("voice_allowance", { p_user_id: userId });
    assert.ok(result.error, "refused");
  });
});
