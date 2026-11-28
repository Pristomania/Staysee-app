import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createConversation, createUser, deleteUser, messageId, must } from "./helpers.ts";

// Migration 116: a person takes their own conversation away as a file, with its memory facts, also when the plan keeps
// that conversation closed for reading.

interface Exported {
  title: string;
  messages: Array<{ sender: string; content: string; createdAt: string }>;
  facts: Array<{ claim: string; kind: string }>;
  sharedFacts: Array<{ claim: string; memoryKey: string }>;
}

const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = "Db-test-password-116!";
const key = (digit: string) => digit.repeat(64);

describe("taking a conversation away on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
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

  async function say(conversationId: string, n: number, sender: "user" | "ai", content: string): Promise<string> {
    const id = messageId("116116aa", n);
    await must(admin.from("messages").insert({ id, conversation_id: conversationId, sender, content, created_at: new Date(Date.now() - DAY + n * 1000).toISOString() }).select("id"), "message");
    return id;
  }

  const item = (memoryKey: string, claim: string) => ({
    user_id: owner, memory_key: memoryKey, kind: "event", claim, status: "active", sensitivity: "normal",
    first_seen_at: new Date(Date.now() - DAY).toISOString(), updated_at: new Date(Date.now() - DAY).toISOString(), revision: 1,
  });

  before(async () => {
    admin = adminClient();
    owner = await createUser(admin, "export");
    stranger = await createUser(admin, "export-stranger");
    first = await createConversation(admin, owner);
    second = await createConversation(admin, owner);
    await must(admin.from("conversations").update({ title: "Первая" }).eq("id", first).select("id"), "title");
    // Written out of order on purpose: the file keeps the order of time.
    await say(first, 2, "ai", "второе");
    const said = await say(first, 1, "user", "первое");
    const other = await say(second, 3, "user", "из другой беседы");

    await must(admin.from("memory_v3_dialogue_heads").insert([{ user_id: owner, conversation_id: first }, { user_id: owner, conversation_id: second }]).select("user_id"), "dialogue heads");
    await must(admin.from("memory_v3_dialogue_items").insert([
      { ...item(key("a"), "факт первой беседы"), conversation_id: first },
      { ...item(key("b"), "факт второй беседы"), conversation_id: second },
    ]).select("user_id"), "dialogue items");
    await must(admin.from("memory_v3_lifecycle_shadow_heads").upsert({ user_id: owner }, { onConflict: "user_id" }).select("user_id"), "shared head");
    await must(admin.from("memory_v3_lifecycle_shadow_items").insert([item(key("c"), "общий факт из первой"), item(key("d"), "общий факт из второй")]).select("user_id"), "shared items");
    const evidence = (memoryKey: string, conversationId: string, sourceMessageId: string) => ({
      user_id: owner, memory_key: memoryKey, conversation_id: conversationId, source_message_id: sourceMessageId,
      relation: "supports", episode_key: "e1", provenance_role: "user", mention_time: new Date(Date.now() - DAY).toISOString(),
    });
    await must(admin.from("memory_v3_lifecycle_shadow_evidence").insert([evidence(key("c"), first, said), evidence(key("d"), second, other)]).select("user_id"), "evidence");
  });

  after(async () => {
    await admin.from("conversations").delete().eq("user_id", owner);
    await deleteUser(admin, owner);
    await deleteUser(admin, stranger);
  });

  async function take(client: SupabaseClient, conversationId: string): Promise<Exported | null> {
    return await must(client.rpc("export_my_conversation", { p_conversation_id: conversationId }), "export_my_conversation") as Exported | null;
  }

  it("gives the owner the messages in order and the facts of that conversation only", async () => {
    const result = await take(await signedIn(owner), first);
    assert.ok(result);
    assert.equal(result.title, "Первая");
    assert.deepEqual(result.messages.map((m) => [m.sender, m.content]), [["user", "первое"], ["ai", "второе"]]);
    assert.deepEqual(result.facts.map((f) => f.claim), ["факт первой беседы"]);
    assert.deepEqual(result.sharedFacts.map((f) => f.claim), ["общий факт из первой"]);
  });

  it("gives a conversation the plan keeps closed, which the person cannot read in the app", async () => {
    await must(admin.from("user_usage_tiers").update({ tier: "free", unlimited_usage: false, access_source: "manual", max_conversations_override: null, free_conversation_id: second }).eq("user_id", owner).select("user_id"), "free plan");
    const client = await signedIn(owner);
    const read = await client.from("messages").select("id").eq("conversation_id", first);
    assert.deepEqual(read.data, [], "closed for reading");
    const result = await take(client, first);
    assert.equal(result?.messages.length, 2);
  });

  it("gives nothing to another person", async () => {
    assert.equal(await take(await signedIn(stranger), first), null);
  });

  it("cannot be asked with the public key", async () => {
    const visitor = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false } });
    const result = await visitor.rpc("export_my_conversation", { p_conversation_id: first });
    assert.ok(result.error, "refused");
  });
});
