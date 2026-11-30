import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createConversation, createUser, deleteUser, must } from "./helpers.ts";

// Migration 153: a message waits in the queue instead of being refused; the server learns how many are ahead, and the app
// can ask whether its message is still being waited for.

const PASSWORD = "Db-test-password-153!";

describe("a waiting message on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  let app: SupabaseClient;
  let stranger: SupabaseClient;
  let person = "";
  let other = "";
  let conversation = "";

  const ask = async (ticket: string, priority: number, request: string | null, capacity = 1) =>
    await must(admin.rpc("reply_place_ask", { p_ticket: ticket, p_user_id: person, p_priority: priority, p_capacity: capacity, p_request_id: request }), "ask") as number;
  const leave = async (ticket: string) => { await must(admin.rpc("reply_place_leave", { p_ticket: ticket }), "leave"); };
  const waiting = async (client: SupabaseClient) => await must(client.rpc("my_waiting_turn", { p_conversation_id: conversation }), "waiting") as Array<{ request_id: string; queued: boolean }>;

  const signedIn = async (id: string) => {
    const { data, error } = await admin.auth.admin.updateUserById(id, { password: PASSWORD });
    if (error || !data.user.email) throw new Error("password");
    const client = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
    assert.ifError((await client.auth.signInWithPassword({ email: data.user.email, password: PASSWORD })).error);
    return client;
  };

  before(async () => {
    admin = adminClient();
    person = await createUser(admin, "waiting");
    other = await createUser(admin, "waiting-other");
    conversation = await createConversation(admin, person);
    app = await signedIn(person);
    stranger = await signedIn(other);
  });

  after(async () => {
    await admin.from("conversations").delete().eq("user_id", person);
    await deleteUser(admin, person);
    await deleteUser(admin, other);
  });

  it("answers 0 when the place is taken, else the position in the queue by priority and time", async () => {
    const [running, first, second, premium] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    assert.equal(await ask(running, 1, null), 0);
    assert.equal(await ask(running, 1, null), 0, "asking again keeps the place");
    assert.equal(await ask(first, 1, null), 1);
    assert.equal(await ask(second, 1, null), 2);
    assert.equal(await ask(premium, 3, null), 1, "the premium one goes first");
    assert.equal(await ask(first, 1, null), 2);
    await leave(running);
    assert.equal(await ask(first, 1, null), 2, "somebody is ahead");
    assert.equal(await ask(premium, 3, null), 0);
    await leave(premium);
    assert.equal(await ask(first, 1, null), 0);
    await leave(first);
    await leave(second);
  });

  it("tells the app that its message is queued, then that it is being answered, then nothing", async () => {
    const request = randomUUID();
    const [blocker, mine] = [randomUUID(), randomUUID()];
    assert.deepEqual(await waiting(app), []);
    assert.equal(await must(admin.rpc("begin_chat_turn", { p_user_id: person, p_request_id: request, p_conversation_id: conversation }), "begin"), "new");
    assert.equal(await ask(blocker, 3, null), 0);
    assert.equal(await ask(mine, 1, request), 1);
    assert.deepEqual(await waiting(app), [{ request_id: request, queued: true }]);
    assert.deepEqual(await waiting(stranger), [], "another person's message is not seen");
    await leave(blocker);
    assert.equal(await ask(mine, 1, request), 0);
    assert.deepEqual(await waiting(app), [{ request_id: request, queued: false }]);
    await must(admin.rpc("complete_chat_turn", { p_user_id: person, p_request_id: request, p_user_content: "мои слова", p_ai_content: "ответ", p_sent_at: new Date().toISOString() }), "complete");
    await leave(mine);
    assert.deepEqual(await waiting(app), []);
  });

  it("is closed to a visitor, and the queue stays the server's", async () => {
    const visitor = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false } });
    assert.ok((await visitor.rpc("my_waiting_turn", { p_conversation_id: conversation })).error);
    assert.ok((await app.rpc("reply_place_ask", { p_ticket: randomUUID(), p_user_id: person, p_priority: 3, p_capacity: 99, p_request_id: null })).error);
    assert.ok((await app.from("reply_queue").select("ticket")).error);
  });
});
