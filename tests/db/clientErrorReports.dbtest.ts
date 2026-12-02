import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { adminClient } from "./helpers.ts";

// Error reports from the person's phone or computer (migration 154): the table is closed to people and open to the service key only;
// the function that keeps a report limits one device, limits the whole day, and says when an error is worth an alert to the owner.
// Everything here is made up; the rows are removed at the end.

const hasAnon = Boolean(process.env.SUPABASE_ANON_KEY);

describe("client error reports on the real database", () => {
  let admin: SupabaseClient;
  const installs: string[] = [];

  before(() => {
    admin = adminClient();
  });

  after(async () => {
    if (installs.length > 0) await admin.from("client_error_reports").delete().in("install_id", installs);
    await admin.from("client_error_reports").delete().like("message", "db-test %");
    await admin.from("client_error_alert_windows").delete().like("fingerprint", "etest%");
  });

  const device = { platform: "android", browser: "chrome", device: "phone" };
  function install(): string {
    const id = randomUUID();
    installs.push(id);
    return id;
  }
  function report(overrides: Record<string, unknown> = {}) {
    return {
      kind: "js_error", fingerprint: "etest0001", message: "db-test boom", stack: "at f", route: "chat", build: "index-test",
      installId: install(), signedIn: false, online: true, effectiveType: "4g", viewport: "412x915", details: { ms: 5 },
      ...overrides,
    };
  }
  const keep = (r: Record<string, unknown>) => admin.rpc("report_client_error", { p_report: r, p_device: device });

  it("keeps a report and returns what happened", async () => {
    const result = await keep(report());
    assert.equal(result.error, null, result.error?.message);
    const data = result.data as { stored: boolean; alert: boolean };
    assert.equal(data.stored, true);
    assert.equal(data.alert, false);
    const rows = await admin.from("client_error_reports").select("kind, platform, browser, device, fingerprint").eq("message", "db-test boom").limit(1);
    assert.equal(rows.error, null);
    assert.deepEqual(rows.data?.[0], { kind: "js_error", platform: "android", browser: "chrome", device: "phone", fingerprint: "etest0001" });
  });

  it("refuses a kind that is not on the list", async () => {
    const result = await keep(report({ kind: "drop table" }));
    assert.notEqual(result.error, null);
  });

  it("limits one device to 30 reports an hour, and tells the rest were not kept", async () => {
    const id = install();
    let last: { stored: boolean; reason?: string } = { stored: true };
    for (let i = 0; i < 31; i += 1) {
      const result = await keep(report({ installId: id, message: `db-test flood ${i}`, fingerprint: `etest${1000 + i}` }));
      assert.equal(result.error, null, result.error?.message);
      last = result.data as { stored: boolean; reason?: string };
    }
    assert.equal(last.stored, false);
    assert.equal(last.reason, "device_limit");
  });

  it("asks for an alert when 3 different devices hit the same error within ten minutes, once an hour", async () => {
    const fp = "etest0002";
    const first = (await keep(report({ fingerprint: fp, message: "db-test spike", kind: "request_failed" }))).data as { alert: boolean };
    const second = (await keep(report({ fingerprint: fp, message: "db-test spike", kind: "request_failed" }))).data as { alert: boolean };
    assert.equal(first.alert, false);
    assert.equal(second.alert, false);
    const third = (await keep(report({ fingerprint: fp, message: "db-test spike", kind: "request_failed" }))).data as { alert: boolean; installs: number; reports: number };
    assert.equal(third.alert, true);
    assert.equal(third.installs, 3);
    const fourth = (await keep(report({ fingerprint: fp, message: "db-test spike", kind: "request_failed" }))).data as { alert: boolean };
    assert.equal(fourth.alert, false, "the same hour is told once");
  });

  it("asks for an alert at once for a blank screen from one device", async () => {
    const fp = "etest0003";
    const blank = (await keep(report({ fingerprint: fp, kind: "render_error", message: "db-test blank" }))).data as { alert: boolean };
    assert.equal(blank.alert, true);
    const again = (await keep(report({ fingerprint: fp, kind: "render_error", message: "db-test blank" }))).data as { alert: boolean };
    assert.equal(again.alert, false);
  });

  it("is closed to people: no reading the table and no calling the function with the public key", { skip: !hasAnon }, async () => {
    const publicClient = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false } });
    const read = await publicClient.from("client_error_reports").select("id").limit(1);
    assert.ok(read.error !== null || (read.data ?? []).length === 0, "the public key reads nothing");
    const call = await publicClient.rpc("report_client_error", { p_report: report(), p_device: device });
    assert.notEqual(call.error, null, "the public key cannot call the function");
  });

  it("the purge removes reports older than 30 days and keeps the new ones", async () => {
    const old = randomUUID();
    installs.push(old);
    const insert = await admin.from("client_error_reports").insert([
      { kind: "js_error", fingerprint: "etest0004", message: "db-test old", install_id: old, created_at: new Date(Date.now() - 31 * 86_400_000).toISOString() },
      { kind: "js_error", fingerprint: "etest0004", message: "db-test new", install_id: old, created_at: new Date().toISOString() },
    ]);
    assert.equal(insert.error, null, insert.error?.message);
    const purge = await admin.rpc("purge_client_error_reports");
    assert.equal(purge.error, null, purge.error?.message);
    const left = await admin.from("client_error_reports").select("message").eq("install_id", old);
    assert.deepEqual((left.data ?? []).map((r) => r.message), ["db-test new"]);
  });
});
