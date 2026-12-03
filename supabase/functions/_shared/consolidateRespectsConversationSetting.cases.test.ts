/**
 * The maintenance function that rebuilds the shared memory from the summaries of the conversations (consolidate-user-life-memory,
 * "recoverFromSummaries") must take summaries ONLY from conversations where the person left "memory between conversations" on:
 * a conversation where it is off must not feed the memory that follows the person into other conversations (found 04.12.2026).
 * Run: npx tsx --test supabase/functions/_shared/consolidateRespectsConversationSetting.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(new URL("../consolidate-user-life-memory/index.ts", import.meta.url), "utf8");

describe("consolidate-user-life-memory takes only conversations with shared memory on", () => {
  it("filters the summaries it recovers by the conversation setting", () => {
    const start = source.indexOf('.from("conversations")');
    assert.ok(start >= 0, "the query of the conversations is there");
    const query = source.slice(start, source.indexOf("await q;", start));
    assert.match(query, /\.eq\(\s*"cross_memory_enabled"\s*,\s*true\s*\)/, "only conversations with the setting on");
  });

  it("does not read the conversation summaries anywhere else without the setting", () => {
    const reads = [...source.matchAll(/\.from\("conversations"\)/g)];
    assert.equal(reads.length, 1, "one query of the conversations, and it is the filtered one");
  });
});
