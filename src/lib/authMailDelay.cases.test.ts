/**
 * The «letter will be late» notice for the screens after «register» and «forgot password» (migration 175).
 * Run: npx tsx src/lib/authMailDelay.cases.test.ts
 */
import { fetchMailDelayMinutes, mailDelayClause, mailDelayNotice } from './authMailDelay.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function same(actual: unknown, expected: unknown, msg: string): void {
  assert(actual === expected, `${msg}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
}
const answer = (data: unknown, error: unknown = null) => () => Promise.resolve({ data, error });

// The delay is said in minutes rounded up, then in hours, and never promises less than the queue needs.
const SMALL = 'Письмо придёт с небольшой задержкой — через несколько минут.';
same(mailDelayClause(1), SMALL, '1 minute');
same(mailDelayClause(5), SMALL, '5 minutes');
same(mailDelayClause(6), 'Письмо придёт с задержкой — примерно через 10 минут.', '6 minutes round up to 10');
same(mailDelayClause(31), 'Письмо придёт с задержкой — примерно через 35 минут.', '31 minutes round up to 35');
same(mailDelayClause(41), 'Письмо придёт с задержкой — примерно через 45 минут.', '41 minutes round up to 45');
same(mailDelayClause(55), 'Письмо придёт с задержкой — примерно через 55 минут.', '55 minutes');
same(mailDelayClause(56), 'Письмо придёт с задержкой — примерно через 1 час.', 'an hour is said as an hour, not as 60 minutes');
same(mailDelayClause(60), 'Письмо придёт с задержкой — примерно через 1 час.', '60 minutes');
same(mailDelayClause(61), 'Письмо придёт с задержкой — примерно через 2 часа.', '61 minutes');
same(mailDelayClause(121), 'Письмо придёт с задержкой — примерно через 3 часа.', '121 minutes');
same(mailDelayClause(179), 'Письмо придёт с задержкой — примерно через 3 часа.', '179 minutes');
const LONG = 'Письмо придёт с большой задержкой — в течение нескольких часов.';
same(mailDelayClause(180), LONG, '180 minutes');
same(mailDelayClause(1440), LONG, 'a day');

// The notice for the screen tells the time and says that asking again is not needed; nothing late means no notice.
same(mailDelayNotice(41), 'Сейчас писем много. Письмо придёт с задержкой — примерно через 45 минут. Повторять запрос не нужно — оно придёт само.', 'the whole notice');
for (const none of [0, -3, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) same(mailDelayNotice(none), '', `no notice for ${none}`);

// The minutes come from the answer of the database, and anything odd is «no delay».
same(await fetchMailDelayMinutes(answer(41)), 41, 'a normal answer');
same(await fetchMailDelayMinutes(answer(0)), 0, 'no delay');
same(await fetchMailDelayMinutes(answer(1440)), 1440, 'the longest');
for (const odd of [null, undefined, '41', 41.5, -1, 1441, {}, [41], true]) {
  same(await fetchMailDelayMinutes(answer(odd)), 0, `odd answer ${JSON.stringify(odd)}`);
}
same(await fetchMailDelayMinutes(answer(41, { message: 'permission denied' })), 0, 'an error answer');
same(await fetchMailDelayMinutes(() => Promise.reject(new Error('offline'))), 0, 'a failed request');
same(await fetchMailDelayMinutes(() => { throw new Error('boom'); }), 0, 'a call that throws');

// A question that hangs does not hold the screen back.
const started = Date.now();
same(await fetchMailDelayMinutes(() => new Promise(() => {}), 30), 0, 'a hanging question');
assert(Date.now() - started < 1000, 'the wait is bounded');

// The question asked is exactly the one the database answers for visitors.
const asked: string[] = [];
await fetchMailDelayMinutes((name) => { asked.push(name); return Promise.resolve({ data: 0, error: null }); });
same(JSON.stringify(asked), JSON.stringify(['auth_email_delay_hint']), 'the name of the question');

console.log('authMailDelay cases passed');
