import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { PACK, PLANS, VOICE_PACK } from "../../supabase/functions/_shared/plans.ts";
import { adminClient, createUser, deleteUser, must } from "./helpers.ts";

// Migration 117: the tariffs of 28-29.11.2026 on the real database: the numbers of the plans, bought voice, pictures
// and files of a period, the ceiling and the owner giving the resource back, and the orders of the new products.

const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = "Db-test-password-117!";

interface Voice { allowed: boolean; reason: string | null; limit_seconds: number | null; used_seconds: number; pack_seconds_left: number }
interface Attachments { allowed?: boolean; pictures_limit: number; pictures_used: number; files_limit: number; files_used: number }

describe("the tariffs on the real database", () => {
  let admin: SupabaseClient;
  let userId = "";
  let ownerId = "";

  before(async () => {
    admin = adminClient();
    userId = await createUser(admin, "tariffs");
    ownerId = await createUser(admin, "tariffs-owner");
    await must(admin.from("admin_users").insert({ user_id: ownerId }).select("user_id"), "make the owner an admin");
  });

  after(async () => {
    await admin.from("ai_usage_logs").delete().in("user_id", [userId, ownerId]);
    await admin.from("billing_live_orders").delete().eq("user_id", userId);
    await deleteUser(admin, userId);
    await deleteUser(admin, ownerId);
  });

  async function plan(tier: "free" | "basic" | "premium", extra: Record<string, unknown> = {}) {
    await admin.from("ai_usage_logs").delete().eq("user_id", userId);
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
  const say = (seconds: number) => rpc<{ pack_seconds: number }>("record_voice_usage", {
    p_user_id: userId, p_conversation_id: randomUUID(), p_call_kind: "voice_dictation", p_model: "GigaChat/GigaASR", p_cost: 0, p_seconds: seconds, p_latency_ms: 1,
  });
  const spend = async (cost: number) => await must(admin.from("ai_usage_logs").insert({ user_id: userId, model: "x", cost }).select("id"), "spend");
  const reserve = () => rpc<{ allowed: boolean; reason?: string }>("reserve_ai_request", { p_user_id: userId });

  it("holds the numbers the app shows", async () => {
    const rows = await must(admin.from("usage_tier_limits").select("*"), "limits") as Array<Record<string, number | string>>;
    for (const id of ["free", "basic", "premium"] as const) {
      const row = rows.find((r) => r.tier === id)!;
      assert.equal(row.period_request_limit, PLANS[id].messages, id);
      assert.equal(row.max_conversations, PLANS[id].maxConversations, id);
      assert.equal(row.pictures_limit, PLANS[id].picturesPerPeriod, id);
      assert.equal(row.files_limit, PLANS[id].filesPerPeriod, id);
      assert.equal(row.voice_seconds_limit, PLANS[id].voiceMinutes * 60, id);
      // The hidden ceiling lives in the database only: the app is not to carry it.
      assert.equal(Math.round(Number(row.cost_cap_usd) * 90), { free: 100, basic: 1200, premium: 2700 }[id], id);
    }
  });

  it("spends the plan's minutes first, then the bought ones, and stops when both are out", async () => {
    await plan("basic");
    await rpc("grant_voice_pack", { p_user_id: userId, p_payment_ref: `db-${randomUUID()}`, p_seconds: VOICE_PACK.seconds });
    const planSeconds = PLANS.basic.voiceMinutes * 60;
    assert.equal((await say(planSeconds - 100)).pack_seconds, 0);
    assert.equal((await say(200)).pack_seconds, 100);
    let left = await voice();
    assert.equal(left.used_seconds, planSeconds);
    assert.equal(left.pack_seconds_left, 3500);
    assert.equal(left.allowed, true, "the plan is out, the pack goes on");
    await say(3500);
    left = await voice();
    assert.equal(left.pack_seconds_left, 0);
    assert.equal(left.reason, "minutes_used");
  });

  it("keeps bought minutes whole on a plan without voice and on an unlimited account", async () => {
    await admin.from("voice_packs").delete().eq("user_id", userId);
    await plan("free");
    await rpc("grant_voice_pack", { p_user_id: userId, p_payment_ref: `db-${randomUUID()}` });
    assert.equal((await say(60)).pack_seconds, 0);
    assert.equal((await voice()).reason, "no_voice_in_plan");
    await plan("premium", { unlimited_usage: true });
    assert.equal((await say(90000)).pack_seconds, 0);
  });

  it("counts files and pictures of the period, and a retried message takes one file", async () => {
    await plan("basic");
    await admin.from("file_uses").delete().eq("user_id", userId);
    const first = randomUUID();
    for (let n = 0; n < PLANS.basic.filesPerPeriod; n += 1) {
      assert.equal((await rpc<Attachments>("claim_file_use", { p_user_id: userId, p_request_id: n === 0 ? first : randomUUID() })).allowed, true);
    }
    assert.equal((await rpc<Attachments>("claim_file_use", { p_user_id: userId, p_request_id: randomUUID() })).allowed, false);
    assert.equal((await rpc<Attachments>("claim_file_use", { p_user_id: userId, p_request_id: first })).allowed, true, "a retry");
    await must(admin.from("ai_usage_logs").insert([{ user_id: userId, model: "x", cost: 0, call_kind: "image_description" }]).select("id"), "picture");
    const now = await rpc<Attachments>("attachment_allowance", { p_user_id: userId });
    assert.deepEqual([now.files_used, now.files_limit, now.pictures_used, now.pictures_limit], [10, 10, 1, 30]);
  });

  it("shows the person their own count and nobody else's functions", { skip: !process.env.SUPABASE_ANON_KEY }, async () => {
    await plan("basic");
    const { data } = await admin.auth.admin.updateUserById(userId, { password: PASSWORD });
    const client = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
    assert.equal((await client.auth.signInWithPassword({ email: data.user!.email!, password: PASSWORD })).error, null);
    const mine = await client.rpc("get_my_attachment_usage");
    assert.equal((mine.data as Attachments).files_limit, 10);
    for (const [name, args] of [
      ["claim_file_use", { p_user_id: userId, p_request_id: randomUUID() }],
      ["record_voice_usage", { p_user_id: userId, p_conversation_id: null, p_call_kind: "voice_dictation", p_model: "x", p_cost: 0, p_seconds: 1, p_latency_ms: 1 }],
      ["grant_voice_pack", { p_user_id: userId, p_payment_ref: "x" }],
      ["admin_restore_resource", { p_admin_id: ownerId, p_user_id: userId }],
      ["attachment_allowance", { p_user_id: ownerId }],
    ] as const) {
      assert.ok((await client.rpc(name, args)).error, `${name} is closed to people`);
    }
  });

  it("stops at the ceiling before the messages run out, and goes on after the owner gives the resource back", async () => {
    await admin.from("voice_packs").delete().eq("user_id", userId);
    await plan("basic");
    await spend(1200 / 90 + 0.01);
    assert.equal((await reserve()).reason, "cost_cap");
    assert.ok((await admin.rpc("admin_restore_resource", { p_admin_id: userId, p_user_id: userId })).error, "only an admin");
    await rpc("admin_restore_resource", { p_admin_id: ownerId, p_user_id: userId });
    assert.equal((await reserve()).allowed, true);
    const log = await must(admin.from("admin_audit_log").select("action").eq("target_user_id", userId), "audit") as Array<{ action: string }>;
    assert.ok(log.some((row) => row.action === "restore_resource"));
  });

  it("lets bought voice and bought messages raise the ceiling", async () => {
    await admin.from("voice_packs").delete().eq("user_id", userId);
    await admin.from("message_packs").delete().eq("user_id", userId);
    await plan("basic");
    await rpc("grant_voice_pack", { p_user_id: userId, p_payment_ref: `db-${randomUUID()}` });
    await spend(1200 / 90 + 0.3);
    assert.equal((await reserve()).allowed, true, "inside the ceiling raised by the voice pack");
    await spend(1);
    assert.equal((await reserve()).reason, "cost_cap");
    await rpc("grant_message_pack", { p_user_id: userId, p_messages: PACK.messages, p_payment_ref: `db-${randomUUID()}` });
    assert.equal((await reserve()).allowed, true);
  });

  it("sells voice to a paid plan only, at the new prices", async () => {
    await admin.from("billing_live_orders").delete().eq("user_id", userId);
    await must(admin.from("billing_live_settings").update({ create_enabled: true }).eq("singleton", true).select("singleton"), "open sales in the test database");
    const order = (product: string) => admin.rpc("create_billing_live_order", { p_user_id: userId, p_product_id: product, p_idempotency_key: randomUUID(), p_merchant_login: "dbtest" });
    await plan("free");
    assert.match((await order("voice60")).error?.message ?? "", /voice_pack_needs_plan/);
    const pack = await order("pack100");
    assert.equal(pack.data.amount_kopecks, PACK.priceRub * 100);
    const basic = await order("basic");
    assert.equal(basic.data.amount_kopecks, PLANS.basic.priceRub * 100);
    await admin.from("billing_live_orders").delete().eq("user_id", userId);
    await plan("basic");
    await admin.from("voice_packs").delete().eq("user_id", userId);
    const minutes = await order("voice60");
    assert.equal(minutes.data.amount_kopecks, VOICE_PACK.priceRub * 100);
    const paid = await rpc<{ status: string }>("confirm_billing_live_order", { p_order_id: minutes.data.id, p_amount_kopecks: minutes.data.amount_kopecks });
    assert.equal(paid.status, "applied");
    assert.equal((await voice()).pack_seconds_left, VOICE_PACK.seconds);
    await must(admin.from("billing_live_settings").update({ create_enabled: false }).eq("singleton", true).select("singleton"), "close sales again");
  });
});
