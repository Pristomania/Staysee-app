/**
 * The order of the month-summary function: who may ask, what is counted before any money is spent, where the text goes,
 * and that every paid call is written down.
 * Run: npx tsx supabase/functions/_shared/monthSummaryWiring.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { MONTH_SUMMARY } from "./monthSummary.ts";

// The same function also makes the report at the end of the free messages (kind "trial").

const here = dirname(fileURLToPath(import.meta.url));
const read = (path: string) => readFileSync(resolve(here, path), "utf8").replace(/\r\n/g, "\n");
const source = read("../month-summary/index.ts");
const at = (pattern: RegExp) => {
  const found = pattern.exec(source);
  assert.ok(found, `missing: ${pattern}`);
  return found.index;
};

describe("month-summary", () => {
  it("lets in only the signed-in owner of a conversation, with paid access and the premium plan or no limits", () => {
    at(/resolveVerifiedChatUser\(/);
    at(/checkConversationAccess\(userSupabase, conversationId\)/);
    assert.ok(at(/rate\.unlimited === true \|\| isFeatureAvailable\(rate\.tier, "monthSummary"\)/) < at(/rpc\(job\.state/));
    // The report at the end of the free messages asks no plan: who it is due to is decided in the database (migration 125).
    at(/!trial && !\(access\.paidFeatures && \(rate\.unlimited === true \|\| isFeatureAvailable/);
    at(/\.eq\("user_id", userId\)/);
  });

  it("gives the model only the person's own messages of this conversation for thirty days", () => {
    at(/\.from\("messages"\)[\s\S]{0,300}?\.eq\("conversation_id", conversationId\)[\s\S]{0,200}?\.eq\("sender", "user"\)[\s\S]{0,200}?\.gte\("created_at", since\)/);
    at(/variant\.windowDays === null \? new Date\(0\)/);
    assert.ok(at(/own\.length < variant\.minMessages/) < at(/rpc\(job\.claim/));
  });

  it("starts nothing paid before the money ceiling, a free place and the run are taken", () => {
    const model = at(/\/chat\/completions/);
    const order = [at(/await paidWorkStopped\(/), at(/await claimPaidWork\(service, userId, "month"/), at(/rpc\(job\.claim/), at(/EdgeRuntime\.waitUntil\(/)];
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    assert.ok(model > 0);
    at(/status: "running"|state: "running"[\s\S]{0,80}?202|respond\(202, \{ state: "running" \}\)/);
  });

  it("asks only Cloud.ru's own model, as the approved trial did", () => {
    at(/const SUMMARY_MODEL = APPROVED_MODEL_DEEPSEEK_V4_PRO_CLOUDRU;/);
    at(/withConnectRetry\(fetch\)\(`\$\{CLOUDRU_BASE_URL\}\/chat\/completions`/);
    at(/temperature: 0\.3/);
    // The month summary thinks as in the approved trial; the report the person waits for does not.
    at(/\.\.\.\(variant\.thinking \? \{ temperature: 0\.3 \} : buildChatModelParameters\(SUMMARY_MODEL, 0\.3\)\)/);
    // The cost log's function carries an old name; what matters is that no other host and no key of it is here.
    assert.doesNotMatch(source, /openrouter\.ai|OPENROUTER|generativelanguage|reasoning_effort/);
  });

  it("writes down every answered call, saves through the server and gives the place back after the cost", () => {
    assert.ok(at(/callKind: job\.callKind/) < at(/finish_reason !== "stop"/), "written down before the answer is judged");
    at(/month: \{ state: "month_summary_state", claim: "claim_month_summary", finish: "finish_month_summary", fail: "fail_month_summary", callKind: "month_summary" \}/);
    at(/trial: \{ state: "trial_report_state", claim: "claim_trial_report", finish: "finish_trial_report", fail: "fail_trial_report", callKind: "trial_report" \}/);
    at(/rpc\(job\.finish/);
    at(/rpc\(job\.fail/);
    at(/await Promise\.allSettled\(costs\);\s*await work\.release\(\);/);
  });

  it("ends within the time the server surely gives a worker after its answer", () => {
    // A worker may be taken again until half of its 400 s have passed, so 200 s are what is certain to be left.
    const total = Number(/const WORK_MS = ([\d_]+);/.exec(source)?.[1].replaceAll("_", ""));
    assert.ok(total > 0 && total <= 190_000, `the whole work: ${total}`);
    at(/const deadline = Date\.now\(\) \+ WORK_MS;/);
    at(/signal: AbortSignal\.timeout\(Math\.max\(1, Math\.min\(CALL_TIMEOUT_MS, deadline - Date\.now\(\)\)\)\)/);
    // A correction is started only when enough of that time is left for it.
    assert.ok(MONTH_SUMMARY.correctOnlyWithinMs <= total - 60_000);
  });

  it("takes the thirtieth message, not saved yet, into the report at the end of the free messages and nowhere else", () => {
    at(/if \(trial && typeof request\.pending === "string"\)/);
    assert.ok(at(/request\.pending/) < at(/own\.length < variant\.minMessages/));
  });

  it("does not let the money ceiling take away the one report of a free person: it is made once and costs little", () => {
    at(/const stopped = trial \? false : await paidWorkStopped\(service, userId\);/);
  });

  it("logs no text of the person", () => {
    for (const line of source.split("\n").filter((l) => /console\./.test(l))) {
      assert.doesNotMatch(line, /content|messages|text|body/i, line);
    }
  });

  it("is listed with a required sign-in", () => {
    assert.match(read("../../config.toml"), /\[functions\.month-summary\]\nverify_jwt = true/);
  });
});
