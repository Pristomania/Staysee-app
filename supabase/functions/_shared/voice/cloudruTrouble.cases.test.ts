/**
 * When a failure of Cloud.ru for the voice is the host's trouble, so that the reserve on Yandex is asked (04.12.2026): a refusal of the text
 * itself is not. Such a text is cut in halves by the service and read by Cloud.ru; the voice of the reading must not change, and the host
 * must not be left alone for a minute for everyone because of one sentence.
 * Run: npx tsx --test supabase/functions/_shared/voice/cloudruTrouble.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { CloudruVoiceError } from "./cloudruVoice.ts";
import { hostTrouble } from "./cloudruTrouble.ts";
import { WebSocketError } from "./webSocket.ts";

describe("hostTrouble", () => {
  it("is not the host's trouble when Cloud.ru refuses the text itself", () => {
    assert.equal(hostTrouble(new CloudruVoiceError("speech refused (server_error/upstream_error)", undefined, { textRefused: true })), false);
  });

  it("is the host's trouble when it is silent, broken, busy, or refuses the key or the money", () => {
    assert.equal(hostTrouble(new CloudruVoiceError("speech ended early")), true);
    assert.equal(hostTrouble(new CloudruVoiceError("speech refused (rate_limit_error/rate_limit_exceeded)")), true);
    for (const status of [401, 402, 403, 429, 500, 503]) assert.equal(hostTrouble(new CloudruVoiceError("no", status)), true, String(status));
    assert.equal(hostTrouble(new WebSocketError("no answer to the upgrade")), true);
    assert.equal(hostTrouble(new Error("read ECONNRESET")), true);
  });

  it("is not the host's trouble when the request itself is wrong (a bad recording, a bad request)", () => {
    for (const status of [400, 404, 413, 422]) assert.equal(hostTrouble(new CloudruVoiceError("no", status)), false, String(status));
  });
});

describe("the function does not leave Cloud.ru alone for a refusal of the text", () => {
  const index = readFileSync(new URL("../../voice/index.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  it("takes the judgement from this file, so that the refusal of a text reaches the service, which halves it", () => {
    assert.match(index, /import \{ hostTrouble \} from "\.\.\/_shared\/voice\/cloudruTrouble\.ts";/);
    assert.doesNotMatch(index, /function hostTrouble\(/);
  });
});
