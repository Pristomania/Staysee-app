/**
 * The line in the journal about a failed voice request (04.12.2026): enough to see the cause, never a key.
 * Run: npx tsx --test supabase/functions/_shared/voice/failureNote.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { CloudruVoiceError } from "./cloudruVoice.ts";
import { describeVoiceFailure } from "./failureNote.ts";
import { WebSocketError } from "./webSocket.ts";

describe("describeVoiceFailure", () => {
  it("names the kind, the status and the message of an error of the host", () => {
    assert.equal(describeVoiceFailure(new CloudruVoiceError("speech ended early")), "Error | speech ended early");
    const refused = new CloudruVoiceError("recognition refused", 503);
    assert.match(describeVoiceFailure(refused), /status 503 \| recognition refused$/);
    assert.match(describeVoiceFailure(new WebSocketError("upgrade refused", 426)), /status 426 \| upgrade refused$/);
  });

  it("names the code of a failure of the network", () => {
    const reset = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
    assert.match(describeVoiceFailure(reset), /code ECONNRESET \| read ECONNRESET$/);
  });

  it("hides a key or a token that an error might carry, and keeps the line short", () => {
    const key = "A".repeat(40);
    const line = describeVoiceFailure(new Error(`bad Authorization: Bearer ${key} and ${"b".repeat(30)}`));
    assert.doesNotMatch(line, /AAAA|bbbb/);
    assert.match(line, /<hidden>/);
    assert.ok(describeVoiceFailure(new Error("x ".repeat(500))).length < 220);
  });

  it("copes with something that is not an error", () => {
    assert.equal(describeVoiceFailure("text"), "not an Error");
    assert.equal(describeVoiceFailure(null), "not an Error");
  });
});

describe("the function reports why Cloud.ru was left", () => {
  const index = readFileSync(new URL("../../voice/index.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  it("writes the line to the journal in dictation and in listening, before it decides about the reserve", () => {
    assert.equal((index.match(/console\.error\("\[voice\] cloudru failed \((?:dictation|speech)\):", describeVoiceFailure\(error\)\);/g) ?? []).length, 2);
    assert.match(index, /import \{ describeVoiceFailure \} from "\.\.\/_shared\/voice\/failureNote\.ts";/);
  });
});
