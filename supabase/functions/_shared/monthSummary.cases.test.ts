/**
 * «Итоги месяца»: what the model is given and what of its answer reaches the person. The owner approved a trial of
 * 28.11.2026 that works this way: only the person's own messages, every quote checked word for word.
 * Run: npx tsx supabase/functions/_shared/monthSummary.cases.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildMonthRequest,
  makeMonthSummary,
  MONTH_LOOK_BACK,
  MONTH_SUMMARY,
  type OwnMessage,
  selectMessages,
  stripUnmatchedQuotes,
  TRIAL_REPORT,
  unmatchedQuotes,
} from "./monthSummary.ts";

const said = (content: string, createdAt = "2026-11-10T09:00:00Z"): OwnMessage => ({ content, createdAt });
const MESSAGES = [
  said("Я устала на работе и всё равно взяла ещё смену.", "2026-11-02T09:00:00Z"),
  said("Ёлку ставить не хочу.", "2026-11-30T22:30:00Z"),
];
const body = (inside: string) => `## Коротко о месяце\n${inside}\n\n## Что было важным\nМесяц был плотным, и про отдых речь заходила редко. `.padEnd(260, "а");

describe("what the model is given", () => {
  it("the approved rules and only the person's words, each with the day in Moscow time", () => {
    const [system, user] = buildMonthRequest(MESSAGES, true);
    assert.equal(system.role, "system");
    for (const rule of [/только сообщения самого человека/, /буква в букву/, /Не ставь диагнозов/, /Из файла/, /## Два вопроса на следующий месяц/]) {
      assert.match(system.content, rule);
    }
    assert.equal(user.role, "user");
    assert.ok(user.content.includes("за 02.11–01.12 (одна беседа)"), user.content);
    assert.ok(user.content.includes("[02.11] Я устала на работе"));
    assert.ok(user.content.includes("[01.12] Ёлку ставить не хочу."), "half past ten at night in UTC is the next day in Moscow");
    assert.doesNotMatch(user.content, /только часть/);
  });

  it("says so when only a part of the month fits", () => {
    assert.match(buildMonthRequest(MESSAGES, false)[1].content, /только часть сообщений/);
  });

  it("takes whole messages spread over the whole month when there are too many", () => {
    const many = Array.from({ length: 200 }, (_, i) => said(`${i} `.padEnd(100, "я"), new Date(Date.UTC(2026, 10, 1) + i * 3_600_000).toISOString()));
    const { chosen, all } = selectMessages(many, 5_000);
    assert.equal(all, false);
    assert.ok(chosen.reduce((n, m) => n + m.content.length, 0) <= 5_000);
    assert.ok(chosen.length >= 40, `most of the room is used: ${chosen.length}`);
    const places = chosen.map((m) => many.indexOf(m));
    assert.deepEqual(places, [...places].sort((a, b) => a - b), "in the order of time");
    assert.ok(places[0] < 10 && places.at(-1)! > 185, `from the start to the end: ${places[0]}…${places.at(-1)}`);
  });

  it("takes everything when it fits", () => {
    assert.deepEqual(selectMessages(MESSAGES, MONTH_SUMMARY.maxChars), { chosen: MESSAGES, all: true });
  });
});

describe("the report at the end of the free messages", () => {
  it("is given everything the person wrote, with its own sections and not a word about paying", async () => {
    const [system, user] = buildMonthRequest(MESSAGES, true, TRIAL_REPORT);
    for (const rule of [/только сообщения самого человека/, /буква в букву/, /Из файла/, /Не ставь диагнозов/, /Не упоминай оплату/, /## Что повторялось[\s\S]*## Что изменилось[\s\S]*## Что запомнилось/]) {
      assert.match(system.content, rule);
    }
    assert.doesNotMatch(system.content, /разбор месяца|на следующий месяц/);
    assert.match(user.content, /за всё время \(02\.11–01\.12, одна беседа\)/);
    assert.equal(TRIAL_REPORT.windowDays, null, "the whole history");
    // The owner, 29.11: also what to look at, as questions the person may ask themselves.
    assert.match(system.content, /## Что запомнилось[\s\S]*## На что обратить внимание/);
    assert.match(system.content, /2–3 открытых вопроса[\s\S]*без советов/);
    // The owner, 29.11: no dates and no greeting. The days stand before the messages only to show their order.
    assert.match(system.content, /Дат в тексте не пиши/);
    assert.match(system.content, /без приветствия/);
    assert.doesNotMatch(system.content, /с датами|ДД\.ММ|суть, дата|Пиши коротко: человек/);
    // It is waited for on the screen, so the model answers without long thinking; the month summary keeps the trial's way.
    assert.equal(TRIAL_REPORT.thinking, false);
    assert.equal(MONTH_LOOK_BACK.thinking, true);
    assert.ok(TRIAL_REPORT.minMessages <= 5);
    const text = await makeMonthSummary(MESSAGES, async () => body("«выдумано» и «Ёлку ставить не хочу»"), () => 0, TRIAL_REPORT);
    assert.match(text, /выдумано и «Ёлку ставить не хочу»/);
  });
});

describe("no dates in what the person reads (the owner, 29.11 and 01.12.2026)", () => {
  it("neither the month nor the report after the free messages asks for them", () => {
    for (const about of [MONTH_LOOK_BACK, TRIAL_REPORT]) {
      assert.match(about.system, /Дата перед сообщением нужна только тебе, чтобы видеть порядок\. Дат в тексте не пиши: ни чисел, ни названий месяцев\./);
      assert.doesNotMatch(about.system, /с датами|ДД\.ММ|суть, дата|по датам|дата в виде/);
    }
    assert.match(MONTH_LOOK_BACK.system, /## Что было важным\nДо 5 пунктов: суть и дословная цитата\./);
    assert.match(MONTH_LOOK_BACK.system, /## Что менялось\nТолько то изменение, которое видно по порядку сообщений/);
    assert.match(MONTH_LOOK_BACK.system, /## Что повторялось\nТемы, к которым человек возвращался\.\n/);
  });
});

describe("quotes", () => {
  it("a quote is the person's when it stands in one message, whatever the case, «ё» and the marks at its ends", () => {
    assert.deepEqual(unmatchedQuotes("Вы писали: «елку ставить не хочу» и «Я устала на работе…»", MESSAGES), []);
  });

  it("a changed quote and one glued from two messages are not", () => {
    const text = "«Я так устала на работе» и «взяла ещё смену. Ёлку ставить»";
    assert.deepEqual(unmatchedQuotes(text, MESSAGES), ["Я так устала на работе", "взяла ещё смену. Ёлку ставить"]);
  });

  it("an unmatched quote loses its marks, a matched one keeps them", () => {
    assert.equal(stripUnmatchedQuotes("«Ёлку ставить не хочу», а ещё «мне всё надоело».", MESSAGES), "«Ёлку ставить не хочу», а ещё мне всё надоело.");
  });
});

describe("making the summary", () => {
  it("asks once when every quote is right", async () => {
    let asked = 0;
    const text = await makeMonthSummary(MESSAGES, async () => { asked += 1; return body("«Ёлку ставить не хочу»"); });
    assert.equal(asked, 1);
    assert.match(text, /«Ёлку ставить не хочу»/);
  });

  it("asks to correct the wrong quotes once, naming them, and unmarks what is still wrong", async () => {
    const requests: Array<Array<{ role: string; content: string }>> = [];
    const text = await makeMonthSummary(MESSAGES, async (request) => {
      requests.push(request);
      return requests.length === 1 ? body("«я совсем выгорела»") : body("«всё ещё выдумано» и «взяла ещё смену»");
    });
    assert.equal(requests.length, 2);
    assert.equal(requests[1].at(-2)!.role, "assistant");
    assert.match(requests[1].at(-1)!.content, /я совсем выгорела/);
    assert.doesNotMatch(text, /«всё ещё выдумано»/);
    assert.match(text, /всё ещё выдумано и «взяла ещё смену»/);
  });

  it("keeps the first answer, unmarked, when the correction fails", async () => {
    let asked = 0;
    const text = await makeMonthSummary(MESSAGES, async () => {
      asked += 1;
      if (asked === 2) throw new Error("model_failed");
      return body("«я совсем выгорела»");
    });
    assert.match(text, /я совсем выгорела/);
    assert.doesNotMatch(text, /«/);
  });

  it("does not start a correction when the first answer already took most of the time", async () => {
    let clock = 0;
    let asked = 0;
    const text = await makeMonthSummary(MESSAGES, async () => {
      asked += 1;
      clock += MONTH_SUMMARY.correctOnlyWithinMs + 1;
      return body("«я совсем выгорела»");
    }, () => clock);
    assert.equal(asked, 1);
    assert.doesNotMatch(text, /«/);
  });

  it("refuses an answer too short to be a summary", async () => {
    await assert.rejects(makeMonthSummary(MESSAGES, async () => "Хорошо."), /summary_too_short/);
  });
});
