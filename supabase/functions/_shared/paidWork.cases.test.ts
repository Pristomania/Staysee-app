/** One person's paid work cannot be started in a pile (security check of 29.11.2026). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { claimOwnerReport, claimPaidWork, fileClaimId, paidWorkStopped, REFLECTION_LIMITS, reflectionAllowed } from "./paidWork.ts";

const USER = "1a2b3c4d-1111-4222-8333-444455556666";
const SLOT = "2b3c4d5e-1111-4222-8333-444455556666";
const REQUEST = "3c4d5e6f-1111-4222-8333-444455556666";

function database(answers: Record<string, { data?: unknown; error?: unknown }>) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  return {
    calls,
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push([name, args]);
      return { data: null, error: null, ...answers[name] };
    },
  };
}

describe("one turn at a time", () => {
  it("takes a slot and gives it back once", async () => {
    const db = database({ claim_paid_work_slot: { data: SLOT } });
    const work = await claimPaidWork(db, USER, "chat");
    assert.equal(work.state, "taken");
    assert.deepEqual(db.calls[0], ["claim_paid_work_slot", { p_user_id: USER, p_kind: "chat", p_max: 2, p_ttl_seconds: 200 }]);
    if (work.state !== "taken") return;
    await work.release();
    await work.release();
    assert.deepEqual(db.calls.slice(1), [["release_paid_work_slot", { p_slot_id: SLOT }]]);
  });

  it("says busy when the person already has as much running as is allowed", async () => {
    assert.equal((await claimPaidWork(database({}), USER, "dictation")).state, "busy");
  });

  it("says unavailable, never yes, when the database does not answer", async () => {
    assert.equal((await claimPaidWork(database({ claim_paid_work_slot: { error: { code: "x" } } }), USER, "chat")).state, "unavailable");
    const broken = { rpc: async () => { throw new Error("down"); } };
    assert.equal((await claimPaidWork(broken, USER, "reflection")).state, "unavailable");
  });

  it("a failed release is not an error for the person", async () => {
    let first = true;
    const db = { rpc: async () => { if (first) { first = false; return { data: SLOT, error: null }; } throw new Error("down"); } };
    const work = await claimPaidWork(db, USER, "chat");
    assert.equal(work.state, "taken");
    if (work.state === "taken") await work.release();
  });
});

describe("places and money", () => {
  it("gives dictating, reading and files one place, and an account without limits one more", async () => {
    const db = database({});
    for (const kind of ["dictation", "speech", "attachment"] as const) await claimPaidWork(db, USER, kind);
    await claimPaidWork(db, USER, "chat", { unlimited: true });
    assert.deepEqual(db.calls.map(([, args]) => [args.p_kind, args.p_max]), [["dictation", 1], ["speech", 1], ["attachment", 1], ["chat", 3]]);
  });

  it("asks the database whether money stops the person, and says «unknown» when it cannot", async () => {
    assert.equal(await paidWorkStopped(database({ paid_work_stopped: { data: true } }), USER), true);
    assert.equal(await paidWorkStopped(database({ paid_work_stopped: { data: false } }), USER), false);
    assert.equal(await paidWorkStopped(database({ paid_work_stopped: { error: {} } }), USER), null);
    assert.equal(await paidWorkStopped(database({}), USER), null);
  });
});

describe("the file of a message", () => {
  it("is the same for the same text sent again, and another for another text", async () => {
    const one = await fileClaimId(USER, REQUEST, "первый файл");
    assert.match(one, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.equal(await fileClaimId(USER, REQUEST, "первый файл"), one);
    assert.notEqual(await fileClaimId(USER, REQUEST, "второй файл"), one);
    assert.notEqual(await fileClaimId(USER, "other", "первый файл"), one);
  });
});

describe("«Сообщить в поддержку»", () => {
  it("goes out when the database gives the turn, is «already sent» inside the window, and not when there are too many", async () => {
    for (const answer of ["send", "already", "too_many"] as const) {
      assert.equal(await claimOwnerReport(database({ claim_person_alert: { data: answer } }), USER), answer);
    }
    assert.equal(await claimOwnerReport(database({ claim_person_alert: { error: {} } }), USER), "too_many");
  });
});

describe("the weekly look back", () => {
  const rows = (conversation: number, person: number) => ({
    from: () => {
      const filters: string[] = [];
      const query = {
        select: () => query,
        eq: (column: string) => { filters.push(column); return query; },
        gte: () => Promise.resolve({ count: filters.includes("conversation_id") ? conversation : person, error: null }),
      };
      return query;
    },
  });

  it("may be asked a few times a day, not in a loop", async () => {
    assert.equal(await reflectionAllowed(rows(0, 0), USER, REQUEST), true);
    assert.equal(await reflectionAllowed(rows(REFLECTION_LIMITS.perConversationPerDay, 0), USER, REQUEST), false);
    assert.equal(await reflectionAllowed(rows(0, REFLECTION_LIMITS.perPersonPerDay), USER, REQUEST), false);
  });

  it("is refused when the count cannot be read", async () => {
    const broken = { from: () => { throw new Error("down"); } };
    assert.equal(await reflectionAllowed(broken, USER, REQUEST), false);
  });
});

describe("the wiring", () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  it("the chat takes the slot and asks about money before any paid work, and gives the slot back", () => {
    const chat = source("../staysee-chat/index.ts");
    const claim = chat.indexOf('claimPaidWork(makeServiceClient(), userId, "chat", { unlimited })');
    const money = chat.indexOf("paidWorkStopped(makeServiceClient(), userId)");
    for (const at of [claim, money]) {
      assert.ok(at > 0 && at < chat.indexOf("describeImages(") && at < chat.indexOf("reserveAiRequest(quotaServiceClient"));
    }
    // The places are given back only after what the turn spent is written, also when the person left before the reply.
    const end = chat.slice(chat.lastIndexOf("} finally {"));
    assert.ok(end.includes("[paidWork, attachmentWork]") && end.includes("Promise.allSettled(costsBeingWritten)") && end.includes("place.release()"));
  });

  it("a turn with a file or pictures takes its own place before anything about them", () => {
    const chat = source("../staysee-chat/index.ts");
    const place = chat.indexOf('claimPaidWork(makeServiceClient(), userId, "attachment")');
    assert.ok(place > 0 && place < chat.indexOf("claimFileUse(makeServiceClient()") && place < chat.indexOf("describeImages("));
  });

  it("the cost of a reply is written also when the person left before it came", () => {
    const chat = source("../staysee-chat/index.ts");
    const written = chat.indexOf("if (usageLogRow) writeCost(logOpenRouterUsage(");
    assert.ok(written > 0 && written < chat.indexOf("const clientConnected = !req.signal.aborted;"), "before the question whether the person is still there");
    assert.equal([...chat.matchAll(/, usageLogRow\)/g)].length, 1, "written once");
  });

  it("the weekly look back gives its place back after its cost is written", () => {
    assert.ok(source("../weekly-reflection/index.ts").includes("Promise.allSettled([costWritten]).then(() => held.release())"));
  });

  it("the app request cannot choose the model", () => {
    const chat = source("../staysee-chat/index.ts");
    assert.equal(/reqModel|reqProvider/.test(chat), false);
  });

  it("the voice and the weekly look back take a slot and ask about money too", () => {
    const voice = source("../voice/index.ts");
    assert.ok(voice.includes("claimPaidWork(makeServiceClient(), userId, kind, { unlimited })") && voice.includes("paidWorkStopped("));
    const weekly = source("../weekly-reflection/index.ts");
    assert.ok(weekly.includes('"reflection", {') && weekly.includes("paidWorkStopped(") && weekly.includes("reflectionAllowed("));
  });
});
