import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createConversation, createUser, deleteUser, must } from "./helpers.ts";

// Migration 119: what a program with a sign-in cannot do. It cannot give itself messages, start paid work in a pile,
// make itself a plan through its profile, or fill the database with one huge row.

const PASSWORD = "Db-test-password-119!";

describe("the brakes against programs on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  let userId = "";
  let conversationId = "";

  const visitor = () => createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const refused = (error: { code?: string; message: string } | null, what: string) => {
    assert.ok(error, `${what} was allowed`);
    assert.match(`${error.code} ${error.message}`, /42501|permission denied|row-level security|PGRST202|Could not find the function/i, `${what} failed for another reason`);
  };

  before(async () => {
    admin = adminClient();
    userId = await createUser(admin, "brakes");
    await must(admin.from("profiles").upsert({ id: userId }, { onConflict: "id" }).select("id"), "profile");
    conversationId = await createConversation(admin, userId);
    const { data, error } = await admin.auth.admin.updateUserById(userId, { password: PASSWORD });
    if (error || !data.user.email) throw new Error(`password: ${error?.message ?? "no email"}`);
    person = visitor();
    const login = await person.auth.signInWithPassword({ email: data.user.email, password: PASSWORD });
    if (login.error) throw new Error(`sign in: ${login.error.message}`);
  });

  after(async () => {
    await admin.from("conversations").delete().eq("user_id", userId);
    await deleteUser(admin, userId);
  });

  it("a person cannot give themselves messages, a plan or other costs", async () => {
    refused((await person.from("user_usage_tiers").update({ tier: "premium", unlimited_usage: true, period_requests_used: 0 }).eq("user_id", userId)).error, "changing the plan");
    refused((await person.from("user_usage_tiers").insert({ user_id: userId })).error, "adding a usage row");
    refused((await person.from("user_usage_tiers").delete().eq("user_id", userId)).error, "deleting the usage row");
    refused((await person.from("ai_usage_logs").delete().eq("user_id", userId)).error, "deleting the costs");
    refused((await person.rpc("grant_message_pack", { p_user_id: userId, p_payment_ref: "x" })).error, "a message pack");
    refused((await person.rpc("set_user_plan", { p_user_id: userId, p_tier: "premium" })).error, "setting a plan");
  });

  it("a person reads their profile and cannot change what the database decides", async () => {
    const own = await must(person.from("profiles").select("id").eq("id", userId), "own profile") as Array<{ id: string }>;
    assert.equal(own.length, 1);
    // created_at is in every build of the database; the live one has more such columns (plan, deletion dates).
    refused((await person.from("profiles").update({ created_at: new Date().toISOString() }).eq("id", userId)).error, "changing the profile");
    refused((await person.from("profiles").insert({ id: userId, created_at: new Date().toISOString() })).error, "a profile with other fields");
  });

  it("a visitor without a sign-in writes nothing", async () => {
    refused((await visitor().from("conversations").insert({ user_id: userId })).error, "a visitor's conversation");
    refused((await visitor().from("messages").delete().eq("conversation_id", conversationId)).error, "a visitor's delete");
  });

  it("the places for paid work are the server's, and there are only as many as asked", async () => {
    refused((await person.rpc("claim_paid_work_slot", { p_user_id: userId, p_kind: "chat", p_max: 100, p_ttl_seconds: 10 })).error, "taking a place");
    const claim = () => must(admin.rpc("claim_paid_work_slot", { p_user_id: userId, p_kind: "chat", p_max: 2, p_ttl_seconds: 60 }), "claim") as Promise<string | null>;
    const taken = (await Promise.all([claim(), claim(), claim(), claim(), claim()])).filter(Boolean);
    assert.equal(taken.length, 2, "five requests at once got two places");
    assert.ok(await must(admin.rpc("claim_paid_work_slot", { p_user_id: userId, p_kind: "voice", p_max: 1, p_ttl_seconds: 60 }), "voice"), "another kind has its own places");
    await must(admin.rpc("release_paid_work_slot", { p_slot_id: taken[0] }), "release");
    assert.ok(await claim(), "a place given back can be taken again");
    assert.equal(await claim(), null);
  });

  it("a place that was never given back runs out", async () => {
    const claim = (ttl: number) => must(admin.rpc("claim_paid_work_slot", { p_user_id: userId, p_kind: "reflection", p_max: 1, p_ttl_seconds: ttl }), "claim") as Promise<string | null>;
    assert.ok(await claim(1));
    assert.equal(await claim(60), null);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert.ok(await claim(60));
  });

  it("one report in the window from a person, and a limit for everybody together", async () => {
    refused((await person.rpc("claim_person_alert", { p_user_id: userId, p_kind: "db_test", p_window_seconds: 0, p_all_per_hour: 100 })).error, "claiming a report");
    const kind = `db_test_${Date.now()}`;
    const claim = (id: string, all = 100) => must(admin.rpc("claim_person_alert", { p_user_id: id, p_kind: kind, p_window_seconds: 3600, p_all_per_hour: all }), "claim") as Promise<string>;
    assert.equal(await claim(userId), "send");
    assert.equal(await claim(userId), "already");
    const other = await createUser(admin, "brakes-other");
    assert.equal(await claim(other, 1), "too_many");
    await must(admin.rpc("forget_person_alert", { p_user_id: userId, p_kind: kind }), "forget");
    assert.equal(await claim(userId), "send");
    await deleteUser(admin, other);
  });

  it("money stops paid work: a safety ceiling without limits, the plan's ceiling with them", async () => {
    refused((await person.rpc("paid_work_stopped", { p_user_id: userId })).error, "asking about the money");
    const stopped = () => must(admin.rpc("paid_work_stopped", { p_user_id: userId }), "stopped") as Promise<boolean>;
    const account = (values: Record<string, unknown>) => must(admin.from("user_usage_tiers").update(values).eq("user_id", userId).select("user_id"), "account");
    const spend = (cost: number, daysAgo = 0) => must(admin.from("ai_usage_logs").insert({ user_id: userId, model: "x", cost, created_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString() }).select("id"), "spend");
    const forget = () => must(admin.from("ai_usage_logs").delete().eq("user_id", userId).select("id"), "forget the costs");

    await account({ unlimited_usage: true, cost_reset_at: null });
    assert.equal(await stopped(), false);
    await spend(7);
    assert.equal(await stopped(), false, "under the day's ceiling");
    await spend(1);
    assert.equal(await stopped(), true, "the day's ceiling");
    await account({ cost_reset_at: new Date().toISOString() });
    assert.equal(await stopped(), false, "given back by the owner");
    await forget();
    await account({ cost_reset_at: null });
    for (const day of [3, 8, 13, 18, 23, 27]) await spend(7, day);
    await spend(7, 40);
    assert.equal(await stopped(), false, "an old cost does not count");
    await spend(25, 5);
    assert.equal(await stopped(), true, "the ceiling of thirty days");
    await forget();

    await account({ unlimited_usage: false, tier: "basic", access_source: "manual", period_started_at: new Date(Date.now() - 86_400_000).toISOString() });
    await spend(13);
    assert.equal(await stopped(), false);
    await spend(1);
    assert.equal(await stopped(), true, "the ceiling of the basic plan");
    await forget();
    await account({ unlimited_usage: false, tier: "free" });

    for (const kind of ["dictation", "speech"]) {
      assert.ok(await must(admin.rpc("claim_paid_work_slot", { p_user_id: userId, p_kind: kind, p_max: 1, p_ttl_seconds: 5 }), kind));
    }
  });

  it("the owner sees what a person used and adds messages once for one press", async () => {
    refused((await person.rpc("admin_person_usage", { p_user_id: userId })).error, "the usage of a person");
    refused((await person.rpc("admin_grant_messages", { p_admin_id: userId, p_user_id: userId, p_messages: 100, p_request_id: crypto.randomUUID() })).error, "giving oneself messages");

    const owner = await createUser(admin, "brakes-owner");
    const request = crypto.randomUUID();
    const grant = () => admin.rpc("admin_grant_messages", { p_admin_id: owner, p_user_id: userId, p_messages: 40, p_request_id: request });
    assert.match((await grant()).error?.message ?? "", /not_admin/);
    await must(admin.from("admin_users").insert({ user_id: owner }).select("user_id"), "make the owner");
    assert.equal(((await must(grant(), "grant")) as { granted: boolean }).granted, true);
    assert.equal(((await must(grant(), "second press")) as { granted: boolean }).granted, false);

    const usage = (await must(admin.rpc("admin_person_usage", { p_user_id: userId }), "usage")) as Record<string, unknown>;
    assert.equal(usage.pack_messages_left, 40);
    assert.equal(usage.unlimited, false);
    for (const field of ["messages_used", "spent_usd", "month_spent_usd", "voice", "attachments", "stopped_by_money"]) assert.ok(field in usage, field);
    const log = await must(admin.from("admin_audit_log").select("details").eq("target_user_id", userId).eq("action", "grant_messages"), "log") as Array<{ details: { messages: number } }>;
    assert.deepEqual(log.map((row) => row.details.messages), [40]);

    assert.ok(await must(admin.rpc("claim_paid_work_slot", { p_user_id: userId, p_kind: "attachment", p_max: 1, p_ttl_seconds: 5 }), "attachment place"));
    await admin.from("message_packs").delete().eq("user_id", userId);
    await admin.from("admin_users").delete().eq("user_id", owner);
    await deleteUser(admin, owner);
  });

  it("one row cannot be huge", async () => {
    const big = await person.from("messages").insert({ conversation_id: conversationId, sender: "user", content: "я".repeat(60_001) });
    assert.match(big.error?.message ?? "", /messages_content_size/);
    const usual = await person.from("messages").insert({ conversation_id: conversationId, sender: "user", content: "я".repeat(10_000) }).select("id");
    assert.equal(usual.error, null);
  });

  it("a person cannot add rows without end", async () => {
    await must(admin.from("person_write_days").select("user_id").limit(1), "the counter is readable by the service");
    const rows = Array.from({ length: 3100 }, () => ({ conversation_id: conversationId, sender: "user", content: "x" }));
    const flood = await person.from("messages").insert(rows);
    assert.match(flood.error?.message ?? "", /daily_write_limit/);
    // The server itself is not counted.
    await must(admin.from("messages").insert({ conversation_id: conversationId, sender: "ai", content: "x" }).select("id"), "the server writes");
  });
});
