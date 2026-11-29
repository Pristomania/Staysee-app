import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createConversation, createUser, deleteUser, must } from "./helpers.ts";

// Migration 125: «Твои итоги и открытия» at the end of the free messages.

const PASSWORD = "Db-test-password-125!";

describe("the report at the end of the free messages on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  let person = "";
  let conversation = "";

  async function signedIn(userId: string): Promise<SupabaseClient> {
    const { data, error } = await admin.auth.admin.updateUserById(userId, { password: PASSWORD });
    if (error || !data.user.email) throw new Error(`password: ${error?.message ?? "no email"}`);
    const client = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
    const login = await client.auth.signInWithPassword({ email: data.user.email, password: PASSWORD });
    if (login.error) throw new Error(`sign in: ${login.error.message}`);
    return client;
  }

  const free = (changes: Record<string, unknown>) => must(
    admin.from("user_usage_tiers").update({
      tier: "free", unlimited_usage: false, access_source: "manual", is_suspended: false, first_real_purchase_at: null,
      period_requests_used: 30, period_started_at: new Date().toISOString(), last_request_at: new Date().toISOString(), ...changes,
    }).eq("user_id", person).select("user_id"),
    "free plan",
  );
  const rpc = async (name: string, args: Record<string, unknown>) => await must(admin.rpc(name, args), name) as unknown;
  const state = async () => (await rpc("trial_report_state", { p_user_id: person, p_conversation_id: conversation }) as { state: string }).state;
  const claim = async () => await rpc("claim_trial_report", { p_user_id: person, p_conversation_id: conversation }) as { state: string; runId?: string };

  before(async () => {
    admin = adminClient();
    person = await createUser(admin, "trial");
    conversation = await createConversation(admin, person);
  });

  after(async () => {
    await admin.from("conversations").delete().eq("user_id", person);
    await deleteUser(admin, person);
  });

  it("is due only when the free messages are spent and nothing was bought", async () => {
    await free({ period_requests_used: 29 });
    assert.equal(await state(), "not_due", "a message is left");
    await free({ first_real_purchase_at: new Date().toISOString() });
    assert.equal(await state(), "not_due", "a buyer");
    await free({ unlimited_usage: true });
    assert.equal(await state(), "not_due", "no limits");
    await free({ tier: "basic" });
    assert.equal(await state(), "not_due", "a paid plan");
    const longAgo = new Date(Date.now() - 100 * 24 * 3600e3).toISOString();
    await free({ last_request_at: longAgo, period_started_at: longAgo });
    assert.equal(await state(), "not_due", "the free messages have come back");
    await free({});
    assert.equal(await state(), "available");
  });

  it("is made once, read on the free plan, taken with the file and gone with the conversation", async () => {
    await free({});
    const taken = await claim();
    assert.equal(taken.state, "claimed");
    assert.equal((await claim()).state, "running");
    assert.equal(await rpc("finish_trial_report", { p_run_id: taken.runId, p_content: "## Что повторялось\nтекст" }), true);
    assert.equal((await claim()).state, "done");

    const client = await signedIn(person);
    const read = await must(client.from("progress_entries").select("content").eq("entry_type", "trial"), "read") as Array<{ content: string }>;
    assert.deepEqual(read.map((row) => row.content), ["## Что повторялось\nтекст"]);
    const file = await must(client.rpc("export_my_conversation", { p_conversation_id: conversation }), "export") as { trialReports: Array<{ content: string }> };
    assert.equal(file.trialReports.length, 1);
    for (const name of ["claim_trial_report", "trial_report_state"]) {
      assert.ok((await client.rpc(name, { p_user_id: person, p_conversation_id: conversation })).error, `${name} is the server's`);
    }

    assert.equal((await client.rpc("delete_my_conversation", { p_conversation_id: conversation })).data, true);
    const left = await must(admin.from("progress_entries").select("id").eq("entry_type", "trial").eq("user_id", person), "left") as unknown[];
    assert.equal(left.length, 0);
  });

  it("can be asked again after a failure, three times a day", async () => {
    // The conversation above is gone together with its run, so the person starts anew.
    conversation = await createConversation(admin, person);
    await free({});
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const taken = await claim();
      assert.equal(taken.state, "claimed", `attempt ${attempt}`);
      await rpc("fail_trial_report", { p_run_id: taken.runId });
    }
    assert.equal(await state(), "too_many");
  });
});
