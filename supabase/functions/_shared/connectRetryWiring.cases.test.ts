/**
 * Every place that asks Cloud.ru (the reply, the memory, the search in the past, the dictation, the month summary) goes through the
 * one more try after a connection that broke before any answer (03.12.2026). A new place that asks Cloud.ru with a bare fetch would
 * send the work to the reserve for a reset that a second try cures: this test names the places so that one is not forgotten.
 * Run: npx tsx --test supabase/functions/_shared/connectRetryWiring.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const PLACES: Array<[string, string]> = [
  ["the reply of the chat", "../staysee-chat/index.ts"],
  ["the reply of the chat in the route with the reserve (short versions, week)", "./cloudruFirstRoute.ts"],
  ["the memory", "./memoryV3/modelRoute.ts"],
  ["the gate of the search in the past", "./recallGate.ts"],
  ["the vectors of the search", "./embeddings.ts"],
  ["the reranker of the search", "./reranker.ts"],
  ["the dictation", "./voice/cloudruVoice.ts"],
  ["the month summary", "../month-summary/index.ts"],
];

describe("the one more try is in every place that asks Cloud.ru", () => {
  for (const [name, path] of PLACES) {
    it(name, () => {
      const source = readFileSync(new URL(path, import.meta.url), "utf8");
      assert.ok(source.includes('connectRetry.ts"'), `${path} does not import connectRetry`);
      assert.ok(/withConnectRetry\(/.test(source), `${path} does not use withConnectRetry`);
    });
  }
});
