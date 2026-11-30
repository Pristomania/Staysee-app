/**
 * A person sends no faster than one message in four seconds and ten in a minute, counted by the account. Until
 * 30.11.2026 it was counted by the internet address, which many people share (a mobile operator, a home router, a
 * VPN): the second of them was told they had worked a lot today and to come back tomorrow.
 * Run: npx tsx --test supabase/functions/_shared/sendingPace.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { checkSendingPace } from "./sendingPace.ts";

const start = 1_000_000_000;

describe("the pace of one account", () => {
  it("takes a message, refuses the next one within four seconds, takes it after", () => {
    assert.deepEqual(checkSendingPace("one", start), { allowed: true });
    assert.deepEqual(checkSendingPace("one", start + 3_999), { allowed: false });
    assert.deepEqual(checkSendingPace("one", start + 4_000), { allowed: true });
  });

  it("does not hold another account back", () => {
    assert.deepEqual(checkSendingPace("two", start), { allowed: true });
    assert.deepEqual(checkSendingPace("three", start), { allowed: true });
  });

  it("takes ten messages in a minute and the eleventh when the first one is a minute old", () => {
    for (let n = 0; n < 10; n++) assert.deepEqual(checkSendingPace("four", start + n * 5_000), { allowed: true });
    assert.deepEqual(checkSendingPace("four", start + 55_000), { allowed: false });
    assert.deepEqual(checkSendingPace("four", start + 60_000), { allowed: true });
  });

  it("a refused message does not make the wait longer", () => {
    checkSendingPace("five", start);
    checkSendingPace("five", start + 2_000);
    assert.deepEqual(checkSendingPace("five", start + 4_000), { allowed: true });
  });
});

describe("where the chat asks for it", () => {
  const chat = readFileSync(new URL("../staysee-chat/index.ts", import.meta.url), "utf8");
  const at = (text: string) => {
    const index = chat.indexOf(text);
    assert.ok(index >= 0, `the chat has ${text}`);
    return index;
  };

  it("after the sign-in is checked, for a message only, before any paid work", () => {
    const asked = at("checkSendingPace(userId)");
    assert.ok(at("resolveVerifiedChatUser({") < asked, "after the sign-in");
    for (const service of ["if (isImagesCapabilityCheck) {", "if (isLimitReport) {", "if (isCancelTurn) {"]) {
      assert.ok(at(service) < asked, `a service request does not count: ${service}`);
    }
    assert.ok(asked < at("await claimPaidWork("), "before the paid work");
  });

  it("not by the internet address, and says what happened", () => {
    assert.doesNotMatch(chat, /x-forwarded-for|x-real-ip|checkIpVelocity/);
    assert.match(chat, /content: CALM_ERRORS\.tooFast/);
    const texts = readFileSync(new URL("./cost.ts", import.meta.url), "utf8");
    assert.match(texts, /tooFast: "Слишком быстро\. Подожди несколько секунд и отправь ещё раз\.",/);
    assert.doesNotMatch(texts, /checkIpVelocity/);
  });
});
