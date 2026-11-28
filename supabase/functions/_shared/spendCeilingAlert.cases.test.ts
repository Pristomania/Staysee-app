import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { resetSpendCeilingAlertsForTests, sendSpendCeilingAlertSafely } from "./spendCeilingAlert.ts";

const USER = "1a2b3c4d-1111-4222-8333-444455556666";
const letters: string[] = [];
const options = (now: number) => ({ now, botToken: null, chatId: null, mailer: async (text: string) => { letters.push(text); return true; } });

beforeEach(() => { letters.length = 0; resetSpendCeilingAlertsForTests(); });

describe("the owner is told about a person stopped by the spending ceiling", () => {
  it("says what happened and what to do, and the account number only in the last line", async () => {
    assert.equal(await sendSpendCeilingAlertSafely(USER, "hit", options(0)), true);
    const text = letters[0];
    assert.ok(text.includes("Что случилось:") && text.includes("Что сделать:") && text.includes("«Восстановить ресурс»"));
    const lines = text.trim().split("\n");
    assert.ok(lines[lines.length - 1].includes(USER));
    assert.equal(lines.slice(0, -1).join("\n").includes(USER), false);
    assert.equal(/@/.test(text), false, "no address of a person goes out");
  });

  it("repeats the automatic one at most once in 12 hours for a person, the person's own request once in 10 minutes", async () => {
    const hour = 3_600_000;
    assert.equal(await sendSpendCeilingAlertSafely(USER, "hit", options(0)), true);
    assert.equal(await sendSpendCeilingAlertSafely(USER, "hit", options(11 * hour)), false);
    assert.equal(await sendSpendCeilingAlertSafely("other", "hit", options(hour)), true);
    assert.equal(await sendSpendCeilingAlertSafely(USER, "hit", options(13 * hour)), true);
    assert.equal(await sendSpendCeilingAlertSafely(USER, "asked", options(13 * hour)), true);
    assert.ok(letters.at(-1)!.includes("Сообщить в поддержку"));
    assert.equal(await sendSpendCeilingAlertSafely(USER, "asked", options(13 * hour + 60_000)), false);
    assert.equal(await sendSpendCeilingAlertSafely(USER, "asked", options(14 * hour)), true);
  });

  it("says so when nothing could be sent, so the person can be asked to write by mail", async () => {
    assert.equal(await sendSpendCeilingAlertSafely(USER, "asked", { now: 0, botToken: null, chatId: null, mailer: null }), false);
    assert.equal(await sendSpendCeilingAlertSafely(USER, "asked", { now: 1, botToken: null, chatId: null, mailer: async () => false }), false);
    assert.equal(await sendSpendCeilingAlertSafely(USER, "asked", options(2)), true, "a failed send does not close the window");
  });
});
