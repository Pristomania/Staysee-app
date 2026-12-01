#!/usr/bin/env node
// Wakes the worker of subscription renewals (the function robokassa-billing-worker) every few minutes, from the server itself (02.12.2026).
// The worker does one round per call: it asks Robokassa for the state of payments that are waiting, sends the renewals that are due,
// and delivers the notices. Nothing else calls it, so without this the renewals never happen.
//
// - No BILLING_WORKER_SECRET in the settings of the functions (sales are not connected yet): it does nothing and says nothing.
// - The worker answers "billing_disabled" while sales are switched off in the app: that is quiet, never an alert.
// - Anything else but a finished round (the worker cannot finish, refuses the secret, is not in the list of open functions,
//   the server cannot reach it) is noted; the second round in a row tells the owner in Telegram, then not more than every six hours.
//   A wrong password of Robokassa (for example one with a colon in it) shows up here: the worker cannot finish its round.
// The secret goes only in the header of the request; it is never in an address, a log line or a message.
// Cron (/etc/cron.d/staysee-billing, put there when payments are connected):
//   */5 * * * * root . /root/server-env.sh && cd /opt/staysee-selfhost/scripts && node billing-worker-tick.mjs >> /var/log/staysee-billing-tick.log 2>&1
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const ALERT_EVERY_MS = 6 * 3_600_000;
const STATE_FILE = '/var/lib/staysee-billing-tick.json';
const SECRETS_FILE = '/opt/staysee-selfhost/deploy/supabase-selfhost/functions.secrets.env';

/** «02.12.2026, 10:05 по Москве». Moscow is three hours ahead of UTC all year round. */
function moscow(at) {
  const m = new Date(at.getTime() + 3 * 3_600_000);
  const two = (n) => String(n).padStart(2, '0');
  return `${two(m.getUTCDate())}.${two(m.getUTCMonth() + 1)}.${m.getUTCFullYear()}, ${two(m.getUTCHours())}:${two(m.getUTCMinutes())} по Москве`;
}

/** One value of the settings file of the functions, without quotes; undefined when it is not there. */
export function readSetting(file, name) {
  return new RegExp(`^${name}=(.+)$`, 'm').exec(file)?.[1]?.trim().replace(/^["']|["']$/g, '');
}

const MEANING = {
  billing_cycle_incomplete:
    'Автопродления подписок сейчас могут не проходить, а оплаты, которые ждут сверки, не закрываются. Частые причины: нет связи с Робокассой или с базой, либо неверно заданы пароли Робокассы (в пароле не должно быть двоеточия и переводов строки).',
  billing_unconfigured: 'Рабочему продлений не задан адрес базы, поэтому он не запускается и продления не проходят.',
  forbidden: 'Секрет, с которым сервер будит рабочего, не совпадает с тем, что записан в его настройках, поэтому рабочего не пускают и продления не проходят.',
  http_401: 'Функция рабочего продлений не входит в список открытых функций сервера, поэтому её не пускают, и продления не проходят.',
  network: 'Сервер не достучался до рабочего продлений: функции могут быть остановлены или перезапускаются, продления не проходят.',
};

/** The same shape as every alert to the owner: what happened, what it means, what to do, the codes last. */
export function alertText(reason, at) {
  return [
    '⚠️ StaySee: продления подписок не работают',
    '',
    'Что случилось: рабочий, который раз в несколько минут проводит продления подписок, два раза подряд не смог закончить свой круг.',
    `Что это значит: ${MEANING[reason] ?? 'Продления подписок сейчас могут не проходить, причина пока неизвестна.'}`,
    'Что сделать: перешлите это сообщение разработчику.',
    '',
    `Время: ${moscow(at)}`,
    `Для разбора: рабочий продлений, функция robokassa-billing-worker, код ${reason}`,
  ].join('\n');
}

/** 'ok' | 'idle' | 'failed' (noted, not told yet or already told) | 'alerted' | 'not_configured'. */
export async function runBillingTick({ env, fetchImpl, readState, writeState, sendAlert, now }) {
  const address = env.SUPABASE_URL;
  const secret = env.BILLING_WORKER_SECRET;
  if (!address || !secret) return 'not_configured';

  let reason = null;
  try {
    const response = await fetchImpl(`${address}/functions/v1/robokassa-billing-worker`, {
      method: 'POST', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' }, body: '{}',
      signal: AbortSignal.timeout(90_000),
    });
    const body = (await response.text()).trim();
    if (response.status === 200) {
      writeState({ failures: 0, alertedAt: 0 });
      return 'ok';
    }
    if (response.status === 503 && body === 'billing_disabled') {
      writeState({ failures: 0, alertedAt: 0 });
      return 'idle';
    }
    reason = /^(billing_[a-z_]+|forbidden)$/.test(body) ? body : `http_${response.status}`;
  } catch {
    reason = 'network';
  }

  const before = readState();
  const failures = (before.failures ?? 0) + 1;
  let alertedAt = before.alertedAt ?? 0;
  let outcome = 'failed';
  if (failures >= 2 && now() - alertedAt >= ALERT_EVERY_MS) {
    if (await sendAlert(alertText(reason, new Date(now())))) {
      alertedAt = now();
      outcome = 'alerted';
    }
  }
  writeState({ failures, alertedAt });
  return outcome;
}

async function main() {
  let file = '';
  try { file = readFileSync(SECRETS_FILE, 'utf8'); } catch { /* no settings file: nothing is connected */ }
  const bot = (() => {
    const botToken = readSetting(file, 'STAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN');
    const chatId = readSetting(file, 'STAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID');
    return botToken && chatId ? { botToken, chatId } : null;
  })();
  const result = await runBillingTick({
    env: { SUPABASE_URL: process.env.SUPABASE_URL, BILLING_WORKER_SECRET: readSetting(file, 'BILLING_WORKER_SECRET') },
    fetchImpl: fetch,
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
  console.log(`${new Date().toISOString()} billing worker tick: ${result}`);
  process.exit(result === 'ok' || result === 'idle' || result === 'not_configured' ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
