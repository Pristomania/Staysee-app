/**
 * Every alert to the owner reads as plain Russian first (what happened, what it means, what to do); codes and technical
 * names stand only in the last line.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { composeOwnerAlert, moscowTime } from "./ownerAlertText.ts";
import { type ProviderAlertKind, resetProviderAlertsForTests, sendProviderAlertSafely } from "./providerAlert.ts";
import { sendMemoryV3TelegramAlertSafely } from "./memoryV3/telegramAlert.ts";
import { sendMemoryV3StaleAlertSafely } from "./memoryV3/staleAlert.ts";
import { runMemoryV3HealthCheck } from "./memoryV3/healthCheck.ts";

const TIME_LINE = /^Время: \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} по Москве$/u;
/** state_write_failed, CLOUDRU_API_KEY, path=write: things for whoever repairs it. */
const CODE = /\b[a-z0-9]+_[a-z0-9_]+\b|\b[A-Z0-9]+_[A-Z0-9_]+\b|\b[a-z]+=[a-z]/u;

function assertPlain(text: string, label: string): void {
  const lines = text.split("\n");
  assert.match(lines[0], /^⚠️ StaySee: .*[а-яё]/u, `${label}: a headline in Russian`);
  for (const heading of ["Что случилось:", "Что это значит:", "Что сделать:"]) {
    const line = lines.find((candidate) => candidate.startsWith(heading));
    assert.ok(line !== undefined, `${label}: «${heading}»`);
  }
  assert.match(lines.at(-2) ?? "", TIME_LINE, `${label}: the time in Moscow`);
  assert.ok(lines.at(-1)?.startsWith("Для разбора: "), `${label}: the marks come last`);
  const words = lines.slice(0, -1).join("\n");
  assert.equal(CODE.exec(words)?.[0], undefined, `${label}: no code among the words`);
  assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(text), false, `${label}: no identifier`);
}

const mailbox = () => {
  const sent: string[] = [];
  return { sent, mailer: async (text: string) => { sent.push(text); return true; } };
};

describe("the shape of an alert", () => {
  it("shows the time of Moscow, over the change of a day and a year too", () => {
    assert.equal(moscowTime(new Date("2026-11-28T19:10:00Z")), "28.11.2026, 22:10 по Москве");
    assert.equal(moscowTime(new Date("2026-12-31T22:30:00Z")), "01.01.2027, 01:30 по Москве");
  });

  it("puts the words first and the marks last", () => {
    const text = composeOwnerAlert(
      { title: "что-то сломалось", happened: "Сломалось.", effect: "Неудобно.", action: "Починить.", marks: "code=x" },
      new Date("2026-11-28T19:10:00Z"),
    );
    assert.equal(
      text,
      "⚠️ StaySee: что-то сломалось\n\nЧто случилось: Сломалось.\nЧто это значит: Неудобно.\nЧто сделать: Починить.\n\nВремя: 28.11.2026, 22:10 по Москве\nДля разбора: code=x",
    );
  });

  it("starts a list of what happened on its own line", () => {
    const text = composeOwnerAlert(
      { title: "т", happened: "• раз\n• два", effect: "э", action: "д", marks: "м" },
      new Date("2026-11-28T19:10:00Z"),
    );
    assert.match(text, /\nЧто случилось:\n• раз\n• два\nЧто это значит: э\n/u);
  });
});

describe("every alert explains itself in Russian", () => {
  const kinds: ProviderAlertKind[] = [
    "balance_empty", "key_rejected", "search_balance_empty", "search_key_rejected",
    "search_failed", "search_switched", "memory_switched", "aux_switched", "voice_refused",
  ];

  it("the alerts about the model host and the search", async () => {
    for (const kind of kinds) {
      resetProviderAlertsForTests();
      const box = mailbox();
      assert.equal(await sendProviderAlertSafely(kind, { now: Date.parse("2026-11-28T19:10:00Z"), botToken: null, chatId: null, mailer: box.mailer }), true);
      assertPlain(box.sent[0], kind);
      assert.ok(box.sent[0].split("\n").at(-1)?.includes(kind), `${kind}: its own code among the marks`);
    }
  });

  it("the alert of the pictures promises no reserve: there is none for them", async () => {
    resetProviderAlertsForTests();
    const box = mailbox();
    await sendProviderAlertSafely("aux_switched", { now: 1, botToken: null, chatId: null, mailer: box.mailer });
    assert.match(box.sent[0], /пока Cloud\.ru не заработает/u);
    assert.doesNotMatch(box.sent[0], /OpenRouter|запасн/u);
  });

  it("the alert of the memory says the reserve on Yandex did not help either (it is sent only then since 03.12.2026), and names no foreign host", async () => {
    resetProviderAlertsForTests();
    const box = mailbox();
    await sendProviderAlertSafely("memory_switched", { now: 1, botToken: null, chatId: null, mailer: box.mailer });
    assert.match(box.sent[0], /запасной вариант на Яндексе не настроен или тоже не ответил/u);
    assert.match(box.sent[0], /пока Cloud\.ru или Яндекс не заработают/u);
    assert.doesNotMatch(box.sent[0], /OpenRouter/u);
  });

  it("the errors of the memory, every code", async () => {
    const codes: Array<["read" | "write", string]> = [
      ["read", "load_failed"], ["read", "invalid_shape"], ["read", "too_large"],
      ...[
        "invalid_source", "state_too_large", "extractor_transport_failed", "extractor_parse_invalid",
        "extractor_shape_invalid", "extractor_contract_invalid", "reconciler_request_too_large",
        "reconciler_transport_failed", "reconciler_parse_invalid", "reconciler_shape_invalid",
        "reconciler_contract_invalid", "state_conflict", "state_write_failed", "reservation_failed",
        "unknown_failure", "forced_skip",
      ].map((code): ["write", string] => ["write", code]),
    ];
    for (const [path, diagnosticCode] of codes) {
      const box = mailbox();
      await sendMemoryV3TelegramAlertSafely({
        botToken: null, chatId: null, path, diagnosticCode: diagnosticCode as never,
        reserveAlertKey: async () => true, fetchImpl: async () => ({ ok: true }), mailer: box.mailer,
      });
      assert.equal(box.sent.length, 1, diagnosticCode);
      assertPlain(box.sent[0], diagnosticCode);
      assert.ok(box.sent[0].split("\n").at(-1)?.includes(diagnosticCode), `${diagnosticCode}: the code among the marks`);
    }
  });

  it("the silent memory of one conversation", async () => {
    for (const scope of ["dialogue", "lifecycle"] as const) {
      const box = mailbox();
      await sendMemoryV3StaleAlertSafely({
        botToken: null, chatId: null,
        row: { userId: "11111111-1111-4111-8111-111111111111", conversationId: "22222222-2222-4222-8222-222222222222", scope, newMessageCount: 27 },
        fetchImpl: async () => ({ ok: true }), mailer: box.mailer,
      });
      assertPlain(box.sent[0], `stale ${scope}`);
      assert.match(box.sent[0], /27/u);
    }
  });

  it("the hourly check of the memory, both findings, with the codes explained", async () => {
    const pipeline = (succeeded: number, failed: number, failedByCode: Record<string, number>) => ({ succeeded, failed, stuck: 0, failedByCode });
    const snapshots = [
      { windowMinutes: 120, userMessages: 10, dialogue: pipeline(1, 5, { state_write_failed: 3, a_new_code: 2 }), lifecycle: pipeline(5, 0, {}) },
      { windowMinutes: 120, userMessages: 25, dialogue: pipeline(0, 0, {}), lifecycle: pipeline(5, 0, {}) },
    ];
    for (const snapshot of snapshots) {
      const sent: string[] = [];
      await runMemoryV3HealthCheck({
        loadSnapshot: async () => snapshot, reserveAlertKey: async () => true,
        sendTelegram: async (text) => { sent.push(text); }, now: () => new Date("2026-11-28T19:10:00Z"),
      });
      assert.equal(sent.length, 1);
      assertPlain(sent[0], "health");
    }
    const sent: string[] = [];
    await runMemoryV3HealthCheck({
      loadSnapshot: async () => snapshots[0], reserveAlertKey: async () => true,
      sendTelegram: async (text) => { sent.push(text); }, now: () => new Date("2026-11-28T19:10:00Z"),
    });
    assert.match(sent[0], /запись в память не удалась \(сбой базы\) — 3/u);
    assert.match(sent[0], /другая ошибка — 2/u);
    assert.match(sent[0], /state_write_failed \(3\), a_new_code \(2\)/u);
  });

  it("the test of the connection says in Russian that nothing is to be done", async () => {
    const sent: string[] = [];
    await runMemoryV3HealthCheck({
      test: true, loadSnapshot: async () => ({}), reserveAlertKey: async () => true,
      sendTelegram: async (text) => { sent.push(text); }, now: () => new Date("2026-11-28T19:10:00Z"),
    });
    assert.equal(sent[0], "✅ StaySee: проверка связи, оповещения доходят\n\nЕсли вы это читаете, сообщения об ошибках приходят. Делать ничего не нужно.\n\nВремя: 28.11.2026, 22:10 по Москве");
  });
});
