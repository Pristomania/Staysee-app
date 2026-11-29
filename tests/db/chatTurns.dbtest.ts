import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createConversation, createUser, deleteUser, must } from "./helpers.ts";

// Migration 127: the server keeps each turn itself.

const PASSWORD = "Db-test-password-127!";

describe("turns kept by the server on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  let person = "";
  let conversation = "";

  const rpc = async (name: string, args: Record<string, unknown>) => await must(admin.rpc(name, args), name) as unknown;
  const begin = (id: string) => rpc("begin_chat_turn", { p_user_id: person, p_request_id: id, p_conversation_id: conversation });
  const complete = (id: string, ai = "ответ") => rpc("complete_chat_turn", { p_user_id: person, p_request_id: id, p_user_content: "мои слова", p_ai_content: ai, p_sent_at: new Date(Date.now() - 4000).toISOString() });
  const cancel = (id: string, conversationId = conversation) => rpc("cancel_chat_turn", { p_user_id: person, p_request_id: id, p_conversation_id: conversationId });
  const pair = async (id: string) => await must(admin.from("messages").select("sender, content").eq("conversation_id", conversation).eq("client_message_id", id).order("created_at"), "pair") as Array<{ sender: string; content: string }>;

  before(async () => {
    admin = adminClient();
    person = await createUser(admin, "turns");
    conversation = await createConversation(admin, person);
  });

  after(async () => {
    await admin.from("conversations").delete().eq("user_id", person);
    await deleteUser(admin, person);
  });

  it("is answered once: a repeat waits, then finds the saved pair; the app's own saving adds nothing", async () => {
    const id = randomUUID();
    assert.equal(await begin(id), "new");
    assert.equal(await begin(id), "answering");
    await rpc("note_chat_turn", { p_user_id: person, p_request_id: id, p_from_pack: false, p_pictures: 0, p_file_request: null });
    const touched = async () => ((await must(admin.from("conversations").select("last_message_at").eq("id", conversation).single(), "conversation")) as { last_message_at: string }).last_message_at;
    await must(admin.from("conversations").update({ last_message_at: new Date(Date.now() - 86_400_000).toISOString() }).eq("id", conversation).select("id"), "older");
    assert.equal(await complete(id), "saved");
    assert.ok(Date.now() - new Date(await touched()).getTime() < 60_000, "the conversation moves up");
    assert.equal(await complete(id, "другой ответ"), "saved");
    assert.equal(await begin(id), "answered");
    assert.deepEqual((await pair(id)).map((row) => [row.sender, row.content]), [["user", "мои слова"], ["ai", "ответ"]]);

    const { data, error } = await admin.auth.admin.updateUserById(person, { password: PASSWORD });
    if (error || !data.user.email) throw new Error("password");
    const client = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
    assert.ifError((await client.auth.signInWithPassword({ email: data.user.email, password: PASSWORD })).error);
    const again = await client.from("messages").insert({ conversation_id: conversation, user_id: person, sender: "ai", role: "assistant", content: "ответ", client_message_id: id }).select("id");
    assert.equal(again.error?.code, "23505", "the app finds the row that is there");
    assert.equal((await client.from("messages").select("content").eq("client_message_id", id)).data?.length, 2);
    for (const name of ["begin_chat_turn", "cancel_chat_turn"]) {
      assert.ok((await client.rpc(name, { p_user_id: person, p_request_id: id, p_conversation_id: conversation })).error, `${name} is the server's`);
    }
    assert.ok((await client.from("chat_turns").select("request_id")).error, "the turns are not readable");
  });

  it("is taken back by «стоп» before the reply is saved, and not after", async () => {
    const id = randomUUID();
    assert.equal(await begin(id), "new");
    assert.equal(await cancel(id), "cancelled");
    assert.equal(await complete(id), "cancelled");
    assert.deepEqual(await pair(id), []);
    await rpc("fail_chat_turn", { p_user_id: person, p_request_id: id });
    assert.equal(await begin(id), "new", "the same message can be sent again");
    assert.equal(await complete(id), "saved");
    assert.equal(await cancel(id), "too_late");
    assert.equal(await cancel(randomUUID(), randomUUID()), "unknown", "not a conversation of the person");
  });

  it("holds a «стоп» that arrived before the message did", async () => {
    const id = randomUUID();
    assert.equal(await cancel(id), "cancelled");
    assert.equal(await begin(id), "cancelled");
    assert.deepEqual(await pair(id), []);
    assert.equal(await begin(id), "new", "sent again, it is answered");
  });

  it("stops at twenty presses a day", async () => {
    // Two are spent above.
    for (let press = 0; press < 18; press += 1) {
      const id = randomUUID();
      await begin(id);
      await cancel(id);
    }
    const id = randomUUID();
    await begin(id);
    assert.equal(await cancel(id), "too_many");
  });

  it("says when there is no such turn: the conversation was deleted meanwhile", async () => {
    assert.equal(await complete(randomUUID()), "missing");
  });
});
