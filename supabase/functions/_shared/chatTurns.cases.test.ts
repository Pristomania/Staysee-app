/**
 * The server keeps each turn itself (owner's decision of 29.11.2026): a lost connection loses nothing, a repeated send
 * is answered from what was saved and not counted again, «стоп» takes the turn back. The database side is checked in
 * tests/db (migration 127).
 * Run: npx tsx supabase/functions/_shared/chatTurns.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { beginTurn, readSavedReply, turnKey, turnWasCancelled } from "./chatTurns.ts";

const here = dirname(fileURLToPath(import.meta.url));
const read = (path: string) => readFileSync(resolve(here, path), "utf8").replace(/\r\n/g, "\n");

describe("the key of a turn", () => {
  it("is the app's turn number when it is a plausible one", () => {
    assert.equal(turnKey("3f2b8c1a-1111-4222-8333-944455556666"), "3f2b8c1a-1111-4222-8333-944455556666");
    for (const wrong of [undefined, "", "short", "x".repeat(101), 5]) assert.equal(turnKey(wrong), null, String(wrong));
  });
});

describe("beginning a turn", () => {
  const db = (answer: { data: unknown; error: unknown } | "throws") => ({
    rpc: async () => {
      if (answer === "throws") throw new Error("network");
      return answer;
    },
  });

  it("says where the turn stands", async () => {
    for (const state of ["new", "answering", "answered", "cancelled"] as const) assert.equal(await beginTurn(db({ data: state, error: null }), "u", "request-1", "c"), state);
  });

  it("a database that cannot be asked lets the message through the old way", async () => {
    assert.equal(await beginTurn(db({ data: null, error: { code: "X" } }), "u", "request-1", "c"), "untracked");
    assert.equal(await beginTurn(db("throws"), "u", "request-1", "c"), "untracked");
  });
});

describe("a message stopped while it waited", () => {
  const rows = (answer: { data: unknown; error: unknown } | "throws") => ({
    from: () => ({ select: () => ({ eq: () => ({ eq: () => (answer === "throws" ? Promise.reject(new Error("network")) : Promise.resolve(answer)) }) }) }),
  });

  it("is known by its turn", async () => {
    assert.equal(await turnWasCancelled(rows({ data: [{ state: "cancelled" }], error: null }), "u", "request-1"), true);
    assert.equal(await turnWasCancelled(rows({ data: [{ state: "answering" }], error: null }), "u", "request-1"), false);
  });

  it("a database that cannot be asked stops nothing", async () => {
    assert.equal(await turnWasCancelled(rows({ data: null, error: { code: "X" } }), "u", "request-1"), false);
    assert.equal(await turnWasCancelled(rows("throws"), "u", "request-1"), false);
  });
});

describe("a reply that was saved already", () => {
  const rows = (data: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ eq: () => Promise.resolve({ data, error: null }) }) }) }) });

  it("is returned with the person's text", async () => {
    assert.deepEqual(await readSavedReply(rows([{ sender: "user", content: "я" }, { sender: "ai", content: "ответ" }]), "c", "request-1"), { content: "ответ", userText: "я" });
  });

  it("is nothing when the pair is not there", async () => {
    assert.equal(await readSavedReply(rows([{ sender: "user", content: "я" }]), "c", "request-1"), null);
    assert.equal(await readSavedReply(rows(null), "c", "request-1"), null);
  });
});

describe("the chat", () => {
  const chat = read("../staysee-chat/index.ts");
  const at = (pattern: RegExp) => {
    const found = pattern.exec(chat);
    assert.ok(found, `missing: ${pattern}`);
    return found.index;
  };

  it("begins the turn before the queue, the pictures and the taking of the message", () => {
    const begun = at(/const standing = await beginTurn\(makeServiceClient\(\), userId, requestKey, conversationId\);/);
    assert.ok(begun < at(/await waitForReplyPlace\(/));
    assert.ok(begun < at(/reserveAiRequest\(quotaServiceClient, userId, conversationId\)/));
  });

  it("does nothing for a message stopped before it arrived", () => {
    at(/if \(standing === "cancelled"\) \{[\s\S]{0,200}?cancelled: true/);
    at(/rpc\("cancel_chat_turn", \{ p_user_id: userId, p_request_id: key, p_conversation_id: conversationId \}\)/);
  });

  it("answers a repeated send from the saved reply, and one still being answered with «подожди»", () => {
    at(/if \(standing === "answered"\) \{[\s\S]{0,300}?readSavedReply\(/);
    at(/if \(standing === "answering"\) \{[\s\S]{0,200}?CALM_ERRORS\.busy/);
  });

  it("saves the pair before the memory work and before it answers, and takes back a stopped turn", () => {
    const saved = at(/rpc\("complete_chat_turn"/);
    assert.ok(saved < at(/const memoryV3ShadowPromise =/));
    at(/outcome === "cancelled"\) \{[\s\S]{0,200}?await giveBack\(\);[\s\S]{0,300}?cancelled: true/);
    at(/p_ai_content: prepareAiDisplayText\(result\.content\)/);
  });

  it("does the memory work for a saved turn also when the connection was lost", () => {
    at(/if \(userId && \(clientConnected \|\| turnSaved\)\) \{/);
  });

  it("ends a turn that did not come to a saved reply as failed, whatever happened", () => {
    at(/finally \{[\s\S]{0,300}?if \(openTurn\) EdgeRuntime\.waitUntil\(failTurn\(\)\);/);
  });

  it("lets only the premium plan and an account without limits take a turn back", () => {
    at(/if \(isCancelTurn\) \{[\s\S]{0,700}?if \(!\(rate\.unlimited === true \|\| rate\.tier === "premium"\)\) \{[\s\S]{0,300}?rpc\("cancel_chat_turn"/);
  });
});

describe("the reply as it is kept", () => {
  it("is cleaned by the same rule in the app and on the server", () => {
    assert.match(read("../../../src/lib/aiMessageFormat.tsx"), /export \{ prepareAiDisplayText, stripMarkdownFormatting \} from '\.\.\/\.\.\/supabase\/functions\/_shared\/replyDisplayText';/);
  });
});
