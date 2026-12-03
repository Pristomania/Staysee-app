/**
 * One more try when the connection breaks before any answer came (03.12.2026): Cloud.ru now and then resets a fresh connection
 * (about two a day in the journal, more often in a freshly started process). Without a second try the person's reply, the memory
 * or the voice went to the reserve for nothing. Only a break before an answer is tried again; an answer of any status, a timeout
 * and the caller's own stop are left alone.
 * Run: npx tsx --test supabase/functions/_shared/connectRetry.cases.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CONNECT_RETRY_PAUSE_MS, withConnectRetry } from "./connectRetry.ts";

const reset = () => new TypeError("error sending request: Connection reset by peer (os error 104)");
const ok = () => new Response("{}", { status: 200 });

function scripted(steps: Array<() => Response | Error>) {
  const calls: Array<unknown[]> = [];
  const fetchImpl = async (...args: unknown[]): Promise<Response> => {
    calls.push(args);
    const step = steps[calls.length - 1] ?? steps[steps.length - 1];
    const result = step();
    if (result instanceof Error) throw result;
    return result;
  };
  return { fetchImpl, calls };
}

describe("withConnectRetry", () => {
  it("passes a good answer through with one call and no pause", async () => {
    const { fetchImpl, calls } = scripted([ok]);
    const pauses: number[] = [];
    const send = withConnectRetry(fetchImpl, { sleep: async (ms) => void pauses.push(ms) });
    const response = await send("https://example.test/a", { method: "POST" });
    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
    assert.deepEqual(pauses, []);
  });

  it("tries once more after a break before any answer, with the same request", async () => {
    const { fetchImpl, calls } = scripted([reset, ok]);
    const pauses: number[] = [];
    const send = withConnectRetry(fetchImpl, { sleep: async (ms) => void pauses.push(ms) });
    const init = { method: "POST", body: "{}" };
    const response = await send("https://example.test/a", init);
    assert.equal(response.status, 200);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], ["https://example.test/a", init]);
    assert.deepEqual(pauses, [CONNECT_RETRY_PAUSE_MS]);
  });

  it("stops after the second break and gives the error to the caller (who then goes to the reserve)", async () => {
    const { fetchImpl, calls } = scripted([reset]);
    const send = withConnectRetry(fetchImpl, { sleep: async () => {} });
    await assert.rejects(() => send("https://example.test/a", {}), TypeError);
    assert.equal(calls.length, 2);
  });

  it("does not try again after an answer of any status: that is not a broken connection", async () => {
    for (const status of [400, 403, 429, 502]) {
      const { fetchImpl, calls } = scripted([() => new Response("no", { status })]);
      const send = withConnectRetry(fetchImpl, { sleep: async () => {} });
      const response = await send("https://example.test/a", {});
      assert.equal(response.status, status);
      assert.equal(calls.length, 1);
    }
  });

  it("does not try again after a timeout or an abort: the time is already spent", async () => {
    for (const name of ["TimeoutError", "AbortError"]) {
      const { fetchImpl, calls } = scripted([() => new DOMException("late", name)]);
      const send = withConnectRetry(fetchImpl, { sleep: async () => {} });
      await assert.rejects(() => send("https://example.test/a", {}));
      assert.equal(calls.length, 1, name);
    }
  });

  it("does not try again when the caller has already stopped the request", async () => {
    const controller = new AbortController();
    controller.abort();
    const { fetchImpl, calls } = scripted([reset]);
    const send = withConnectRetry(fetchImpl, { sleep: async () => {} });
    await assert.rejects(() => send("https://example.test/a", { signal: controller.signal }));
    assert.equal(calls.length, 1);
  });

  it("does not ask again when the caller stops the request during the pause", async () => {
    const controller = new AbortController();
    const { fetchImpl, calls } = scripted([reset, ok]);
    const send = withConnectRetry(fetchImpl, { sleep: async () => controller.abort() });
    await assert.rejects(() => send("https://example.test/a", { signal: controller.signal }));
    assert.equal(calls.length, 1);
  });

  it("works for a form sent as a body (the dictation): the same form goes again", async () => {
    const form = new FormData();
    form.append("model", "x");
    const { fetchImpl, calls } = scripted([reset, ok]);
    const send = withConnectRetry(fetchImpl, { sleep: async () => {} });
    await send("https://example.test/a", { method: "POST", body: form });
    assert.equal((calls[1][1] as { body: FormData }).body, form);
  });
});
