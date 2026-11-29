/**
 * A turn that got no reply because of a failure is given back on every plan (owner's decision of 29.11.2026).
 * The counting itself is checked on the database (tests/db, migration 126).
 * Run: npx tsx supabase/functions/_shared/giveBackTurn.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { giveBackTurn } from "./giveBackTurn.ts";

const here = dirname(fileURLToPath(import.meta.url));
const read = (path: string) => readFileSync(resolve(here, path), "utf8").replace(/\r\n/g, "\n");

describe("giving a turn back", () => {
  const client = (answer: { error: unknown } | "throws") => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    return {
      calls,
      rpc: async (name: string, args: Record<string, unknown>) => {
        calls.push([name, args]);
        if (answer === "throws") throw new Error("network");
        return { data: null, error: answer.error };
      },
    };
  };

  it("says what was taken", async () => {
    const db = client({ error: null });
    assert.equal(await giveBackTurn(db, { userId: "u", fromPack: true, pictures: 2, fileRequest: "f" }), true);
    assert.deepEqual(db.calls, [["give_back_ai_turn", { p_user_id: "u", p_from_pack: true, p_pictures: 2, p_file_request: "f" }]]);
  });

  it("asks nothing when nothing was taken", async () => {
    const db = client({ error: null });
    assert.equal(await giveBackTurn(db, { userId: "u", fromPack: null, pictures: 0, fileRequest: null }), true);
    assert.equal(db.calls.length, 0);
  });

  it("tries once more and never breaks the answer to the person", async () => {
    const refused = client({ error: { code: "X" } });
    assert.equal(await giveBackTurn(refused, { userId: "u", fromPack: false, pictures: 0, fileRequest: null }), false);
    assert.equal(refused.calls.length, 2);
    assert.equal(await giveBackTurn(client("throws"), { userId: "u", fromPack: false, pictures: 0, fileRequest: null }), false);
  });
});

describe("the chat gives back", () => {
  const chat = read("../staysee-chat/index.ts");
  const at = (pattern: RegExp) => {
    const found = pattern.exec(chat);
    assert.ok(found, `missing: ${pattern}`);
    return found.index;
  };

  it("knows from the taking whether the message came from a pack", () => {
    assert.match(read("./cost.ts"), /fromPack: payload\.from_pack === true/);
    assert.ok(at(/taken\.fromPack = reserveResult\.fromPack === true;/) > at(/userTier = reserveResult\.tier;/));
  });

  it("notes the file once it is taken and the pictures once they are described", () => {
    assert.ok(at(/taken\.pictures = usages\.length;/) < at(/if \(!described\.descriptions\) \{/));
    at(/if \(takesFile && \(await claimFileUse\(quotaServiceClient, userId, fileId, true\)\)\?\.allowed\) taken\.fileRequest = fileId \?\? null;/);
  });

  it("gives back before it answers without a reply, so that the app reads the true count", () => {
    const back = at(/const delivered = !!result\.content\?\.trim\(\) && result\.content !== CALM_ERRORS\.unavailable && result\.content !== CALM_ERRORS\.replyNotRecovered;\s*if \(!delivered\) await giveBack\(\);/);
    assert.ok(back < chat.lastIndexOf("_replyPipelineTrace: pipelineTrace"));
  });

  it("gives back when the pictures cannot be read and when anything throws", () => {
    at(/if \(!described\.descriptions\) \{[\s\S]{0,200}?await giveBack\(\);[\s\S]{0,80}?return unprocessable\("image_unreadable"/);
    at(/console\.error\("\[staysee-chat\] unexpected error:", err\);\s*await giveBack\(\);/);
  });

  it("gives a turn back once", () => {
    at(/const giveBack = async \(\) => \{\s*const turn = \{ \.\.\.taken \};\s*taken\.fromPack = null;\s*taken\.pictures = 0;\s*taken\.fileRequest = null;/);
  });

  it("the app treats «the answer did not come together» as a failure, not as a reply of Stacy", () => {
    const calm = read("../../../src/lib/ai/calmFallback.ts");
    assert.ok(calm.includes("'Сейчас ответ не собрался достаточно надёжно. Давай попробуем ещё раз с этого места.'"));
    assert.ok(read("./cost.ts").includes('"Сейчас ответ не собрался достаточно надёжно. Давай попробуем ещё раз с этого места."'));
  });
});
