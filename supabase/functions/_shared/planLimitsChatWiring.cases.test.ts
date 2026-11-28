/** The limits of 28-29.11.2026 in the chat function: in the right order, so a refused message costs the person nothing. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const chat = readFileSync(new URL("../staysee-chat/index.ts", import.meta.url), "utf8").split("\r\n").join("\n");
const at = (text: string) => {
  const index = chat.indexOf(text);
  assert.ok(index > 0, `${text} is missing`);
  return index;
};

describe("the limits of the plan in the chat function", () => {
  const reserve = at("const reserveResult = await reserveAiRequest(");

  it("checks the length and the files of the month before the message is taken, and takes the file after", () => {
    assert.ok(at("messageCharsLimit(userTier, inputKind, unlimited)") < reserve);
    assert.ok(at("typedMessage.trim().length > maxChars") < at("describeImages("), "no paid work for a refused message");
    assert.ok(at("claimFileUse(makeServiceClient(), userId, requestId, false)") < reserve);
    assert.ok(at("claimFileUse(quotaServiceClient, userId, requestId, true)") > reserve);
  });

  it("counts the pictures of the month before they are described", () => {
    assert.ok(at('unprocessable("images_month_limit"') < at("describeImages("));
  });

  it("tells the owner when the spending ceiling stops a person, and answers the person's report without a model", () => {
    assert.match(chat, /if \(reserveResult\.reason === "cost_cap"\) EdgeRuntime\.waitUntil\(sendSpendCeilingAlertSafely\(userId, "hit"\)\);/);
    assert.ok(at('sendSpendCeilingAlertSafely(userId, "asked")') < at("checkRateLimit(userSupabase, userId)"), "a stopped person can still report");
  });

  it("sends the plan's share of the past conversation, and all of it for an account without a limit", () => {
    assert.match(chat, /trimHistoryByChars\(byCount\.messages, message, unlimited \? null : planFor\(userTier\)\.historyChars\)/);
    assert.ok(at("trimHistoryByChars(byCount.messages") < at("excludeTailCount: trimmed.messages.length"), "the search knows what was sent");
  });
});
