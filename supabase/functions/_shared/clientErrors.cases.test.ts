/**
 * Error reports from the person's phone or computer (02.12.2026): what is cleaned out of them, how the device is told, how the same
 * error is recognised, what the owner reads when many people hit one.
 * Run: npx tsx supabase/functions/_shared/clientErrors.cases.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  alertPartsForSpike,
  fingerprintOf,
  parseUserAgent,
  sanitizeText,
  validateClientErrorReport,
} from "./clientErrors.ts";

const UUID = "3f2b8c1e-5a47-4e0a-9d11-7c6a0b9e2f41";

describe("sanitizeText: nothing of a person stays in a report", () => {
  it("masks e-mail addresses, tokens, ids, long hex strings and long numbers", () => {
    const dirty =
      "failed for anna@example.com token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123 user " + UUID +
      " key 0123456789abcdef0123456789abcdef phone 79991234567";
    const clean = sanitizeText(dirty, 400);
    for (const secret of ["anna@example.com", "eyJhbGci", UUID, "0123456789abcdef0123456789abcdef", "79991234567"]) {
      assert.equal(clean.includes(secret), false, `${secret} must be gone: ${clean}`);
    }
    assert.match(clean, /<email>/);
    assert.match(clean, /<token>/);
    assert.match(clean, /<id>/);
  });

  it("drops the query and hash of an address, collapses spaces and cuts to the length", () => {
    assert.equal(sanitizeText("GET https://app.stayseeai.online/supabase/rest/v1/messages?select=content&id=eq.5#x failed", 200), "GET https://app.stayseeai.online/supabase/rest/v1/messages failed");
    assert.equal(sanitizeText("a   b\n\tc", 50), "a b c");
    assert.equal(sanitizeText("x".repeat(500), 100).length, 100);
    assert.equal(sanitizeText(undefined, 10), "");
    assert.equal(sanitizeText({ a: 1 }, 10), "");
  });
});

describe("parseUserAgent", () => {
  const cases: Array<[string, string, { platform: string; browser: string; device: string }]> = [
    ["Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36", "android chrome", { platform: "android", browser: "chrome", device: "phone" }],
    ["Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36", "samsung browser", { platform: "android", browser: "samsung", device: "phone" }],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1", "iphone safari", { platform: "ios", browser: "safari", device: "phone" }],
    ["Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1", "ipad", { platform: "ios", browser: "safari", device: "tablet" }],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 YaBrowser/24.10.0 Safari/537.36", "yandex browser", { platform: "windows", browser: "yandex", device: "desktop" }],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15", "mac safari", { platform: "macos", browser: "safari", device: "desktop" }],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0", "firefox", { platform: "windows", browser: "firefox", device: "desktop" }],
    ["Mozilla/5.0 (Linux; Android 12; Pixel 6 Build/SD1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/110.0.0.0 Mobile Safari/537.36", "android webview", { platform: "android", browser: "webview", device: "phone" }],
  ];
  for (const [ua, name, expected] of cases) {
    it(name, () => assert.deepEqual(parseUserAgent(ua), expected));
  }
  it("is calm about nothing and about nonsense", () => {
    assert.deepEqual(parseUserAgent(null), { platform: "other", browser: "other", device: "desktop" });
    assert.deepEqual(parseUserAgent("curl/8.0"), { platform: "other", browser: "other", device: "desktop" });
  });
});

describe("fingerprintOf: one error is one fingerprint", () => {
  it("does not change with numbers, hashed file names or the query", () => {
    const a = fingerprintOf("js_error", "Cannot read properties of undefined (reading 'x') at 123", "TypeError: boom\n    at f (https://app.stayseeai.online/assets/index-AbC123xy.js:10:2345)");
    const b = fingerprintOf("js_error", "Cannot read properties of undefined (reading 'x') at 987", "TypeError: boom\n    at f (https://app.stayseeai.online/assets/index-ZZzz99qq.js:77:12)");
    assert.equal(a, b);
    assert.match(a, /^e[0-9a-f]{8}$/);
  });

  it("differs for another kind or another message", () => {
    assert.notEqual(fingerprintOf("js_error", "one", ""), fingerprintOf("js_error", "two", ""));
    assert.notEqual(fingerprintOf("js_error", "one", ""), fingerprintOf("render_error", "one", ""));
  });
});

describe("validateClientErrorReport", () => {
  const good = {
    kind: "js_error", message: "boom", stack: "at f", route: "chat", build: "index-AbC123", installId: UUID, signedIn: true,
    online: true, effectiveType: "4g", viewport: "412x915", details: { ms: 1234, path: "/supabase/rest/v1/x" },
  };

  it("takes a good report and cleans every field", () => {
    const clean = validateClientErrorReport({ ...good, message: "mail anna@example.com", route: "chat" });
    assert.ok(clean);
    assert.equal(clean!.message, "mail <email>");
    assert.equal(clean!.installId, UUID);
    assert.equal(clean!.details.ms, 1234);
  });

  it("refuses what is not an object, an unknown kind, and a report with no words", () => {
    assert.equal(validateClientErrorReport(null), null);
    assert.equal(validateClientErrorReport("x"), null);
    assert.equal(validateClientErrorReport({ ...good, kind: "drop table" }), null);
    assert.equal(validateClientErrorReport({ ...good, message: "" }), null);
  });

  it("drops fields that are not what they should be, instead of keeping them", () => {
    const clean = validateClientErrorReport({ ...good, installId: "not-a-uuid", route: "chat?x=1 anna@x.ru", viewport: "wide", effectiveType: "warp", build: "<script>" });
    assert.ok(clean);
    assert.equal(clean!.installId, null);
    assert.equal(clean!.route, "");
    assert.equal(clean!.viewport, "");
    assert.equal(clean!.effectiveType, null);
    assert.equal(clean!.build, "");
  });

  it("keeps details small: only short keys, numbers, booleans and short cleaned text", () => {
    const clean = validateClientErrorReport({ ...good, details: { ok: true, n: 5, "bad key!": 1, nested: { a: 1 }, email: "a@b.cc", long: "y".repeat(500) } });
    assert.ok(clean);
    assert.deepEqual(Object.keys(clean!.details).sort(), ["email", "long", "n", "ok"]);
    assert.equal(clean!.details.email, "<email>");
    assert.ok(String(clean!.details.long).length <= 120);
  });
});

describe("alertPartsForSpike: what the owner reads", () => {
  it("is plain Russian, names the count and the devices, and carries no personal text", () => {
    const parts = alertPartsForSpike({
      kind: "render_error", message: "Cannot read properties of undefined", route: "chat", installs: 4, reports: 9,
      platforms: ["android", "android", "ios", "windows"], build: "index-AbC123",
    });
    assert.match(parts.title, /[а-я]/i);
    assert.match(parts.happened, /ошибк/i);
    assert.match(parts.happened, /4/);
    assert.match(parts.effect, /бел/i);
    assert.match(parts.action, /разработчик/);
    assert.match(parts.marks, /render_error/);
    assert.match(parts.marks, /index-AbC123/);
    assert.match(parts.happened, /android/i);
  });

  it("says something different for a slow start than for a blank screen", () => {
    const slow = alertPartsForSpike({ kind: "startup_slow", message: "no ready in 15 s", route: "", installs: 3, reports: 3, platforms: ["android"], build: "x" });
    const blank = alertPartsForSpike({ kind: "render_error", message: "m", route: "", installs: 3, reports: 3, platforms: ["android"], build: "x" });
    assert.notEqual(slow.effect, blank.effect);
  });
});
