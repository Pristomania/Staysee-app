import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createConversation, createUser, deleteUser, must } from "./helpers.ts";

// Migration 123: notes are tied to nothing. A conversation's lock or deletion does not touch them.

const PASSWORD = "Db-test-password-123!";

describe("notes on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  let owner = "";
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

  before(async () => {
    admin = adminClient();
    owner = await createUser(admin, "notes");
    first = await createConversation(admin, owner);
    second = await createConversation(admin, owner);
    // The dynamics is a paid thing: only such a person writes it.
    await must(admin.from("user_usage_tiers").update({ tier: "premium", unlimited_usage: false, access_source: "manual" }).eq("user_id", owner).select("user_id"), "paid plan");
  });

  after(async () => {
    await admin.from("conversations").delete().eq("user_id", owner);
    await deleteUser(admin, owner);
  });

  it("are saved without a conversation even when one is named, and a later change names none", async () => {
    const client = await signedIn(owner);
    const rows = await must(client.from("progress_entries").insert([
      { user_id: owner, conversation_id: first, entry_type: "insight", content: "мысль" },
      { user_id: owner, entry_type: "tension", content: "открытое" },
      { user_id: owner, conversation_id: first, entry_type: "weekly", content: "неделя" },
    ]).select("id, entry_type, conversation_id, origin_conversation_id"), "write") as Array<{ id: string; entry_type: string; conversation_id: string | null; origin_conversation_id: string | null }>;
    const of = (type: string) => rows.find((row) => row.entry_type === type)!;
    assert.deepEqual([of("insight").conversation_id, of("insight").origin_conversation_id], [null, null]);
    assert.deepEqual([of("weekly").conversation_id, of("weekly").origin_conversation_id], [first, first], "the dynamics stays with its conversation");

    const changed = await must(client.from("progress_entries").update({ content: "мысль иначе", conversation_id: second }).eq("id", of("insight").id).select("conversation_id, origin_conversation_id").single(), "change");
    assert.deepEqual(changed, { conversation_id: null, origin_conversation_id: null });
  });

  it("are read on every plan, also when the conversations are closed, and outlive their deletion", async () => {
    await must(admin.from("user_usage_tiers").update({ tier: "free", unlimited_usage: false, access_source: "manual", max_conversations_override: null, free_conversation_id: second }).eq("user_id", owner).select("user_id"), "free plan");
    const client = await signedIn(owner);
    const read = async () => ((await must(client.from("progress_entries").select("content, entry_type").order("content"), "read")) as Array<{ content: string }>).map((row) => row.content);
    assert.deepEqual(await read(), ["мысль иначе", "открытое"], "the notes, and no paid dynamics");
    assert.equal((await client.rpc("delete_my_conversation", { p_conversation_id: first })).data, true);
    assert.deepEqual(await read(), ["мысль иначе", "открытое"]);
  });
});
