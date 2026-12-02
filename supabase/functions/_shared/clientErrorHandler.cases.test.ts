/**
 * The function that receives error reports (02.12.2026): who may send, how much, what it cleans, what it answers, and when the owner is told.
 * Run: npx tsx supabase/functions/_shared/clientErrorHandler.cases.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { handleClientErrorReport, type ClientErrorDeps, type KeepResult } from "./clientErrorHandler.ts";

const UUID = "3f2b8c1e-5a47-4e0a-9d11-7c6a0b9e2f41";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const good = { kind: "js_error", message: "boom for anna@example.com", stack: "TypeError: x\n    at f (https://app.stayseeai.online/assets/index-AbC123xy.js:1:2)", route: "chat", build: "index-AbC123xy", installId: UUID, signedIn: true, online: true, effectiveType: "4g", viewport: "412x915", details: { ms: 10 } };

function setup(keepResult: KeepResult | "throws" = { stored: true, alert: false, installs: 1, reports: 1, platforms: ["android"] }) {
  const kept: Array<{ report: Record<string, unknown>; device: Record<string, unknown> }> = [];
  const told: string[] = [];
  const deps: ClientErrorDeps = {
    keep: async (report, device) => {
      kept.push({ report, device });
      if (keepResult === "throws") throw new Error("db down");
      return keepResult;
    },
    tellOwner: async (text) => { told.push(text); },
    now: () => new Date(Date.UTC(2026, 11, 2, 9, 0)),
  };
  return { deps, kept, told };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://api.invalid/functions/v1/client-error-report", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://app.stayseeai.online", "User-Agent": ANDROID, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("who may send and how much", () => {
  it("answers the preflight for the app's addresses and refuses another origin", async () => {
    const { deps } = setup();
    const ok = await handleClientErrorReport(new Request("https://x.invalid/", { method: "OPTIONS", headers: { Origin: "https://staysee.ru" } }), deps);
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get("Access-Control-Allow-Origin"), "https://staysee.ru");
    const bad = await handleClientErrorReport(post(good, { Origin: "https://evil.example" }), deps);
    assert.equal(bad.status, 403);
  });

  it("accepts only POST, and not a body over 8 KB", async () => {
    const { deps, kept } = setup();
    assert.equal((await handleClientErrorReport(new Request("https://x.invalid/", { method: "GET" }), deps)).status, 405);
    assert.equal((await handleClientErrorReport(post("x".repeat(9000)), deps)).status, 413);
    assert.equal(kept.length, 0);
  });

  it("refuses text that is not JSON and a report that is not a report", async () => {
    const { deps, kept } = setup();
    assert.equal((await handleClientErrorReport(post("not json"), deps)).status, 400);
    assert.equal((await handleClientErrorReport(post({ kind: "drop table", message: "x" }), deps)).status, 400);
    assert.equal(kept.length, 0);
  });
});

describe("what is kept", () => {
  it("keeps a cleaned report with a fingerprint and the device told by the server from the User-Agent", async () => {
    const { deps, kept } = setup();
    const response = await handleClientErrorReport(post(good), deps);
    assert.equal(response.status, 204);
    assert.equal(kept.length, 1);
    const { report, device } = kept[0];
    assert.equal(report.message, "boom for <email>");
    assert.match(String(report.fingerprint), /^e[0-9a-f]{8}$/);
    assert.equal(report.installId, UUID);
    assert.deepEqual(device, { platform: "android", browser: "chrome", device: "phone" });
  });

  it("does not trust a device the app claims for itself", async () => {
    const { deps, kept } = setup();
    await handleClientErrorReport(post({ ...good, platform: "windows", device: "desktop", userAgent: "x" }), deps);
    assert.equal((kept[0].report as Record<string, unknown>).platform, undefined);
    assert.equal(kept[0].device.platform, "android");
  });

  it("answers 204 and says nothing when the table did not take the report (a limit)", async () => {
    const { deps, told } = setup({ stored: false, reason: "device_limit" });
    assert.equal((await handleClientErrorReport(post(good), deps)).status, 204);
    assert.equal(told.length, 0);
  });

  it("answers 503 when the database is down, so that it shows in the monitoring", async () => {
    const { deps } = setup("throws");
    assert.equal((await handleClientErrorReport(post(good), deps)).status, 503);
  });
});

describe("telling the owner", () => {
  it("tells once, in plain Russian, with no personal text, when the database asks for an alert", async () => {
    const { deps, told } = setup({ stored: true, alert: true, installs: 4, reports: 6, platforms: ["android", "android", "ios"] });
    const response = await handleClientErrorReport(post({ ...good, kind: "render_error" }), deps);
    assert.equal(response.status, 204);
    assert.equal(told.length, 1);
    assert.match(told[0], /Что случилось:/);
    assert.match(told[0], /Что это значит:/);
    assert.match(told[0], /Что сделать:/);
    assert.match(told[0], /02\.12\.2026, 12:00 по Москве/);
    assert.equal(told[0].includes("anna@example.com"), false);
    assert.ok(told[0].trim().split("\n").at(-1)?.startsWith("Для разбора:"));
  });

  it("does not tell when no alert is asked, and a failed telling does not fail the report", async () => {
    const quiet = setup();
    await handleClientErrorReport(post(good), quiet.deps);
    assert.equal(quiet.told.length, 0);
    const broken = setup({ stored: true, alert: true, installs: 3, reports: 3, platforms: ["android"] });
    broken.deps.tellOwner = async () => { throw new Error("telegram down"); };
    assert.equal((await handleClientErrorReport(post(good), broken.deps)).status, 204);
  });
});
