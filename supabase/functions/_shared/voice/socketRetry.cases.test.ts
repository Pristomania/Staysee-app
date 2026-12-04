/**
 * One more try for the socket of the speech (04.12.2026): Cloud.ru resets a fresh connection now and then, and a reading went to the reserve
 * for nothing. Only a break before any answer is tried again; an answer of any status, a timeout and a stop are not.
 * Run: npx tsx --test supabase/functions/_shared/voice/socketRetry.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { openWithOneMoreTry } from "./socketRetry.ts";
import { WebSocketError } from "./webSocket.ts";

const noWait = { sleep: async () => {} };

function opener(outcomes: Array<Error | string>) {
  let calls = 0;
  return {
    get calls() { return calls; },
    open: async () => {
      const outcome = outcomes[calls] ?? new Error("more tries than planned");
      calls += 1;
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  };
}

describe("openWithOneMoreTry", () => {
  it("opens at the first try without a second one", async () => {
    const o = opener(["socket"]);
    assert.equal(await openWithOneMoreTry(o.open, noWait), "socket");
    assert.equal(o.calls, 1);
  });

  it("tries once more after a connection that broke before any answer", async () => {
    const o = opener([new WebSocketError("no answer to the upgrade"), "socket"]);
    assert.equal(await openWithOneMoreTry(o.open, noWait), "socket");
    assert.equal(o.calls, 2);
    const reset = opener([Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }), "socket"]);
    assert.equal(await openWithOneMoreTry(reset.open, noWait), "socket");
    assert.equal(reset.calls, 2);
  });

  it("tries only once more, and hands on the second failure", async () => {
    const o = opener([new WebSocketError("no answer to the upgrade"), new Error("second")]);
    await assert.rejects(() => openWithOneMoreTry(o.open, noWait), /second/);
    assert.equal(o.calls, 2);
  });

  it("does not try again after an answer with a status (the key, the money, a refusal): that is not a broken connection", async () => {
    for (const status of [401, 402, 403, 426, 429, 503]) {
      const o = opener([new WebSocketError("upgrade refused", status), "socket"]);
      await assert.rejects(() => openWithOneMoreTry(o.open, noWait), /upgrade refused/);
      assert.equal(o.calls, 1, `status ${status}`);
    }
  });

  it("does not try again after a timeout or a stop: the time is spent", async () => {
    for (const error of [new Error("connect_timeout"), Object.assign(new Error("x"), { name: "AbortError" }), Object.assign(new Error("x"), { name: "TimeoutError" })]) {
      const o = opener([error, "socket"]);
      await assert.rejects(() => openWithOneMoreTry(o.open, noWait));
      assert.equal(o.calls, 1, error.message);
    }
    const stopped = new AbortController();
    stopped.abort();
    const o = opener([new WebSocketError("no answer to the upgrade"), "socket"]);
    await assert.rejects(() => openWithOneMoreTry(o.open, { ...noWait, signal: stopped.signal }), /no answer/);
    assert.equal(o.calls, 1);
  });

  it("waits a short pause between the two tries", async () => {
    const pauses: number[] = [];
    const o = opener([new WebSocketError("no answer to the upgrade"), "socket"]);
    await openWithOneMoreTry(o.open, { sleep: async (ms) => { pauses.push(ms); } });
    assert.deepEqual(pauses, [250]);
  });
});

describe("the function opens the speech socket with it", () => {
  const index = readFileSync(new URL("../../voice/index.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  it("opens the TLS stream and the upgrade together, so the second try is a whole new connection", () => {
    assert.match(index, /openWithOneMoreTry\(\s*async \(\) => openWebSocket\(await openTlsStream\(CLOUDRU_VOICE_HOST\), \{/);
    assert.match(index, /import \{ openWithOneMoreTry \} from "\.\.\/_shared\/voice\/socketRetry\.ts";/);
  });
});
