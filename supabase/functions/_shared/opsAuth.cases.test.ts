/** Maintenance functions: only the server key or the maintenance secret opens them (security check of 29.11.2026). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { isOpsRequest } from "./opsAuth.ts";

const KEYS = { serviceKey: "server-key-of-the-database", opsSecret: "maintenance-secret" };
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const forged = `${part({ alg: "HS256", typ: "JWT" })}.${part({ role: "service_role" })}.anything`;
const request = (headers: Record<string, string>) => new Request("http://local/ops", { method: "POST", headers });

describe("who may run a maintenance function", () => {
  it("lets in the server key, as a bearer or as the api key, and the maintenance secret", () => {
    assert.equal(isOpsRequest(request({ Authorization: `Bearer ${KEYS.serviceKey}` }), KEYS), true);
    assert.equal(isOpsRequest(request({ apikey: KEYS.serviceKey }), KEYS), true);
    assert.equal(isOpsRequest(request({ "X-Backfill-Secret": KEYS.opsSecret }), KEYS), true);
  });

  it("refuses a home-made token that only says it is the server", () => {
    assert.equal(isOpsRequest(request({ Authorization: `Bearer ${forged}` }), KEYS), false);
    assert.equal(isOpsRequest(request({ apikey: forged }), KEYS), false);
    // The router reads a header with three words differently from a reader that takes everything after «Bearer».
    assert.equal(isOpsRequest(request({ Authorization: `Bearer ${forged} x` }), KEYS), false);
  });

  it("refuses everything when nothing is set up", () => {
    const nothing = { serviceKey: "", opsSecret: "" };
    assert.equal(isOpsRequest(request({}), nothing), false);
    assert.equal(isOpsRequest(request({ Authorization: "Bearer " }), nothing), false);
    assert.equal(isOpsRequest(request({ "X-Backfill-Secret": "" }), nothing), false);
    assert.equal(isOpsRequest(request({}), { serviceKey: undefined, opsSecret: undefined }), false);
  });

  it("refuses a part of the key and a longer one", () => {
    assert.equal(isOpsRequest(request({ Authorization: `Bearer ${KEYS.serviceKey.slice(0, -1)}` }), KEYS), false);
    assert.equal(isOpsRequest(request({ Authorization: `Bearer ${KEYS.serviceKey}x` }), KEYS), false);
    assert.equal(isOpsRequest(request({ "X-Backfill-Secret": `${KEYS.opsSecret}x` }), KEYS), false);
  });

  it("is the only check of both maintenance functions", () => {
    for (const name of ["backfill-conversation-summaries", "consolidate-user-life-memory"]) {
      const source = readFileSync(new URL(`../${name}/index.ts`, import.meta.url), "utf8");
      assert.ok(source.includes("isOpsRequest("), `${name} uses the check`);
      assert.equal(/payload\.role|atob\(/.test(source), false, `${name} reads no token by itself`);
    }
  });
});
