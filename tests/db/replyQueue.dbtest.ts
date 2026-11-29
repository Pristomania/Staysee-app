import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, createUser, deleteUser, must } from "./helpers.ts";

// Migration 124: the queue for replies. Premium (3) goes before basic (2), basic before free (1).

describe("the queue for replies on the real database", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  let person = "";

  const take = async (ticket: string, priority: number, capacity = 1) =>
    await must(admin.rpc("reply_place_take", { p_ticket: ticket, p_user_id: person, p_priority: priority, p_capacity: capacity }), "take") as boolean;
  const leave = async (ticket: string) => { await must(admin.rpc("reply_place_leave", { p_ticket: ticket }), "leave"); };

  before(async () => {
    admin = adminClient();
    person = await createUser(admin, "queue");
  });

  after(async () => {
    await deleteUser(admin, person);
  });

  it("lets in up to the number of places, then the highest priority, and inside one priority the earlier", async () => {
    const [running, free, basic, premiumFirst, premiumSecond] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    assert.equal(await take(running, 1), true, "an empty queue lets anyone in");
    assert.equal(await take(running, 1), true, "asking again keeps the place");
    // They come in the worst order for the rule: free first.
    for (const [ticket, priority] of [[free, 1], [basic, 2], [premiumFirst, 3], [premiumSecond, 3]] as const) {
      assert.equal(await take(ticket, priority), false, "no place yet");
    }
    await leave(running);
    for (const [ticket, priority] of [[free, 1], [basic, 2], [premiumSecond, 3]] as const) {
      assert.equal(await take(ticket, priority), false, "somebody is ahead");
    }
    assert.equal(await take(premiumFirst, 3), true);
    await leave(premiumFirst);
    assert.equal(await take(basic, 2), false);
    assert.equal(await take(premiumSecond, 3), true);
    await leave(premiumSecond);
    assert.equal(await take(free, 1), false);
    assert.equal(await take(basic, 2), true);
    await leave(basic);
    assert.equal(await take(free, 1), true, "the free one is last");
    await leave(free);
  });

  it("lets several in when several places are free, still in order", async () => {
    const tickets = [randomUUID(), randomUUID(), randomUUID()];
    const blocker = randomUUID();
    assert.equal(await take(blocker, 1, 1), true);
    await take(tickets[0], 1, 1);
    await take(tickets[1], 2, 1);
    await take(tickets[2], 3, 1);
    await leave(blocker);
    // Two places: the premium and the basic one, not the free one even though it asks first.
    assert.equal(await take(tickets[0], 1, 2), false);
    assert.equal(await take(tickets[1], 2, 2), true);
    assert.equal(await take(tickets[2], 3, 2), true);
    for (const ticket of tickets) await leave(ticket);
  });

  it("is closed to the app and refuses senseless asking", async () => {
    const visitor = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false } });
    const asked = await visitor.rpc("reply_place_take", { p_ticket: randomUUID(), p_user_id: person, p_priority: 3, p_capacity: 99 });
    assert.ok(asked.error, "refused");
    assert.ok((await visitor.from("reply_queue").select("ticket")).error, "not readable");
    const wrong = await admin.rpc("reply_place_take", { p_ticket: randomUUID(), p_user_id: person, p_priority: 9, p_capacity: 1 });
    assert.ok(wrong.error);
  });
});
