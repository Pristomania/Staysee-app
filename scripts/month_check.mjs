// Run on the server from /opt/staysee-selfhost/scripts: a month summary of a made-up conversation of the technical
// account, through the public address, as the app asks for it. PAID: one or two calls of the reply model, a few rubles.
import { assertProdTestAllowed, restJson, withTestConversation } from './lib/prod-test-env.mjs';
import { getTechnicalUserAccessToken } from './lib/prod-test-session.mjs';

const { url, serviceKey, testUserId } = assertProdTestAllowed();
const anonKey = process.env.ANON_KEY;
const token = await getTechnicalUserAccessToken({ url, serviceKey, testUserId });
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const asPerson = (bearer) => ({ apikey: anonKey, Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' });

// Made-up days of a made-up person; long enough for the work to outlive the request by more than a minute.
const THEMES = [
  'На работе опять сдвинули сроки, и я весь вечер переделывала отчёт.', 'Плохо спала: легла в два и проснулась в шесть.',
  'Гуляла в парке, стало спокойнее, давно так не было.', 'Поссорились с братом из-за дачи, до сих пор неприятно.',
  'Записалась на плавание, пока сходила только один раз.', 'Начальник похвалил за отчёт, а я не поверила, что это всерьёз.',
  'Думаю, не взять ли отпуск в феврале, но страшно оставить проект.', 'Позвонила брату сама, поговорили нормально.',
  'Опять взяла лишнюю смену, хотя обещала себе отдыхать по выходным.', 'Сегодня выспалась и целый день была в хорошем настроении.',
];
const messages = Array.from({ length: 60 }, (_, i) => `${THEMES[i % THEMES.length]} Это запись номер ${i + 1}. ${THEMES[(i * 3 + 1) % THEMES.length]} ${THEMES[(i * 7 + 2) % THEMES.length]}`);
const flat = (text) => text.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim().replace(/^[\s.…,!?]+|[\s.…,!?]+$/g, '');

await withTestConversation({ url, serviceKey, testUserId }, `month-check ${Date.now()}`, async ({ conversationId, headers }) => {
  const write = { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
  const from = Date.now() - 28 * 24 * 3600e3;
  await restJson(url, write, 'messages', {
    method: 'POST', headers: write,
    body: JSON.stringify(messages.map((content, i) => ({ conversation_id: conversationId, user_id: testUserId, sender: 'user', role: 'user', content, created_at: new Date(from + i * 11 * 3600e3).toISOString() }))),
  });
  const ask = async (action, bearer = token) => {
    const response = await fetch(`${url}/functions/v1/month-summary`, { method: 'POST', headers: asPerson(bearer), body: JSON.stringify({ conversationId, userId: testUserId, action }), signal: AbortSignal.timeout(30_000) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };

  const visitor = await ask('status', anonKey);
  check('the public key is refused', visitor.status === 401 || visitor.status === 403, `HTTP ${visitor.status}`);
  const before = await ask('status');
  check('available before the first asking', before.body?.state === 'available', `HTTP ${before.status} ${before.body?.state ?? before.body?.error}`);
  const started = Date.now();
  const first = await ask('start');
  check('the asking is answered at once', first.status === 202 && first.body?.state === 'running', `HTTP ${first.status} ${first.body?.state ?? first.body?.error}`);
  const second = await ask('start');
  check('a second asking starts nothing', second.status === 429 || second.body?.state === 'running', `HTTP ${second.status} ${second.body?.state ?? second.body?.error}`);

  let state = first.body?.state;
  while (state === 'running' && Date.now() - started < 8 * 60_000) {
    await wait(5_000);
    state = (await ask('status')).body?.state;
  }
  check('it ends by itself, then waits thirty days', state === 'wait', `${state} after ${Math.round((Date.now() - started) / 1000)} s`);

  const read = await fetch(`${url}/rest/v1/progress_entries?select=content&entry_type=eq.monthly&conversation_id=eq.${conversationId}`, { headers: asPerson(token) });
  const entries = await read.json().catch(() => []);
  const text = entries[0]?.content ?? '';
  check('the person reads one saved summary with its sections', entries.length === 1 && ['## Коротко о месяце', '## Что было важным', '## Два вопроса'].every((part) => text.includes(part)), `${entries.length} entry, ${text.length} characters`);
  const quotes = [...text.matchAll(/«([^»]{2,})»/g)].map((found) => found[1]);
  const wrong = quotes.filter((quote) => !messages.some((message) => flat(message).includes(flat(quote))));
  check('every quote stands word for word in a message', wrong.length === 0, `${quotes.length} quotes`);

  const file = await fetch(`${url}/rest/v1/rpc/export_my_conversation`, { method: 'POST', headers: asPerson(token), body: JSON.stringify({ p_conversation_id: conversationId }) });
  check('it is in the file taken before a deletion', (await file.json().catch(() => null))?.monthSummaries?.length === 1);
  const costs = await restJson(url, headers, `ai_usage_logs?select=prompt_tokens,completion_tokens&call_kind=eq.month_summary&conversation_id=eq.${conversationId}`);
  check('the calls are in the cost log', costs.length >= 1 && costs.length <= 2, `${costs.length} calls, in ${costs.reduce((n, r) => n + (r.prompt_tokens ?? 0), 0)}, out ${costs.reduce((n, r) => n + (r.completion_tokens ?? 0), 0)} tokens`);
});

// The conversation is kept for an hour like every test one; that a summary goes with it is checked in tests/db.

console.log(`${results.filter(Boolean).length} of ${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
