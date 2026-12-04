/**
 * The socket of the speech of Cloud.ru (04.12.2026): its gateway drops a connection that does not say which protocol it speaks, so the
 * reading went to the reserve every time. The connection has to name HTTP/1.1, the protocol of the handshake of webSocket.ts.
 * Run: npx tsx --test supabase/functions/_shared/voice/tlsStream.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(new URL("./tlsStream.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("openTlsStream", () => {
  it("names HTTP/1.1 when it connects, and only that: the upgrade of webSocket.ts is a request of HTTP/1.1", () => {
    assert.match(source, /connect\(\{[^}]*servername: host,\s*ALPNProtocols: \["http\/1\.1"\][^}]*\}\)/u);
    assert.doesNotMatch(source, /"h2"/u);
  });
});
