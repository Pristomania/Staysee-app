import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createConversation, createUser, deleteUser, must } from "./helpers.ts";

// Migration 122: «Итоги месяца». One per conversation in thirty days, only through the server, gone with the conversation.

const PASSWORD = "Db-test-password-122!";
const DAY = 24 * 60 * 60 * 1000;

describe("the month summary on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  let owner = "";
  let stranger = "";
  let first = "";
  let second = "";

  async function signedIn(userId: string): Promise<SupabaseClient> {
    const { data, error } = await admin.auth.admin.updateUserById(userId, { password: PASSWORD });
    if (error || !data.user.email) throw new Error(`password: ${error?.message ?? "no email"}`);
    const client = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
    const login = await client.auth.signInWithPassword({ email: data.user.email, password: PASSWORD });
    if (login.error) throw new Error(`sign in: ${login.error.message}`);
    return client;
  }

  const plan = (tier: "free" | "premium") => must(
    admin.from("user_usage_tiers").update({ tier, unlimited_usage: false, access_source: "manual" }).eq("user_id", owner).select("user_id"),
    `plan ${tier}`,
  );

  const rpc = async (name: string, args: Record<string, unknown>) => await must(admin.rpc(name, args), name) as unknown;
  const claim = async (conversationId: string, userId = owner) =>
    await rpc("claim_month_summary", { p_user_id: userId, p_conversation_id: conversationId }) as { state: string; runId?: string; nextAt?: string };
  const state = async (conversationId: string) =>
    await rpc("month_summary_state", { p_user_id: owner, p_conversation_id: conversationId }) as { state: string };

  before(async () => {
    admin = adminClient();
    owner = await createUser(admin, "month");
    stranger = await createUser(admin, "month-stranger");
    first = await createConversation(admin, owner);
    second = await createConversation(admin, owner);
    await plan("premium");
  });

  after(async () => {
    await admin.from("conversations").delete().eq("user_id", owner);
    await deleteUser(admin, owner);
    await deleteUser(admin, stranger);
  });

  it("is made once: a second asking waits, and the saved one closes the conversation for thirty days", async () => {
    assert.equal((await state(first)).state, "available");
    const taken = await claim(first);
    assert.equal(taken.state, "claimed");
    assert.equal((await claim(first)).state, "running");
    assert.equal(await rpc("finish_month_summary", { p_run_id: taken.runId, p_content: "## Коротко о месяце\nтекст итогов" }), true);
    assert.equal(await rpc("finish_month_summary", { p_run_id: taken.runId, p_content: "второй раз" }), false);

    const after = await claim(first);
    assert.equal(after.state, "wait");
    const days = (new Date(after.nextAt as string).getTime() - Date.now()) / DAY;
    assert.ok(days > 29.9 && days <= 30, `in thirty days: ${days}`);

    const client = await signedIn(owner);
    const read = await client.from("progress_entries").select("content, conversation_id").eq("entry_type", "monthly");
    assert.deepEqual(read.data?.map((row) => [row.conversation_id, row.content]), [[first, "## Коротко о месяце\nтекст итогов"]]);
    // Deleting the text does not buy another paid one.
    await must(client.from("progress_entries").delete().eq("entry_type", "monthly").select("id"), "delete own summary");
    assert.equal((await claim(first)).state, "wait");
  });

  it("can be asked again after a failure, three times a day", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const taken = await claim(second);
      assert.equal(taken.state, "claimed", `attempt ${attempt}`);
      await rpc("fail_month_summary", { p_run_id: taken.runId });
    }
    assert.equal((await claim(second)).state, "too_many");
  });

  it("belongs to the person: another one's conversation is not found", async () => {
    assert.equal((await claim(first, stranger)).state, "not_found");
  });

  it("cannot be started or written from the app", async () => {
    const client = await signedIn(owner);
    const visitor = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false } });
    for (const who of [client, visitor]) {
      const asked = await who.rpc("claim_month_summary", { p_user_id: owner, p_conversation_id: second });
      assert.ok(asked.error, "refused");
      const written = await who.rpc("finish_month_summary", { p_run_id: "00000000-0000-4000-8000-000000000000", p_content: "x" });
      assert.ok(written.error, "refused");
    }
    const runs = await client.from("month_summary_runs").select("run_id");
    assert.ok(runs.error, "the runs are not readable");
  });

  it("is read only with a paid plan, is in the taken file, and goes with the conversation", async () => {
    const third = await createConversation(admin, owner);
    const taken = await claim(third);
    assert.equal(await rpc("finish_month_summary", { p_run_id: taken.runId, p_content: "итоги третьей" }), true);
    await must(admin.from("progress_entries").insert({ user_id: owner, conversation_id: third, entry_type: "weekly", content: "неделя" }).select("id"), "weekly");

    const client = await signedIn(owner);
    const file = await must(client.rpc("export_my_conversation", { p_conversation_id: third }), "export") as { monthSummaries: Array<{ content: string }> };
    assert.deepEqual(file.monthSummaries.map((entry) => entry.content), ["итоги третьей"]);

    await plan("free");
    const closed = await client.from("progress_entries").select("entry_type").eq("conversation_id", third);
    assert.deepEqual(closed.data, [], "the free plan reads neither");
    await plan("premium");

    assert.equal((await client.rpc("delete_my_conversation", { p_conversation_id: third })).data, true);
    const left = await must(admin.from("progress_entries").select("entry_type").eq("origin_conversation_id", third), "left") as Array<{ entry_type: string }>;
    assert.deepEqual(left.map((row) => row.entry_type), ["weekly"], "the summary is gone; the weekly dynamics behave as before");
  });

  it("has its own place among the paid work running at once", async () => {
    const slot = await rpc("claim_paid_work_slot", { p_user_id: owner, p_kind: "month", p_max: 1, p_ttl_seconds: 420 });
    assert.equal(typeof slot, "string");
    assert.equal(await rpc("claim_paid_work_slot", { p_user_id: owner, p_kind: "month", p_max: 1, p_ttl_seconds: 420 }), null);
    await rpc("release_paid_work_slot", { p_slot_id: slot });
  });
});
