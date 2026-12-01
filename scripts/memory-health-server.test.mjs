// The hourly check on the server itself (02.12.2026), next to the one GitHub makes: it asks the memory health function and
// tells the owner in Telegram when the function does not answer twice in a row. Run: node --test scripts/memory-health-server.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ALERT_EVERY_MS, alertText, readTelegram, runServerHealthCheck } from './memory-health-server.mjs';

const HOUR = 3_600_000;
function world({ answers, state = { failures: 0, alertedAt: 0 } }) {
  const log = { asked: [], told: [], state: { ...state } };
  const queue = [...answers];
  return {
    log,
    deps: {
      env: { SUPABASE_URL: 'http://kong:8000', MEMORY_HEALTH_SECRET: 'the-secret' },
      fetchImpl: async (url, init) => {
        log.asked.push({ url, secret: init.headers['X-Health-Secret'], body: init.body });
        const next = queue.length > 1 ? queue.shift() : queue[0];
        if (next === 'throws') throw new Error('connection refused');
        return { status: next };
      },
      sleep: async () => {},
      readState: () => ({ ...log.state }),
      writeState: (value) => { log.state = { ...value }; },
      sendAlert: async (text) => { log.told.push(text); return true; },
      now: () => 100 * HOUR,
    },
  };
}

describe('the hourly check on the server', () => {
  it('asks the function with the secret, and a good answer says nothing', async () => {
    const { log, deps } = world({ answers: [200] });
    assert.equal(await runServerHealthCheck(deps), 'ok');
    assert.equal(log.asked[0].url, 'http://kong:8000/functions/v1/memory-health-check');
    assert.equal(log.asked[0].secret, 'the-secret');
    assert.equal(log.told.length, 0);
    assert.equal(log.state.failures, 0);
  });

  it('asks once more before it counts a failure, so a restart of the functions is not an alarm', async () => {
    const { log, deps } = world({ answers: [503, 200] });
    assert.equal(await runServerHealthCheck(deps), 'ok');
    assert.equal(log.asked.length, 2);
  });

  it('one failed hour is only noted; the second in a row tells the owner', async () => {
    const first = world({ answers: ['throws'] });
    assert.equal(await runServerHealthCheck(first.deps), 'failed');
    assert.equal(first.log.told.length, 0);
    assert.equal(first.log.state.failures, 1);
    const second = world({ answers: [502], state: first.log.state });
    assert.equal(await runServerHealthCheck(second.deps), 'alerted');
    assert.equal(second.log.told.length, 1);
    assert.equal(second.log.state.alertedAt, 100 * HOUR);
  });

  it('does not repeat the alert for six hours, and a good answer starts it all anew', async () => {
    const quiet = world({ answers: [500], state: { failures: 5, alertedAt: 100 * HOUR - ALERT_EVERY_MS + 1 } });
    assert.equal(await runServerHealthCheck(quiet.deps), 'failed');
    assert.equal(quiet.log.told.length, 0);
    const again = world({ answers: [500], state: { failures: 5, alertedAt: 100 * HOUR - ALERT_EVERY_MS } });
    assert.equal(await runServerHealthCheck(again.deps), 'alerted');
    const better = world({ answers: [200], state: { failures: 5, alertedAt: 99 * HOUR } });
    assert.equal(await runServerHealthCheck(better.deps), 'ok');
    assert.deepEqual(better.log.state, { failures: 0, alertedAt: 0 });
  });

  it('without a secret or an address it says so at once instead of asking nothing', async () => {
    const { log, deps } = world({ answers: [200] });
    deps.env = {};
    assert.equal(await runServerHealthCheck(deps), 'not_configured');
    assert.equal(log.asked.length, 0);
  });

  it('an alert that could not be sent is tried again next hour', async () => {
    const { log, deps } = world({ answers: [500], state: { failures: 3, alertedAt: 0 } });
    deps.sendAlert = async () => false;
    assert.equal(await runServerHealthCheck(deps), 'failed');
    assert.equal(log.state.alertedAt, 0);
  });
});

describe('the words and the keys', () => {
  it('the alert says what happened, what it means and what to do, with the codes last', () => {
    const text = alertText(new Date(Date.UTC(2026, 11, 2, 7, 5)));
    assert.ok(text.startsWith('⚠️ StaySee: '));
    assert.ok(text.includes('Что случилось:') && text.includes('Что это значит:') && text.includes('Что сделать:'));
    assert.ok(text.includes('02.12.2026, 10:05 по Москве'));
    assert.ok(text.trim().split('\n').at(-1).startsWith('Для разбора:'));
  });

  it('reads the bot from the settings file and nothing else', () => {
    const file = 'A=1\nSTAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN=123456789:abcdefghijklmnopqrstuvwxyzABCDEFG\nSTAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID=-100123\n';
    assert.deepEqual(readTelegram(file), { botToken: '123456789:abcdefghijklmnopqrstuvwxyzABCDEFG', chatId: '-100123' });
    assert.equal(readTelegram('A=1\n'), null);
  });
});
