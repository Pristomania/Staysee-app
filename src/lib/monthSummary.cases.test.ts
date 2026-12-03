/**
 * «Итоги месяца» on the screen: what the server's answer means, what the person is told, how the text is shown and that
 * it is in the file taken before a deletion.
 * Run: npx tsx src/lib/monthSummary.cases.test.ts
 */
import { conversationsFileText, parseConversationExport } from './conversationDownload';
import { FEATURE_UNAVAILABLE_TEXT, NOT_IN_PLAN_TEXT } from './featureUnavailable';
import { monthNote, parseMonthAnswer, summaryBlocks } from './monthSummaryView';
import { freeIsOver, isLastFreeMessage, showsTrialReport } from './trialReportView';

// No Node types in the app's check: the two helpers these cases need.
function assert(condition: unknown, message = 'assertion failed'): asserts condition {
  if (!condition) throw new Error(message);
}
function same(actual: unknown, expected: unknown, message = ''): void {
  assert(JSON.stringify(actual) === JSON.stringify(expected), `${message} got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`);
}

same(parseMonthAnswer(200, { state: 'available' }), { state: 'available' });
same(parseMonthAnswer(202, { state: 'running' }), { state: 'running' });
same(parseMonthAnswer(200, { state: 'wait', nextAt: '2026-12-30T10:00:00Z' }), { state: 'wait', nextAt: '2026-12-30T10:00:00Z' });
same(parseMonthAnswer(200, { state: 'too_little', needed: 10 }), { state: 'too_little', needed: 10 });
for (const [status, body] of [[429, { error: 'rate_limit' }], [403, { error: 'forbidden' }], [404, {}], [200, {}], [200, { state: 'claimed' }], [200, { state: 'wait' }], [200, null]] as const) {
  same(parseMonthAnswer(status, body), { state: 'refused' }, `${status} ${JSON.stringify(body)}`);
}
// A trouble of the server is «not available now»; a refusal by the plan is an offer to go up (03.12.2026).
for (const [status, body] of [[503, { error: 'unavailable' }], [500, { error: 'internal' }], [502, {}], [504, null]] as const) {
  same(parseMonthAnswer(status, body), { state: 'unavailable' }, `${status} ${JSON.stringify(body)}`);
}
same(parseMonthAnswer(403, { error: 'not_in_plan' }), { state: 'not_in_plan' });

const button = (answer: Parameters<typeof monthNote>[0]) => monthNote(answer, 'Europe/Moscow');
same(button({ state: 'available' }), { canStart: true, text: null });
same(button({ state: 'running' }).canStart, false);
assert(/экран можно закрыть/.test(button({ state: 'running' }).text ?? ''));
same(button({ state: 'wait', nextAt: '2026-12-30T22:30:00Z' }), { canStart: false, text: 'Следующие итоги можно сделать с 31 декабря.' });
assert(/хотя бы 10 ваших сообщений/.test(button({ state: 'too_little', needed: 10 }).text ?? ''));
same(button({ state: 'failed' }), { canStart: true, text: FEATURE_UNAVAILABLE_TEXT });
same(button({ state: 'unavailable' }), { canStart: true, text: FEATURE_UNAVAILABLE_TEXT });
same(button({ state: 'not_in_plan' }), { canStart: false, text: NOT_IN_PLAN_TEXT, upgrade: true });
same(button({ state: 'too_many' }), { canStart: false, text: 'Сегодня сделать итоги больше не получится. Попробуйте завтра.' });
same(button({ state: 'refused' }), { canStart: true, text: 'Сейчас не получается. Попробуйте позже.' });

same(summaryBlocks('## Коротко о месяце\n\nБыл **плотный** месяц.\n- Работа: «взяла смену» 02.11\n* Сон\n'), [
  { kind: 'heading', parts: [{ text: 'Коротко о месяце', bold: false }] },
  { kind: 'text', parts: [{ text: 'Был ', bold: false }, { text: 'плотный', bold: true }, { text: ' месяц.', bold: false }] },
  { kind: 'item', parts: [{ text: 'Работа: «взяла смену» 02.11', bold: false }] },
  { kind: 'item', parts: [{ text: 'Сон', bold: false }] },
]);
same(summaryBlocks('### Подзаголовок')[0].kind, 'heading');

const taken = { title: 'Работа', messages: [], facts: [], sharedFacts: [] };
const withSummary = parseConversationExport({ ...taken, monthSummaries: [{ content: '## Коротко о месяце\nтекст', createdAt: '2026-11-30T10:00:00Z' }] });
assert(withSummary);
const file = conversationsFileText([withSummary], { now: new Date('2026-12-01T10:00:00Z'), timeZone: 'Europe/Moscow' });
assert(file.includes('──── Итоги месяца, 30.11.2026'), file);
assert(file.includes('Коротко о месяце\r\nтекст') && !file.includes('##'), 'without the marks of headings');
const withNone = parseConversationExport(taken);
assert(withNone && !conversationsFileText([withNone]).includes('Итоги месяца'));
same(parseConversationExport({ ...taken, monthSummaries: [{ content: 1 }] }), null, 'a broken answer is not a file');

// «Твои итоги и открытия»: when the free messages are out, and only then.
same(parseMonthAnswer(200, { state: 'done' }), { state: 'done' });
same(parseMonthAnswer(200, { state: 'not_due' }), { state: 'not_due' });
const spent = { unlimited: false, available: 0, renewalDisabled: false };
same(showsTrialReport('free', spent), true);
same(showsTrialReport('free', { ...spent, available: 1 }), false, 'a message is left');
same(showsTrialReport('free', { ...spent, unlimited: true }), false);
same(showsTrialReport('free', { ...spent, renewalDisabled: true }), false, 'a person who has bought something');
same(showsTrialReport('basic', spent), false);
same(showsTrialReport('free', null), false);
// From the moment the last free message is sent: the arrow closes before the reply has come.
const one = { unlimited: false, available: 1, renewalDisabled: false };
same(isLastFreeMessage('free', one), true);
same(isLastFreeMessage('free', { ...one, available: 2 }), false);
same(isLastFreeMessage('basic', one), false);
same(isLastFreeMessage('free', { ...one, unlimited: true }), false);
same(freeIsOver('free', one, true), true, 'sent, the counter not read again yet');
same(freeIsOver('free', one, false), false);
same(freeIsOver('free', spent, false), true);
same(freeIsOver('basic', one, true), false, 'paid meanwhile: open again');
same(freeIsOver('free', null, true), false);

const trial = parseConversationExport({ ...taken, trialReports: [{ content: '## Что повторялось\nтекст', createdAt: '2026-11-29T10:00:00Z' }] });
assert(trial);
const trialFile = conversationsFileText([trial], { timeZone: 'Europe/Moscow' });
assert(trialFile.includes('──── Твои итоги и открытия, 29.11.2026') && !trialFile.includes('##'), trialFile);

console.log('monthSummary.cases.test.ts OK');
