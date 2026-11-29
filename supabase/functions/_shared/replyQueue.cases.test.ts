/**
 * The queue for replies at the busiest moments (owner's decision of 29.11.2026): premium first, then basic, free last.
 * The order itself lives in the database (migration 124, tests/db); here: who gets which priority, the waiting, and a
 * model host that says «too many at once».
 * Run: npx tsx supabase/functions/_shared/replyQueue.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { askAgainWhenBusy, REPLY_QUEUE, replyPriority, resolveReplyPlaces, waitForReplyPlace } from "./replyQueue.ts";

/** A database that answers the asking with the given values in turn; the last one repeats. */
function database(answers: Array<boolean | "error">) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  return {
    calls,
    client: {
      rpc: async (name: string, args: Record<string, unknown>) => {
        calls.push([name, args]);
        if (name !== "reply_place_take") return { data: null, error: null };
        const next = answers.length > 1 ? answers.shift()! : answers[0];
        return next === "error" ? { data: null, error: { code: "X" } } : { data: next, error: null };
      },
    },
  };
}
const clock = () => {
  let at = 0;
  return { now: () => at, sleep: async (ms: number) => { at += ms; }, newId: () => "11111111-1111-4111-8111-111111111111" };
};
const who = { userId: "u", priority: 2 as const, places: 14 };

describe("priority", () => {
  it("premium and accounts without limits first, basic second, free and anything unknown last", () => {
    assert.deepEqual(
      [replyPriority("premium", false), replyPriority("free", true), replyPriority("basic", false), replyPriority("free", false), replyPriority("gold" as never, false)],
      [3, 3, 2, 1, 1],
    );
  });

  it("the number of places is fourteen of Cloud.ru's twenty unless set, and never outside them", () => {
    assert.deepEqual([resolveReplyPlaces(undefined), resolveReplyPlaces("8"), resolveReplyPlaces("0"), resolveReplyPlaces("100"), resolveReplyPlaces("abc")], [14, 8, 14, 14, 14]);
  });
});

describe("waiting for a place", () => {
  it("goes at once when there is one, and gives it back once", async () => {
    const db = database([true]);
    const place = await waitForReplyPlace(db.client, who, clock());
    assert.equal(place.state, "taken");
    assert.deepEqual(db.calls[0], ["reply_place_take", { p_ticket: "11111111-1111-4111-8111-111111111111", p_user_id: "u", p_priority: 2, p_capacity: 14 }]);
    if (place.state === "taken") { await place.leave(); await place.leave(); }
    assert.equal(db.calls.filter(([name]) => name === "reply_place_leave").length, 1);
  });

  it("asks again under the same ticket until it is its turn", async () => {
    const db = database([false, false, true]);
    const time = clock();
    const place = await waitForReplyPlace(db.client, who, time);
    assert.equal(place.state, "taken");
    assert.equal(db.calls.length, 3);
    assert.equal(new Set(db.calls.map(([, args]) => args.p_ticket)).size, 1);
    assert.equal(time.now(), 2 * REPLY_QUEUE.askEveryMs);
  });

  it("gives up after the longest wait and leaves the queue", async () => {
    const db = database([false]);
    const time = clock();
    const place = await waitForReplyPlace(db.client, who, time);
    assert.equal(place.state, "busy");
    assert.ok(time.now() >= REPLY_QUEUE.maxWaitMs && time.now() < REPLY_QUEUE.maxWaitMs + 2 * REPLY_QUEUE.askEveryMs);
    assert.equal(db.calls.at(-1)![0], "reply_place_leave");
  });

  it("a queue that cannot be asked holds nobody back", async () => {
    assert.equal((await waitForReplyPlace(database(["error"]).client, who, clock())).state, "unavailable");
    const throwing = { rpc: async () => { throw new Error("network"); } };
    assert.equal((await waitForReplyPlace(throwing, who, clock())).state, "unavailable");
  });
});

describe("a host with too many requests at once", () => {
  const answers = (...statuses: number[]) => {
    let calls = 0;
    return { calls: () => calls, ask: async () => new Response("{}", { status: statuses[Math.min(calls++, statuses.length - 1)] }) };
  };

  it("is asked again after a pause, twice at most", async () => {
    const pauses: number[] = [];
    const sleep = async (ms: number) => { pauses.push(ms); };
    const recovered = answers(429, 200);
    assert.equal((await askAgainWhenBusy(recovered.ask, sleep)).status, 200);
    assert.deepEqual(pauses, [REPLY_QUEUE.busyPausesMs[0]]);
    const stuck = answers(429);
    assert.equal((await askAgainWhenBusy(stuck.ask, sleep)).status, 429);
    assert.equal(stuck.calls(), 1 + REPLY_QUEUE.busyPausesMs.length);
  });

  it("anything else is not asked again", async () => {
    for (const status of [200, 400, 402, 500]) {
      const host = answers(status);
      assert.equal((await askAgainWhenBusy(host.ask, async () => {})).status, status);
      assert.equal(host.calls(), 1);
    }
  });
});

describe("the chat's use of it", () => {
  const chat = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../staysee-chat/index.ts"), "utf8").replace(/\r\n/g, "\n");
  const at = (pattern: RegExp) => {
    const found = pattern.exec(chat);
    assert.ok(found, `missing: ${pattern}`);
    return found.index;
  };

  it("takes its place before the message is counted and before any paid work, with the priority of the plan", () => {
    const place = at(/await waitForReplyPlace\(makeServiceClient\(\), \{ userId, priority: replyPriority\(userTier, unlimited\)/);
    assert.ok(place < at(/reserveAiRequest\(quotaServiceClient, userId, conversationId\)/), "a refused turn costs the person nothing");
    assert.ok(place < at(/if \(hasImages\) \{/));
    assert.ok(place > at(/claimPaidWork\(makeServiceClient\(\), userId, "chat"/));
    at(/place\.state === "busy"[\s\S]{0,200}?CALM_ERRORS\.queueFull[\s\S]{0,120}?status: 429/);
  });

  it("says in the journal when the queue could not be asked: it holds nobody back, so it must not fail silently", () => {
    at(/place\.state === "unavailable"\) console\.error\("\[staysee-chat\] reply queue unavailable"\)/);
  });

  it("gives the place back as soon as the reply has come, and also when the turn fails", () => {
    const freed = at(/await replyPlace\?\.leave\(\);\n\s*result = \{/);
    assert.ok(freed > at(/await runReplyRecoveryRoutes\(/));
    at(/finally \{[\s\S]{0,400}?replyPlace\?\.leave\(\)/);
  });

  it("asks a busy Cloud.ru again before giving the turn to the reserve model", () => {
    at(/res = await askAgainWhenBusy\(\(\) => fetch\(`\$\{config\.baseUrl\}\/chat\/completions`/);
  });
});
