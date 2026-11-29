// Run on the server from /opt/staysee-selfhost/scripts: the report at the end of the free messages, for the technical
// account made free and out of messages for the length of the check, then put back as it was. PAID: one or two calls of
// the reply model, a few rubles.
import { assertProdTestAllowed, restJson, withTestConversation } from './lib/prod-test-env.mjs';
import { getTechnicalUserAccessToken } from './lib/prod-test-session.mjs';

const { url, serviceKey, testUserId } = assertProdTestAllowed();
const anonKey = process.env.ANON_KEY;
const token = await getTechnicalUserAccessToken({ url, serviceKey, testUserId });
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const asPerson = { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const asServer = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' };

const THEMES = [
  'На работе опять сдвинули сроки, и я весь вечер переделывала отчёт.', 'Плохо спала: легла в два и проснулась в шесть.',
  'Гуляла в парке, стало спокойнее, давно так не было.', 'Поссорились с братом из-за дачи, до сих пор неприятно.',
  'Позвонила брату сама, поговорили нормально.', 'Сегодня выспалась и целый день была в хорошем настроении.',
];
const messages = Array.from({ length: 30 }, (_, i) => `${THEMES[i % THEMES.length]} ${THEMES[(i * 5 + 1) % THEMES.length]}`);
const flat = (text) => text.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim().replace(/^[\s.…,!?]+|[\s.…,!?]+$/g, '');

const FIELDS = ['tier', 'unlimited_usage', 'access_source', 'is_suspended', 'first_real_purchase_at', 'period_requests_used', 'period_started_at', 'last_request_at', 'paid_access_until'];
const row = (await restJson(url, asServer, `user_usage_tiers?select=${FIELDS.join(',')}&user_id=eq.${testUserId}`))[0];
if (!row) throw new Error('no tier row of the technical account');
const setTier = (values) => restJson(url, asServer, `user_usage_tiers?user_id=eq.${testUserId}`, { method: 'PATCH', headers: { ...asServer, Prefer: 'return=minimal' }, body: JSON.stringify(values) });

try {
  await withTestConversation({ url, serviceKey, testUserId }, `trial-check ${Date.now()}`, async ({ conversationId, headers }) => {
    const write = { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
    const from = Date.now() - 9 * 24 * 3600e3;
    await restJson(url, write, 'messages', {
      method: 'POST', headers: write,
      body: JSON.stringify(messages.map((content, i) => ({ conversation_id: conversationId, user_id: testUserId, sender: 'user', role: 'user', content, created_at: new Date(from + i * 6 * 3600e3).toISOString() }))),
    });
    const now = new Date().toISOString();
    await setTier({ tier: 'free', unlimited_usage: false, access_source: 'manual', is_suspended: false, first_real_purchase_at: null, period_requests_used: 30, period_started_at: now, last_request_at: now, paid_access_until: null });
    const ask = async (action) => {
      const response = await fetch(`${url}/functions/v1/month-summary`, { method: 'POST', headers: asPerson, body: JSON.stringify({ conversationId, userId: testUserId, action, kind: 'trial' }), signal: AbortSignal.timeout(30_000) });
      return { status: response.status, body: await response.json().catch(() => null) };
    };
    const before = await ask('status');
    check('due when the free messages are out', before.body?.state === 'available', `HTTP ${before.status} ${before.body?.state ?? before.body?.error}`);
    const started = Date.now();
    const first = await ask('start');
    check('the asking is answered at once', first.status === 202 && first.body?.state === 'running', `HTTP ${first.status} ${first.body?.state ?? first.body?.error}`);
    let state = first.body?.state;
    while (state === 'running' && Date.now() - started < 8 * 60_000) {
      await wait(4_000);
      state = (await ask('status')).body?.state;
    }
    check('it is made', state === 'done', `${state} after ${Math.round((Date.now() - started) / 1000)} s`);
    const again = await ask('start');
    check('a second asking makes nothing', again.body?.state === 'done', `${again.body?.state ?? again.body?.error}`);
    const read = await fetch(`${url}/rest/v1/progress_entries?select=content&entry_type=eq.trial&conversation_id=eq.${conversationId}`, { headers: asPerson });
    const entries = await read.json().catch(() => []);
    const text = entries[0]?.content ?? '';
    check('the free person reads one report with its sections', entries.length === 1 && ['## Что повторялось', '## Что изменилось', '## Что запомнилось', '## На что обратить внимание'].every((part) => text.includes(part)), `${entries.length} entry, ${text.length} characters`);
    check('not a word about paying', !/оплат|тариф|платн|подписк|₽/i.test(text));
    check('it starts with the first section, without a greeting', text.startsWith('## '), JSON.stringify(text.slice(0, 40)));
    // Months as whole words only: one of them hides inside an ordinary word.
    check('no dates', !/\d{1,2}\.\d{2}(?!\d)|(?<![а-яё])(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?![а-яё])/i.test(text));
    const quotes = [...text.matchAll(/«([^»]{2,})»/g)].map((found) => found[1]);
    const wrong = quotes.filter((quote) => !messages.some((message) => flat(message).includes(flat(quote))));
    check('every quote stands word for word in a message', wrong.length === 0, `${quotes.length} quotes`);
    const costs = await restJson(url, headers, `ai_usage_logs?select=prompt_tokens,completion_tokens&call_kind=eq.trial_report&conversation_id=eq.${conversationId}`);
    check('the calls are in the cost log', costs.length >= 1 && costs.length <= 2, `${costs.length} calls, in ${costs.reduce((n, r) => n + (r.prompt_tokens ?? 0), 0)}, out ${costs.reduce((n, r) => n + (r.completion_tokens ?? 0), 0)} tokens`);
  });
} finally {
  await setTier(row);
  const after = (await restJson(url, asServer, `user_usage_tiers?select=${FIELDS.join(',')}&user_id=eq.${testUserId}`))[0];
  check('the technical account is as it was', FIELDS.every((field) => String(after?.[field]) === String(row[field])));
}

console.log(`${results.filter(Boolean).length} of ${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
