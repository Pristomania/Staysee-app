/** The letter about what the daily reading of the journals found (29.11.2026). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { composeSecurityHello, composeSecurityNotice, parseFindings } from "./securityNotice.ts";

const at = new Date("2026-11-30T06:00:00Z");

describe("what is accepted", () => {
  it("takes only the known findings with a sensible count", () => {
    assert.deepEqual(parseFindings({ findings: [{ code: "password_tries", count: 40 }] }), [{ code: "password_tries", count: 40 }]);
    for (const bad of [null, {}, { findings: [] }, { findings: [{ code: "text", count: 1 }] }, { findings: [{ code: "spend", count: 0 }] },
      { findings: [{ code: "spend", count: 1.5 }] }, { findings: [{ code: "spend", count: "1" }] }, { findings: "spend" }]) {
      assert.equal(parseFindings(bad), null, JSON.stringify(bad));
    }
  });

  it("carries no words from outside into the letter", () => {
    const parsed = parseFindings({ findings: [{ code: "spend", count: 2, note: "напишите на этот адрес" }] })!;
    assert.equal(composeSecurityNotice(parsed, at).includes("напишите на этот адрес"), false);
  });
});

describe("the letter", () => {
  it("says in plain words what was seen, what it means and what to do, the codes at the end", () => {
    const text = composeSecurityNotice([{ code: "password_tries", count: 40 }, { code: "ssh_login", count: 1 }], at);
    assert.ok(text.startsWith("⚠️ StaySee: проверка журналов нашла подозрительное"));
    for (const part of ["Что случилось:", "40", "пароль", "вход на сервер", "Что это значит:", "Что сделать:", "по Москве"]) {
      assert.ok(text.includes(part), part);
    }
    assert.ok(text.trim().split("\n").at(-1)!.includes("password_tries, ssh_login"));
  });

  it("has a calm message for switching the watch on", () => {
    const text = composeSecurityHello(at);
    assert.ok(text.includes("ничего плохого не произошло") && text.includes("Что сделать: Ничего делать не нужно."));
  });

  it("speaks of the missing copy by itself, not as a break-in", () => {
    const away = composeSecurityNotice([{ code: "offsite_backup", count: 1 }], at);
    assert.ok(away.startsWith("⚠️ StaySee: копия базы не ушла в Яндекс") && away.includes("Что сделать:"));
    assert.ok(composeSecurityNotice([{ code: "offsite_backup", count: 1 }, { code: "flood", count: 400 }], at).includes("не отправлена в Яндекс"));
    const text = composeSecurityNotice([{ code: "backup", count: 1 }], at);
    assert.ok(text.startsWith("⚠️ StaySee: не сделана копия базы") && text.includes("Что сделать:"));
    assert.ok(composeSecurityNotice([{ code: "backup", count: 1 }, { code: "flood", count: 400 }], at).includes("копия базы"));
  });

  it("has words for every finding", () => {
    for (const code of ["password_tries", "admin_call", "maintenance_call", "flood", "ssh_login", "keys_changed", "spend"] as const) {
      assert.ok(composeSecurityNotice([{ code, count: 3 }], at).includes("•"), code);
    }
  });

  it("is sent by a function that asks for the secret first", () => {
    const source = readFileSync(new URL("../security-notice/index.ts", import.meta.url), "utf8");
    assert.ok(source.indexOf("authorizeMemoryV3HealthRequest(") > 0);
    assert.ok(source.indexOf("authorizeMemoryV3HealthRequest(") < source.indexOf("parseFindings("));
  });
});
