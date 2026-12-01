#!/usr/bin/env node
// The hourly check of the app's memory, made on the server itself (02.12.2026), next to the one GitHub makes
// (.github/workflows/memory-health.yml). Both ask the same function; it keeps one alert from being sent twice. Here, when
// the function does not answer twice in a row, the owner is told in Telegram at once and not more than every six hours.
// A dead server cannot tell on itself: that is what the check of GitHub (and later one outside, in Yandex) is for.
// Cron (/etc/cron.d/staysee-health): 47 * * * * root . /root/server-env.sh && cd /opt/staysee-selfhost/scripts && node memory-health-server.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const ALERT_EVERY_MS = 6 * 3_600_000;
const STATE_FILE = '/var/lib/staysee-memory-health.json';
const SECRETS_FILE = '/opt/staysee-selfhost/deploy/supabase-selfhost/functions.secrets.env';
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** «02.12.2026, 10:05 по Москве». Moscow is three hours ahead of UTC all year round. */
function moscow(at) {
  const m = new Date(at.getTime() + 3 * 3_600_000);
  const two = (n) => String(n).padStart(2, '0');
  return `${two(m.getUTCDate())}.${two(m.getUTCMonth() + 1)}.${m.getUTCFullYear()}, ${two(m.getUTCHours())}:${two(m.getUTCMinutes())} по Москве`;
}

/** The same shape as every alert to the owner: what happened, what it means, what to do, the codes last. */
export function alertText(at) {
  return [
    '⚠️ StaySee: проверка памяти не отвечает',
    '',
    'Что случилось: сервер два часа подряд не смог получить ответ от проверки памяти приложения.',
    'Что это значит: либо приложение сейчас работает с перебоями, либо сломана сама проверка. Люди могут видеть «Сейчас не могу ответить».',
    'Что сделать: перешлите это сообщение разработчику.',
    '',
    `Время: ${moscow(at)}`,
    'Для разбора: проверка на сервере, memory-health-check, код server_health',
  ].join('\n');
}

/** The bot and the chat of the alerts, from the settings file of the functions. null when they are not there. */
export function readTelegram(file) {
  const value = (name) => new RegExp(`^${name}=(.+)$`, 'm').exec(file)?.[1]?.trim().replace(/^["']|["']$/g, '');
  const botToken = value('STAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN');
  const chatId = value('STAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID');
  return botToken && chatId ? { botToken, chatId } : null;
}

/** 'ok' | 'failed' (noted, not told yet or already told) | 'alerted' | 'not_configured'. */
export async function runServerHealthCheck({ env, fetchImpl, sleep, readState, writeState, sendAlert, now }) {
  const address = env.SUPABASE_URL;
  const secret = env.MEMORY_HEALTH_SECRET;
  if (!address || !secret) return 'not_configured';
  const ask = async () => {
    try {
      const response = await fetchImpl(`${address}/functions/v1/memory-health-check`, {
        method: 'POST', headers: { 'X-Health-Secret': secret, 'Content-Type': 'application/json' }, body: '{}',
        signal: AbortSignal.timeout(60_000),
      });
      return response.status === 200;
    } catch {
      return false;
    }
  };
  // One more try after a pause: a restart of the functions takes seconds and is not an alarm.
  let good = await ask();
  if (!good) {
    await sleep(20_000);
    good = await ask();
  }
  if (good) {
    writeState({ failures: 0, alertedAt: 0 });
    return 'ok';
  }
  const before = readState();
  const failures = (before.failures ?? 0) + 1;
  let alertedAt = before.alertedAt ?? 0;
  let outcome = 'failed';
  if (failures >= 2 && now() - alertedAt >= ALERT_EVERY_MS) {
    if (await sendAlert(alertText(new Date(now())))) {
      alertedAt = now();
      outcome = 'alerted';
    }
  }
  writeState({ failures, alertedAt });
  return outcome;
}

async function main() {
  const bot = (() => {
    try {
      return readTelegram(readFileSync(SECRETS_FILE, 'utf8'));
    } catch {
      return null;
    }
  })();
  const result = await runServerHealthCheck({
    env: process.env,
    fetchImpl: fetch,
    sleep: pause,
    readState: () => {
      try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
    },
    writeState: (state) => writeFileSync(STATE_FILE, JSON.stringify(state), { mode: 0o600 }),
    sendAlert: async (text) => {
      if (!bot) return false;
      try {
        const response = await fetch(`https://api.telegram.org/bot${bot.botToken}/sendMessage`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: bot.chatId, text }),
          signal: AbortSignal.timeout(10_000),
        });
        return response.ok;
      } catch {
        return false;
      }
    },
    now: () => Date.now(),
  });
  console.log(`${new Date().toISOString()} memory health check: ${result}`);
  process.exit(result === 'ok' ? 0 : result === 'not_configured' ? 3 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
