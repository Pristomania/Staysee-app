import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createConversation, createUser, deleteUser, must } from "./helpers.ts";

// What a payment does to a person's conversations (owner's requirement of 29.11.2026): after the first payment the same
// conversation stands first and goes on; from «Базовый» to «Премиум» the three stay and three more places open.

const PASSWORD = "Db-test-password-upgrade!";
const DAY = 24 * 3600e3;

describe("conversations through payments on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  let person = "";
  let client: SupabaseClient;
  let older = "";
  let current = "";

  const list = async () => await must(client.rpc("list_my_conversations"), "list") as Array<{ id: string; can_read: boolean }>;
  const mayWrite = async (conversationId: string) =>
    (await must(admin.rpc("reserve_ai_request_for_conversation", { p_user_id: person, p_conversation_id: conversationId }), "reserve")) as { allowed: boolean; reason?: string };
  const create = () => client.from("conversations").insert({ user_id: person, title: "Новая беседа", is_active: true }).select("id").single();
  const pay = async (product: "basic" | "premium") => {
    const order = await must(admin.rpc("create_billing_live_order", { p_user_id: person, p_product_id: product, p_idempotency_key: randomUUID(), p_merchant_login: "dbtest" }), `order ${product}`) as { id: string; amount_kopecks: number };
    const paid = await must(admin.rpc("confirm_billing_live_order", { p_order_id: order.id, p_amount_kopecks: order.amount_kopecks }), `payment ${product}`) as { status: string };
    assert.equal(paid.status, "applied", product);
  };

  before(async () => {
    admin = adminClient();
    await must(admin.from("billing_live_settings").update({ create_enabled: true }).eq("singleton", true).select("singleton"), "open sales in the test database");
    person = await createUser(admin, "upgrade");
    // A conversation left from before, and the one the person has been writing in.
    older = await createConversation(admin, person);
    current = await createConversation(admin, person);
    await must(admin.from("conversations").update({ last_message_at: new Date(Date.now() - 3 * DAY).toISOString() }).eq("id", older).select("id"), "older");
    await must(admin.from("conversations").update({ last_message_at: new Date().toISOString() }).eq("id", current).select("id"), "current");
    await must(admin.from("user_usage_tiers").update({
      tier: "free", unlimited_usage: false, access_source: "manual", max_conversations_override: null, free_conversation_id: current,
      first_real_purchase_at: null, period_requests_used: 30, period_started_at: new Date().toISOString(), last_request_at: new Date().toISOString(),
    }).eq("user_id", person).select("user_id"), "free plan, messages spent");
    const { data, error } = await admin.auth.admin.updateUserById(person, { password: PASSWORD });
    if (error || !data.user.email) throw new Error(`password: ${error?.message ?? "no email"}`);
    client = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
    const login = await client.auth.signInWithPassword({ email: data.user.email, password: PASSWORD });
    if (login.error) throw new Error(`sign in: ${login.error.message}`);
  });

  after(async () => {
    await admin.from("conversations").delete().eq("user_id", person);
    await admin.from("billing_live_orders").delete().eq("user_id", person);
    await deleteUser(admin, person);
    await must(admin.from("billing_live_settings").update({ create_enabled: false }).eq("singleton", true).select("singleton"), "close sales again");
  });

  it("before paying: one conversation is open and nothing more can be sent in it", async () => {
    assert.deepEqual((await list()).map((row) => [row.id, row.can_read]), [[current, true], [older, false]]);
    assert.equal((await mayWrite(current)).allowed, false);
  });

  it("after paying for «Базовый»: the same conversation stands first and goes on, up to three conversations", async () => {
    await pay("basic");
    assert.deepEqual((await list()).map((row) => [row.id, row.can_read]), [[current, true], [older, true]]);
    assert.equal((await mayWrite(current)).allowed, true);
    assert.ifError((await create()).error);
    assert.match((await create()).error?.message ?? "", /conversation_limit_reached/);
  });

  it("from «Базовый» to «Премиум»: the three stay as they were and three more places open", async () => {
    const before = (await list()).map((row) => row.id);
    assert.equal(before.length, 3);
    await pay("premium");
    assert.deepEqual((await list()).map((row) => [row.id, row.can_read]), before.map((id) => [id, true]), "the same three, in the same order");
    for (let extra = 1; extra <= 3; extra += 1) assert.ifError((await create()).error, `place ${3 + extra}`);
    assert.match((await create()).error?.message ?? "", /conversation_limit_reached/);
    assert.equal((await list()).length, 6);
    assert.equal((await mayWrite(current)).allowed, true);
  });
});
