import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createConversation, createUser, deleteUser, messageId, must, sha256hex } from "./helpers.ts";

// Who reads and changes messages, on the real database. Migration 151 asks the access rule once for a query instead of
// once for every message; what a person may see and do must stay exactly as before.

const PASSWORD = "Db-test-password-access!";

describe("access to messages on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  let person = "";
  let stranger = "";
  let client: SupabaseClient;
  let other: SupabaseClient;
  let open = "";
  let locked = "";
  const prefix = (label: string) => sha256hex(`${label}-${Date.now()}`).slice(0, 8);
  const openIds: string[] = [];
  const lockedIds: string[] = [];

  async function signedIn(userId: string): Promise<SupabaseClient> {
    const { data, error } = await admin.auth.admin.updateUserById(userId, { password: PASSWORD });
    if (error || !data.user.email) throw new Error(`password: ${error?.message ?? "no email"}`);
    const made = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
    const login = await made.auth.signInWithPassword({ email: data.user.email, password: PASSWORD });
    if (login.error) throw new Error(`sign in: ${login.error.message}`);
    return made;
  }

  const seen = async (as: SupabaseClient) =>
    (await must(as.from("messages").select("id").in("conversation_id", [open, locked]).order("created_at"), "read") as Array<{ id: string }>).map((row) => row.id);
  const found = async (as: SupabaseClient) =>
    (await must(as.from("message_embeddings").select("message_id").in("conversation_id", [open, locked]), "read the search table") as Array<{ message_id: string }>).map((row) => row.message_id).sort();
  const plan = async (fields: Record<string, unknown>) =>
    await must(admin.from("user_usage_tiers").update(fields).eq("user_id", person).select("user_id"), "plan");

  before(async () => {
    admin = adminClient();
    person = await createUser(admin, "access");
    stranger = await createUser(admin, "stranger");
    open = await createConversation(admin, person);
    locked = await createConversation(admin, person);
    for (const [conversationId, ids, label] of [[open, openIds, "open"], [locked, lockedIds, "locked"]] as const) {
      const head = prefix(label);
      ids.push(messageId(head, 1), messageId(head, 2));
      await must(admin.from("messages").insert(ids.map((id, n) => ({
        id, conversation_id: conversationId, sender: "user", content: `${label} ${n}`, created_at: new Date(Date.now() - (label === "open" ? 1000 : 2000) + n).toISOString(),
      }))).select("id"), `messages of the ${label} conversation`);
      await must(admin.from("message_embeddings").insert({ message_id: ids[0], conversation_id: conversationId, user_id: person, sender: "user" }).select("message_id"), `search line of the ${label} one`);
    }
    // The free plan opens one conversation.
    await plan({ tier: "free", unlimited_usage: false, access_source: "manual", max_conversations_override: null, free_conversation_id: open, first_real_purchase_at: null });
    client = await signedIn(person);
    other = await signedIn(stranger);
  });

  after(async () => {
    await admin.from("conversations").delete().eq("user_id", person);
    await deleteUser(admin, person);
    await deleteUser(admin, stranger);
  });

  it("the owner reads the open conversation only, in messages and in the search table", async () => {
    assert.deepEqual(await seen(client), openIds);
    assert.deepEqual(await found(client), [openIds[0]]);
  });

  it("nobody else reads anything of it", async () => {
    assert.deepEqual(await seen(other), []);
    assert.deepEqual(await found(other), []);
  });

  it("a message is written into the open conversation and read back, never into the locked one", async () => {
    const head = prefix("written");
    const accepted = await client.from("messages").insert({ id: messageId(head, 1), conversation_id: open, sender: "user", content: "new" }).select("id");
    assert.equal(accepted.error, null);
    assert.deepEqual(accepted.data, [{ id: messageId(head, 1) }]);
    openIds.push(messageId(head, 1));
    const refused = await client.from("messages").insert({ id: messageId(head, 2), conversation_id: locked, sender: "user", content: "no" }).select("id");
    assert.ok(refused.error, "the locked conversation takes nothing");
    const foreign = await other.from("messages").insert({ id: messageId(head, 3), conversation_id: open, sender: "user", content: "no" }).select("id");
    assert.ok(foreign.error, "another person writes nothing");
  });

  it("changing and removing reach the open conversation only", async () => {
    const changed = await must(client.from("messages").update({ content: "changed" }).in("conversation_id", [open, locked]).select("conversation_id"), "change") as Array<{ conversation_id: string }>;
    assert.ok(changed.length > 0 && changed.every((row) => row.conversation_id === open));
    assert.deepEqual(await must(other.from("messages").delete().eq("conversation_id", open).select("id"), "stranger removes"), []);
    assert.deepEqual(await must(client.from("messages").delete().eq("conversation_id", locked).select("id"), "remove locked"), []);
    const kept = await must(admin.from("messages").select("content").eq("conversation_id", locked), "locked stays") as Array<{ content: string }>;
    assert.deepEqual(kept.map((row) => row.content).sort(), ["locked 0", "locked 1"]);
  });

  it("a suspended person reads nothing; the paid features open both conversations", async () => {
    await plan({ is_suspended: true });
    assert.deepEqual(await seen(client), []);
    assert.deepEqual(await found(client), []);
    await plan({ is_suspended: false, unlimited_usage: true });
    assert.deepEqual((await seen(client)).sort(), [...openIds, ...lockedIds].sort());
    assert.deepEqual(await found(client), [openIds[0], lockedIds[0]].sort());
  });
});
