/**
 * The report at the end of the free messages starts while the thirtieth reply is still being made (owner's decision of
 * 29.11.2026), so that it is there before the person leaves.
 * Run: npx tsx supabase/functions/_shared/trialStart.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { startTrialReportIfDue } from "./trialStart.ts";

const turn = (state: unknown) => {
  const asked: Array<[string, Record<string, unknown>]> = [];
  return {
    asked,
    input: {
      client: { rpc: async (name: string, args: Record<string, unknown>) => { asked.push([name, args]); return state === "error" ? { data: null, error: { code: "X" } } : { data: { state }, error: null }; } },
      userId: "u", conversationId: "c", message: "тридцатое сообщение", authToken: "t", supabaseUrl: "http://kong:8000", anonKey: "a",
    },
  };
};

describe("starting the report with the last free message", () => {
  it("asks the function for it with the person's own sign-in and the message not yet saved", async () => {
    for (const due of ["available", "failed"]) {
      const calls: Array<[string, RequestInit]> = [];
      const { input, asked } = turn(due);
      const started = await startTrialReportIfDue(input, async (url, init) => { calls.push([String(url), init!]); return new Response("{}", { status: 202 }); });
      assert.equal(started, true);
      assert.deepEqual(asked[0], ["trial_report_state", { p_user_id: "u", p_conversation_id: "c" }]);
      assert.equal(calls[0][0], "http://kong:8000/functions/v1/month-summary");
      assert.equal((calls[0][1].headers as Record<string, string>).Authorization, "Bearer t");
      assert.deepEqual(JSON.parse(calls[0][1].body as string), { conversationId: "c", userId: "u", action: "start", kind: "trial", pending: "тридцатое сообщение" });
    }
  });

  it("does nothing while messages are left, once it is made, or when it cannot be asked", async () => {
    for (const state of ["not_due", "done", "running", "too_many", "not_found", "error"]) {
      const { input } = turn(state);
      assert.equal(await startTrialReportIfDue(input, async () => { throw new Error("must not be called"); }), false, state);
    }
  });

  it("never breaks the reply it rides with", async () => {
    const { input } = turn("available");
    assert.equal(await startTrialReportIfDue(input, async () => { throw new Error("network"); }), false);
    assert.equal(await startTrialReportIfDue(input, async () => new Response("{}", { status: 503 })), false);
  });

  it("is started by the chat for a free person right after the message is taken, without holding the reply", () => {
    const chat = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../staysee-chat/index.ts"), "utf8").replace(/\r\n/g, "\n");
    const at = (pattern: RegExp) => { const found = pattern.exec(chat); assert.ok(found, `missing: ${pattern}`); return found.index; };
    const started = at(/if \(userTier === "free" && !unlimited && conversationId\) \{\s*EdgeRuntime\.waitUntil\(startTrialReportIfDue\(/);
    assert.ok(started > at(/userTier = reserveResult\.tier;/));
    assert.ok(started < at(/const modelRoute = resolveChatModel\(\{\}\);/), "before the reply is asked for");
  });
});
