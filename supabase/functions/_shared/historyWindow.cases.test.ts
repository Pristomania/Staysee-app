import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { trimHistoryByChars } from "./historyWindow.ts";

const user = (content: string) => ({ role: "user" as const, content });
const reply = (content: string) => ({ role: "assistant" as const, content });
const long = (letter: string, size: number) => letter.repeat(size);

describe("the past conversation sent with a message", () => {
  const history = [user(long("a", 40)), reply(long("b", 40)), user(long("c", 40)), reply(long("d", 40)), user(long("e", 40)), reply(long("f", 40))];

  it("keeps whole pairs from the end while they fit", () => {
    assert.deepEqual(trimHistoryByChars(history, "новое", 170), history.slice(2));
    assert.deepEqual(trimHistoryByChars(history, "новое", 240), history);
    assert.deepEqual(trimHistoryByChars(history, "новое", 159), history.slice(4));
  });

  it("always keeps the last pair whole, however long, and cuts no message", () => {
    const heavy = [user("a"), reply("b"), user(long("c", 9000)), reply(long("d", 9000))];
    const kept = trimHistoryByChars(heavy, "новое", 100);
    assert.deepEqual(kept, heavy.slice(2));
    assert.equal(kept[0].content.length, 9000);
  });

  it("does not count the message being answered as past, and leaves it at the end", () => {
    const withCurrent = [...history, user("новое")];
    assert.deepEqual(trimHistoryByChars(withCurrent, "новое", 170), withCurrent.slice(2));
    assert.deepEqual(trimHistoryByChars([user("новое")], "новое", 10), [user("новое")]);
  });

  it("keeps a reply with the message it answered, also several replies in a row, and an opening line of the app", () => {
    const rows = [reply("привет"), user(long("a", 50)), reply(long("b", 50)), reply(long("c", 50)), user("d"), reply("e")];
    assert.deepEqual(trimHistoryByChars(rows, "x", 100), rows.slice(4));
    assert.deepEqual(trimHistoryByChars(rows, "x", 155), rows.slice(1));
    assert.deepEqual(trimHistoryByChars(rows, "x", 1000), rows);
  });

  it("stops at the first pair that does not fit: the past stays in one piece", () => {
    const rows = [user("a"), reply("b"), user(long("c", 500)), reply("d"), user("e"), reply("f")];
    assert.deepEqual(trimHistoryByChars(rows, "x", 50), rows.slice(4));
  });

  it("changes nothing without a limit and with an empty past", () => {
    assert.deepEqual(trimHistoryByChars(history, "x", null), history);
    assert.deepEqual(trimHistoryByChars([], "x", 10), []);
  });
});
