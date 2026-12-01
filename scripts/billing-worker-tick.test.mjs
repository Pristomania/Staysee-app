// Run: node --test scripts/billing-worker-tick.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { ALERT_EVERY_MS, alertText, readSetting, runBillingTick } from './billing-worker-tick.mjs';

const SECRET = 'a'.repeat(64);
const T0 = Date.UTC(2026, 11, 2, 9, 0);

function setup({ answers, secret = SECRET, state = {} }) {
  const calls = [];
  const alerts = [];
  let saved = { ...state };
  let n = 0;
  return {
    calls,
    alerts,
    saved: () => saved,
    run: (at = T0) =>
      runBillingTick({
        env: { SUPABASE_URL: 'http://kong:8000', BILLING_WORKER_SECRET: secret },
        fetchImpl: async (url, init) => {
          calls.push({ url, init });
          const a = answers[Math.min(n++, answers.length - 1)];
          if (a === 'network') throw new Error('connection refused');
          return new Response(a.body, { status: a.status });
        },
        readState: () => saved,
        writeState: (s) => { saved = s; },
        sendAlert: async (text) => { alerts.push(text); return true; },
        now: () => at,
      }),
  };
}

test('with no worker secret set (sales not connected yet) it does nothing and says nothing', async () => {
  const s = setup({ answers: [{ status: 200, body: 'x' }], secret: '' });
  assert.equal(await s.run(), 'not_configured');
  assert.equal(s.calls.length, 0);
  assert.equal(s.alerts.length, 0);
});

test('it calls the worker with the secret in the header only, never in the address', async () => {
  const s = setup({ answers: [{ status: 200, body: 'billing_cycle_complete' }] });
  assert.equal(await s.run(), 'ok');
  assert.equal(s.calls[0].url, 'http://kong:8000/functions/v1/robokassa-billing-worker');
  assert.equal(s.calls[0].init.method, 'POST');
  assert.equal(s.calls[0].init.headers.Authorization, `Bearer ${SECRET}`);
  assert.equal(s.calls[0].url.includes(SECRET), false);
});

test('sales switched off in the app: the worker says billing_disabled, which is quiet and never an alert', async () => {
  const s = setup({ answers: [{ status: 503, body: 'billing_disabled' }] });
  assert.equal(await s.run(), 'idle');
  assert.equal(await s.run(T0 + 300_000), 'idle');
  assert.equal(s.alerts.length, 0);
});

test('one failed round is noted; the second in a row tells the owner once, then not again for six hours', async () => {
  const s = setup({ answers: [{ status: 503, body: 'billing_cycle_incomplete' }] });
  assert.equal(await s.run(T0), 'failed');
  assert.equal(s.alerts.length, 0);
  assert.equal(await s.run(T0 + 300_000), 'alerted');
  assert.equal(s.alerts.length, 1);
  assert.equal(await s.run(T0 + 600_000), 'failed');
  assert.equal(s.alerts.length, 1, 'not told again within six hours');
  assert.equal(await s.run(T0 + 300_000 + ALERT_EVERY_MS), 'alerted');
  assert.equal(s.alerts.length, 2);
});

test('a good round clears the failures', async () => {
  const s = setup({ answers: [{ status: 503, body: 'billing_cycle_incomplete' }, { status: 200, body: 'billing_cycle_complete' }, { status: 503, body: 'billing_cycle_incomplete' }] });
  assert.equal(await s.run(T0), 'failed');
  assert.equal(await s.run(T0 + 300_000), 'ok');
  assert.equal(await s.run(T0 + 600_000), 'failed');
  assert.equal(s.alerts.length, 0, 'the failures did not add up across a good round');
});

test('a worker that cannot be reached or refuses the secret is an alert after two rounds, with a reason the owner can read', async () => {
  for (const answer of ['network', { status: 401, body: '{"msg":"Invalid JWT"}' }, { status: 403, body: 'forbidden' }, { status: 503, body: 'billing_unconfigured' }]) {
    const s = setup({ answers: [answer] });
    assert.equal(await s.run(T0), 'failed');
    assert.equal(await s.run(T0 + 300_000), 'alerted');
    const text = s.alerts[0];
    assert.match(text, /Что случилось:/);
    assert.match(text, /Что это значит:/);
    assert.match(text, /Что сделать:/);
    assert.match(text, /по Москве/);
    assert.equal(text.includes(SECRET), false, 'the secret is never in a message');
    assert.ok(text.trim().split('\n').at(-1).startsWith('Для разбора:'), 'the codes are the last line');
  }
});

test('an alert that could not be sent is tried again on the next round', async () => {
  let ok = false;
  let saved = {};
  const run = (at) => runBillingTick({
    env: { SUPABASE_URL: 'http://kong:8000', BILLING_WORKER_SECRET: SECRET },
    fetchImpl: async () => new Response('billing_cycle_incomplete', { status: 503 }),
    readState: () => saved, writeState: (s) => { saved = s; }, sendAlert: async () => ok, now: () => at,
  });
  assert.equal(await run(T0), 'failed');
  assert.equal(await run(T0 + 300_000), 'failed');
  ok = true;
  assert.equal(await run(T0 + 600_000), 'alerted');
});

test('the alert names the cause in plain words', () => {
  assert.match(alertText('billing_cycle_incomplete', new Date(T0)), /пароли Робокассы|Робокасс/);
  assert.match(alertText('http_401', new Date(T0)), /список/);
});

test('settings are read from the functions settings file without quotes', () => {
  assert.equal(readSetting('A=1\nBILLING_WORKER_SECRET="abc"\n', 'BILLING_WORKER_SECRET'), 'abc');
  assert.equal(readSetting('A=1\n', 'BILLING_WORKER_SECRET'), undefined);
});
