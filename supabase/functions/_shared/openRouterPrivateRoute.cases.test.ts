import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { OPENROUTER_PRIVATE_ROUTE } from "./openRouterPrivateRoute.ts";
import { buildChatModelProviderRoute } from "./chatModelParameters.ts";

// Found on 31.10: only some model calls asked OpenRouter for a route that keeps nothing. The main reply, the
// conversation summary, the embeddings, the weekly reflection and the older memory jobs carried what a person wrote
// without it, and GPT-4o replies went to OpenAI itself in about a third of the cases. Measured the same day: the
// private route costs the same per token (GPT-4o on Azure, Sonnet on Amazon Bedrock).

const functionsDir = fileURLToPath(new URL("../", import.meta.url));

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(path));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) found.push(path);
  }
  return found;
}

const read = (relative: string) => readFileSync(join(functionsDir, relative), "utf8").split("\r\n").join("\n");

describe("the private route for model requests", () => {
  it("asks for endpoints that keep nothing and do not train", () => {
    assert.deepEqual({ ...OPENROUTER_PRIVATE_ROUTE }, { data_collection: "deny", zdr: true });
  });

  it("is on every file that sends a request to a model endpoint", () => {
    // A URL ending in /chat/completions or /embeddings inside quotes: a request, not a mention in a comment.
    const sendsRequest = /\/(chat\/completions|embeddings)[`"']/;
    const files = sourceFiles(functionsDir).filter((path) => sendsRequest.test(readFileSync(path, "utf8")));
    assert.ok(files.length >= 10, `expected to find the model callers, found ${files.length}`);
    const without = files
      .filter((path) => !/data_collection|OPENROUTER_PRIVATE_ROUTE|buildChatModelProviderRoute/.test(readFileSync(path, "utf8")))
      .map((path) => path.slice(functionsDir.length).split("\\").join("/"));
    // The long-message summary sends the request that longMessages.ts builds, and that one carries it (checked below).
    // The small model that reads a message before the search in the past is asked of Cloud.ru only (checked below): there is no OpenRouter route to carry.
    // The route of the pictures and of the short versions goes to Cloud.ru; a reserve, if set up, gets the very request its caller built (checked below).
    // The weekly reflection and the month summary are asked of Cloud.ru only (noForeignHosts.cases.test.ts).
    // The reserve on Yandex is a Russian host: it is asked with `x-data-logging-enabled: false` instead of the route of OpenRouter (checked below).
    assert.deepEqual(
      without.filter((path) => path !== "_shared/conversationSafetyTransport.ts" && path !== "_shared/longMessageSummarizer.ts" && path !== "_shared/recallGate.ts" && path !== "_shared/memoryV3/modelRoute.ts" && path !== "_shared/cloudruFirstRoute.ts" && path !== "_shared/weeklyReflection.ts" && path !== "month-summary/index.ts" && path !== "_shared/yandexRoute.ts"),
      [],
      "these files send a request without the private route",
    );
  });

  it("the memory route sends OpenRouter the very body of the adapter (with the private route it carries), never a body of its own", () => {
    const route = read("_shared/memoryV3/modelRoute.ts");
    assert.match(route, /const reserveBody = \{\s*\.\.\.body,/);
    for (const adapter of ["_shared/memoryV3/transport.ts", "_shared/memoryV3/dialogueTransport.ts", "_shared/memoryV3/lifecycleTransport.ts"]) {
      assert.match(read(adapter), /data_collection: "deny",\s*zdr: true/, adapter);
    }
  });

  it("the route of the pictures and of the short versions sends the reserve the very request of its caller (with the private route it carries), never a request of its own", () => {
    const route = read("_shared/cloudruFirstRoute.ts");
    assert.match(route, /globalThis\.fetch\.bind\(globalThis\)\)\(url, init\);/);
    assert.doesNotMatch(route, /provider:\s*\{/, "no body of its own for OpenRouter is built there");
    assert.match(read("_shared/imageDescriber.ts"), /provider: \{ allow_fallbacks: true, data_collection: "deny", zdr: true \}/);
    assert.match(read("_shared/longMessages.ts"), /data_collection: "deny", zdr: true/);
  });

  it("the small model and the reranker of the recall search go to Cloud.ru first; the reserve on OpenRouter is asked only through the private route", () => {
    const gate = read("_shared/recallGate.ts");
    assert.match(gate, /CLOUDRU_BASE_URL/);
    // the whole private route, narrowed by one host that cuts answers off (recallGate.ts): never widened
    assert.match(gate, /provider: \{ \.\.\.OPENROUTER_PRIVATE_ROUTE, ignore: \["Google"\] \}/);
    const reranker = read("_shared/reranker.ts");
    assert.match(reranker, /RERANK_URL/);
    assert.match(reranker, /provider: OPENROUTER_PRIVATE_ROUTE/);
    // every place that names the OpenRouter address in these two files sits next to the route
    assert.equal((gate.match(/OPENROUTER_BASE_URL\}\/chat\/completions/g) ?? []).length, 1);
    assert.equal((reranker.match(/OPENROUTER_RERANK_URL/g) ?? []).length, 2, "the import and the one request");
  });

  it("is on the one-time preparation of old messages for the search, which sends what people wrote (found without it on 26.11.2026)", () => {
    const script = readFileSync(new URL("../../../scripts/backfill-embeddings.mjs", import.meta.url), "utf8");
    assert.match(script, /body: JSON\.stringify\(\{ model: EMBEDDING_MODEL, input: texts, provider: \{ data_collection: "deny", zdr: true \} \}\)/);
    assert.match(script, /loadEnvFile\(join\(process\.cwd\(\), "\.env"\)\)/, "the keys are read from the folder it is started in, like the other scripts");
  });

  it("is on the long-message summary, whose request is built in another file", () => {
    assert.match(read("_shared/longMessageSummarizer.ts"), /body: JSON\.stringify\(buildLongMessageSummaryRequest\(/);
    assert.match(read("_shared/longMessages.ts"), /data_collection: "deny", zdr: true/);
  });

  it("goes only to OpenRouter in the calls that may also reach another provider", () => {
    const chat = read("staysee-chat/index.ts");
    assert.match(chat, /provider === "openrouter" \? \{ provider: buildChatModelProviderRoute\(model\) \} : \{\}/);
    for (const model of ["openai/gpt-6.1-sol", "openai/gpt-4o-2024-08-06", "anthropic/claude-sonnet-4-5"]) {
      const route = buildChatModelProviderRoute(model);
      assert.equal(route.data_collection, "deny");
      assert.equal(route.zdr, true);
    }
    const structured = read("_shared/structuredModelCall.ts");
    assert.match(structured, /input\.primaryProvider === "openrouter" \? \{ provider: OPENROUTER_PRIVATE_ROUTE \} : \{\}/);
    const embeddings = read("_shared/embeddings.ts");
    assert.match(embeddings, /baseUrl\.includes\("openrouter\.ai"\) \? \{ provider: OPENROUTER_PRIVATE_ROUTE \} : \{\}/);
  });

  it("sits in the body of each remaining request, next to the model", () => {
    for (const relative of [
      "_shared/summaryRefresh.ts",
      "_shared/userLifeMemory.ts",
      "_shared/consolidateUserLifeMemory.ts",
      "_shared/backfillMemory.ts",
    ]) {
      assert.match(read(relative), /provider: OPENROUTER_PRIVATE_ROUTE,/, relative);
    }
  });
});
