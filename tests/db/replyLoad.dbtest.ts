import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient, must } from "./helpers.ts";

// Migration 152: how many messages come in each minute, so that the owner can be told of a rush.

describe("how many messages come in a minute", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  let admin: SupabaseClient;
  const note = async () => await must(admin.rpc("note_reply_message"), "note") as number;

  before(() => {
    admin = adminClient();
  });

  it("counts up inside a minute and keeps the minute's count", async () => {
    const first = await note();
    const second = await note();
    // A new minute may begin between the two.
    assert.ok(second === first + 1 || second === 1, `${first} then ${second}`);
    const kept = await must(admin.from("reply_load").select("messages").order("minute", { ascending: false }).limit(1), "read") as Array<{ messages: number }>;
    assert.equal(kept[0].messages, second);
  });

  it("is closed to the app", async () => {
    const visitor = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false } });
    assert.ok((await visitor.rpc("note_reply_message")).error, "cannot count");
    assert.ok((await visitor.from("reply_load").select("messages")).error, "cannot read");
    assert.ok((await admin.from("reply_load").insert({ minute: new Date(0).toISOString(), messages: 5 })).error, "only the function writes");
  });
});
