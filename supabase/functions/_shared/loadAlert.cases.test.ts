/**
 * Run: npx tsx supabase/functions/_shared/loadAlert.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";

import { LOAD_ALERT, noteQueueWaitSafely, noteReplyMessageSafely, resetLoadAlertsForTests } from "./loadAlert.ts";

const MINUTE = 60_000;
const letters: string[] = [];
const options = (now: number) => ({ now, botToken: null, chatId: null, mailer: async (text: string) => { letters.push(text); return true; } });
const counting = (answer: unknown, error: unknown = null) => ({ rpc: async () => ({ data: answer, error }) });

beforeEach(() => { letters.length = 0; resetLoadAlertsForTests(); });

describe("many messages in a minute", () => {
  it("says nothing below the threshold", async () => {
    assert.equal(LOAD_ALERT.messagesPerMinute, 150);
    assert.equal(await noteReplyMessageSafely(counting(149), options(0)), false);
    assert.equal(letters.length, 0);
  });

  it("tells the owner at the threshold, in plain words, with the count in the last line", async () => {
    assert.equal(await noteReplyMessageSafely(counting(150), options(0)), true);
    const text = letters[0];
    assert.ok(text.includes("Что случилось:") && text.includes("Что это значит:") && text.includes("Что сделать:"));
    assert.ok(text.includes("150 сообщений") && text.includes("примерно 200 в минуту"));
    const last = text.trim().split("\n").at(-1)!;
    assert.ok(last.includes("за эту минуту: 150") && last.includes("load_high"));
  });

  it("once in half an hour, however many messages follow", async () => {
    assert.equal(await noteReplyMessageSafely(counting(150), options(0)), true);
    assert.equal(await noteReplyMessageSafely(counting(180), options(MINUTE)), false);
    assert.equal(await noteReplyMessageSafely(counting(150), options(31 * MINUTE)), true);
    assert.equal(letters.length, 2);
  });

  it("stays silent and never throws when the count cannot be made", async () => {
    assert.equal(await noteReplyMessageSafely(counting(null, { code: "42883" }), options(0)), false);
    assert.equal(await noteReplyMessageSafely({ rpc: async () => { throw new Error("no database"); } }, options(0)), false);
    assert.equal(letters.length, 0);
  });
});

describe("waiting in the queue", () => {
  const waited = (state: "taken" | "busy" | "unavailable", waitedMs: number) => ({ state, waitedMs, places: 20 });

  it("says nothing about a short wait or a queue that could not be asked", async () => {
    assert.equal(LOAD_ALERT.longWaitMs, 15_000);
    assert.equal(await noteQueueWaitSafely(waited("taken", 14_999), options(0)), false);
    assert.equal(await noteQueueWaitSafely(waited("unavailable", 40_000), options(0)), false);
    assert.equal(letters.length, 0);
  });

  it("tells about a long wait", async () => {
    assert.equal(await noteQueueWaitSafely(waited("taken", 15_000), options(0)), true);
    assert.ok(letters[0].includes("люди ждут ответа в очереди"));
    const last = letters[0].trim().split("\n").at(-1)!;
    assert.ok(last.includes("ожидание 15 с") && last.includes("мест в очереди 20") && last.includes("queue_wait"));
  });

  it("tells about a message that got no place, separately from the long waits", async () => {
    assert.equal(await noteQueueWaitSafely(waited("taken", 20_000), options(0)), true);
    assert.equal(await noteQueueWaitSafely(waited("busy", 45_100), options(MINUTE)), true);
    assert.ok(letters[1].includes("не дождалось") && letters[1].includes("отправить его нужно заново"));
    assert.ok(letters[1].includes("queue_full"));
    assert.equal(await noteQueueWaitSafely(waited("busy", 45_100), options(2 * MINUTE)), false);
  });

  it("a letter that did not leave does not close the window", async () => {
    const dead = { now: 0, botToken: null, chatId: null, mailer: async () => false };
    assert.equal(await noteQueueWaitSafely(waited("busy", 45_000), dead), false);
    assert.equal(await noteQueueWaitSafely(waited("busy", 45_000), options(1)), true);
  });
});

describe("where the chat tells of it", () => {
  const chat = readFileSync(new URL("../staysee-chat/index.ts", import.meta.url), "utf8");
  const at = (text: string) => {
    const index = chat.indexOf(text);
    assert.ok(index >= 0, `the chat has ${text}`);
    return index;
  };

  it("counts a message as it comes to the queue and looks at the wait after it, holding nothing back", () => {
    const counted = at("EdgeRuntime.waitUntil(noteReplyMessageSafely(");
    const queue = at("await waitForReplyPlace(");
    const looked = at("EdgeRuntime.waitUntil(noteQueueWaitSafely(");
    assert.ok(counted < queue && queue < looked);
    assert.ok(looked < at('if (place.state === "busy") {'), "before the refusal leaves");
  });
});
