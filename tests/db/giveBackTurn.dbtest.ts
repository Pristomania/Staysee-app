import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createUser, deleteUser, must } from "./helpers.ts";

// Migration 126: a turn that got no reply because of a failure is given back, on every plan.

describe("giving a failed turn back on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  let person = "";

  const usage = async () => await must(admin.from("user_usage_tiers").select("period_requests_used, daily_requests_used").eq("user_id", person).single(), "usage") as { period_requests_used: number; daily_requests_used: number };
  const set = (changes: Record<string, unknown>) => must(admin.from("user_usage_tiers").update({
    unlimited_usage: false, access_source: "manual", is_suspended: false, first_real_purchase_at: null,
    period_started_at: new Date().toISOString(), last_request_at: new Date().toISOString(), day_reset_at: new Date().toISOString(), daily_requests_used: 0, ...changes,
  }).eq("user_id", person).select("user_id"), "plan");
  const take = async () => await must(admin.rpc("reserve_ai_request", { p_user_id: person }), "take") as { allowed: boolean; from_pack?: boolean };
  const giveBack = async (fromPack: boolean | null, pictures = 0, file: string | null = null) => {
    await must(admin.rpc("give_back_ai_turn", { p_user_id: person, p_from_pack: fromPack, p_pictures: pictures, p_file_request: file }), "give back");
  };

  before(async () => {
    admin = adminClient();
    person = await createUser(admin, "refund");
  });

  after(async () => {
    await admin.from("message_packs").delete().eq("user_id", person);
    await deleteUser(admin, person);
  });

  for (const tier of ["free", "basic", "premium"] as const) {
    it(`returns the message of the plan: ${tier}`, async () => {
      await set({ tier, period_requests_used: 29 });
      assert.equal((await take()).allowed, true);
      assert.deepEqual(await usage(), { period_requests_used: 30, daily_requests_used: 1 });
      await giveBack(false);
      assert.deepEqual(await usage(), { period_requests_used: 29, daily_requests_used: 0 });
      assert.equal((await take()).allowed, true, "the same message can be sent again");
    });
  }

  it("returns a bought message to the pack it was taken from, and never goes below nothing", async () => {
    await set({ tier: "free", period_requests_used: 30 });
    await must(admin.rpc("grant_message_pack", { p_user_id: person, p_messages: 5, p_payment_ref: `db-refund-${randomUUID()}` }), "pack");
    const left = async () => ((await must(admin.from("message_packs").select("messages_left").eq("user_id", person).single(), "pack left")) as { messages_left: number }).messages_left;
    const taken = await take();
    assert.deepEqual([taken.allowed, taken.from_pack], [true, true]);
    assert.equal(await left(), 4);
    await giveBack(true);
    assert.equal(await left(), 5);
    assert.equal((await usage()).period_requests_used, 30, "the plan's count is not touched");
    await giveBack(true);
    assert.equal(await left(), 5, "a whole pack gains nothing");
    await set({ period_requests_used: 0 });
    await giveBack(false);
    assert.deepEqual(await usage(), { period_requests_used: 0, daily_requests_used: 0 });
  });

  it("returns the file and the pictures of the month", async () => {
    await set({ tier: "basic", period_requests_used: 0 });
    const request = randomUUID();
    await must(admin.rpc("claim_file_use", { p_user_id: person, p_request_id: request, p_take: true }), "file");
    await must(admin.from("ai_usage_logs").insert([1, 2].map(() => ({ user_id: person, model: "m", call_kind: "image_description", cost: 0 }))).select("id"), "pictures");
    const allowance = async () => await must(admin.rpc("attachment_allowance", { p_user_id: person }), "allowance") as { files_used: number; pictures_used: number };
    const used = await allowance();
    assert.deepEqual([used.files_used, used.pictures_used], [1, 2]);
    await giveBack(null, 2, request);
    const after = await allowance();
    assert.deepEqual([after.files_used, after.pictures_used], [0, 0]);
    assert.equal((await usage()).period_requests_used, 0, "no message was taken, none is returned");
  });

  it("cannot be asked from the app", async () => {
    const visitor = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false } });
    assert.ok((await visitor.rpc("give_back_ai_turn", { p_user_id: person, p_from_pack: false, p_pictures: 0, p_file_request: null })).error);
  });
});
