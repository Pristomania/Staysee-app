#!/usr/bin/env node
// What the app reported about its own failures on people's phones and computers (migration 154), in plain words.
// On the server:  . /root/server-env.sh && cd /opt/staysee-selfhost/scripts && node client-errors-report.mjs [hours]   (24 by default)
// Reads through the service key of the server settings; prints no key, no conversation and no e-mail (a report has none).
import { pathToFileURL } from 'node:url';

const count = (rows, pick) => {
  const out = {};
  for (const row of rows) {
    const key = pick(row) ?? 'неизвестно';
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
};

/** The reports of a period grouped for reading: by kind, by error (devices counted, not only reports), by device, by connection, slow starts. */
export function summarizeReports(rows) {
  const byError = new Map();
  for (const row of rows) {
    const entry = byError.get(row.fingerprint) ?? { fingerprint: row.fingerprint, kind: row.kind, message: row.message, route: row.route, build: row.build, reports: 0, installs: new Set(), last: row.created_at };
    entry.reports += 1;
    entry.installs.add(row.install_id ?? `r${entry.reports}`);
    if (row.created_at > entry.last) entry.last = row.created_at;
    byError.set(row.fingerprint, entry);
  }
  const errors = [...byError.values()]
    .map(({ installs, ...rest }) => ({ ...rest, devices: installs.size }))
    .sort((a, b) => b.devices - a.devices || b.reports - a.reports);
  const slow = rows.filter((row) => row.kind === 'startup_slow');
  return {
    total: rows.length,
    devices: new Set(rows.map((row, i) => row.install_id ?? `n${i}`)).size,
    byKind: count(rows, (row) => row.kind),
    byPlatform: count(rows, (row) => row.platform),
    byBrowser: count(rows, (row) => row.browser),
    byConnection: count(rows, (row) => row.effective_type),
    errors,
    slowStarts: {
      late: slow.filter((row) => row.details?.readyMs !== undefined).length,
      never: slow.filter((row) => row.details?.waitedMs !== undefined).length,
    },
  };
}

const NAMES = {
  js_error: 'ошибка в приложении', unhandled_rejection: 'необработанный сбой', render_error: 'белый экран', resource_failed: 'не загрузился файл',
  preload_failed: 'не загрузилась часть приложения', request_failed: 'ошибка запроса к серверу', startup_slow: 'долгое открытие', long_task: 'приложение замерло',
};

const line = (object) => Object.entries(object).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || '—';

export function renderReport(summary, hours) {
  if (summary.total === 0) return `За ${hours} ч ошибок нет: приложение у людей ничего не сообщило.`;
  const lines = [
    `Что приложение сообщило о себе за ${hours} ч`,
    `Всего сообщений: ${summary.total}, устройств: ${summary.devices}.`,
    `По видам: ${Object.entries(summary.byKind).map(([k, v]) => `${NAMES[k] ?? k} ${v}`).join(', ')}.`,
    `Системы: ${line(summary.byPlatform)}. Браузеры: ${line(summary.byBrowser)}. Связь: ${line(summary.byConnection)}.`,
  ];
  if (summary.slowStarts.late + summary.slowStarts.never > 0) {
    lines.push(`Долгое открытие: открылось поздно ${summary.slowStarts.late}, не открылось за 15 с ${summary.slowStarts.never}.`);
  }
  lines.push('', 'Чаще всего (по числу устройств):');
  for (const error of summary.errors.slice(0, 8)) {
    lines.push(`• ${NAMES[error.kind] ?? error.kind}: ${error.message} [экран ${error.route || '—'}, сборка ${error.build || '—'}] — устройств ${error.devices}, сообщений ${error.reports}, последнее ${error.last}`);
  }
  return lines.join('\n');
}

async function main() {
  const hours = Math.max(1, Math.min(720, Number(process.argv[2] ?? 24) || 24));
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) {
    console.error('Нет настроек сервера: выполните сначала `. /root/server-env.sh`.');
    process.exit(2);
  }
  const since = new Date(Date.now() - hours * 3_600_000).toISOString();
  const response = await fetch(
    `${base}/rest/v1/client_error_reports?select=created_at,kind,fingerprint,message,route,build,platform,browser,device,install_id,effective_type,details&created_at=gte.${since}&order=created_at.desc&limit=5000`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30_000) },
  );
  if (!response.ok) {
    console.error(`База ответила ${response.status}.`);
    process.exit(1);
  }
  console.log(renderReport(summarizeReports(await response.json()), hours));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
