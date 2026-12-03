// Run on the server once a day (cron, /etc/cron.d/staysee-security): reads the journals of the last 24 hours and, when
// something is worth it, has the owner told in plain words (function security-notice). Keeps only counts.
//
//   . /root/server-env.sh && node security-watch.mjs            read, and send if something is found
//   . /root/server-env.sh && node security-watch.mjs --dry      read and print, send nothing
//   . /root/server-env.sh && node security-watch.mjs --hello    send the message that the watch is switched on
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

const DAY = 24 * 60 * 60 * 1000;
/** The server's own address and its inside one: its own checks are not strangers. */
const OWN = new Set(['155.212.133.56', '127.0.0.1', '::1']);
const THRESHOLDS = { passwordTries: 20, flood: 300 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseAccessLine(text) {
  const m = /^(\S+) \S+ \S+ \[(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{2})(\d{2})\] "(\S+) (\S+)[^"]*" (\d{3}) /.exec(text);
  if (!m) return null;
  const [, ip, day, month, year, hour, minute, second, zoneHours, zoneMinutes, method, path, status] = m;
  const offset = (Number(zoneHours) * 60 + Math.sign(Number(zoneHours) || 1) * Number(zoneMinutes)) * 60_000;
  const at = Date.UTC(Number(year), MONTHS.indexOf(month), Number(day), Number(hour), Number(minute), Number(second)) - offset;
  return { ip, at, method, path, status: Number(status) };
}

export function parseSshLine(text) {
  const m = /Accepted (\S+) for \S+ from \S+ port \d+ ssh2(?:: \S+ (SHA256:\S+))?/.exec(text);
  return m ? { method: m[1], key: m[2] ?? null } : null;
}

export function findingsFrom({ access, ssh, keysChanged, bigSpenders, backupFresh, offsiteFresh = true, now, knownKeys }) {
  const rows = access.map(parseAccessLine).filter((row) => row && !OWN.has(row.ip) && now - row.at < DAY);
  const count = (keep) => rows.filter(keep).length;
  const answered = (row) => row.status >= 200 && row.status < 300 && row.method !== 'OPTIONS';
  const passwordTries = count((r) => r.path.includes('/auth/v1/token') && r.path.includes('grant_type=password') && [400, 401, 429].includes(r.status));
  const flood = count((r) => r.status === 429);
  const strangers = ssh.map(parseSshLine).filter((login) => login && (login.method !== 'publickey' || !knownKeys.includes(login.key))).length;
  return [
    { code: 'password_tries', count: passwordTries >= THRESHOLDS.passwordTries ? passwordTries : 0 },
    { code: 'admin_call', count: count((r) => answered(r) && /\/rpc\/(admin_|grant_|void_|set_user_plan|reserve_|confirm_|get_memory_lifecycle_cost)/.test(r.path)) },
    { code: 'maintenance_call', count: count((r) => answered(r) && /\/functions\/v1\/(backfill-conversation-summaries|consolidate-user-life-memory|purge-scheduled-rooms|security-notice)/.test(r.path)) },
    { code: 'flood', count: flood >= THRESHOLDS.flood ? flood : 0 },
    { code: 'ssh_login', count: strangers },
    { code: 'keys_changed', count: keysChanged ? 1 : 0 },
    { code: 'spend', count: bigSpenders },
    { code: 'backup', count: backupFresh ? 0 : 1 },
    { code: 'offsite_backup', count: offsiteFresh ? 0 : 1 },
  ].filter((finding) => finding.count > 0);
}

// ── The terms of the keys (03.12.2026) ──────────────────────────────────────────
// /root/key-expiry.conf: one key to a line, «name date» (cloudru 2026-12-26), «#» starts a note. The reminder comes at 30, 14, 7, 3 and 1 day
// before the date, on the day itself and then every day until the date in the list is changed (a renewed key has a new date).
const KEY_NAMES = new Set(['cloudru', 'yandex', 'yandex_backup', 'postbox']);
const REMIND_AT = [30, 14, 7, 3, 1];

export function parseKeyTerms(text) {
  const terms = [];
  for (const raw of String(text).split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const match = /^(\S+)\s+(\d{4}-\d{2}-\d{2})$/.exec(line);
    if (!match || !KEY_NAMES.has(match[1]) || Number.isNaN(Date.parse(`${match[2]}T00:00:00Z`))) continue;
    terms.push({ key: match[1], expires: match[2] });
  }
  return terms;
}

/** state: { key: { expires, sent } }, where sent is the nearest of the days already told (0 once the day came). */
export function keyRemindersFrom({ terms, state, now }) {
  const reminders = [];
  const nextState = {};
  for (const { key, expires } of terms) {
    const days = Math.ceil((Date.parse(`${expires}T00:00:00Z`) - now) / DAY) || 0;
    const known = state[key]?.expires === expires ? state[key] : null;
    let sent = known ? known.sent : null;
    if (days <= 0) {
      reminders.push({ key, days });
      sent = 0;
    } else {
      const step = REMIND_AT.filter((day) => day >= days).sort((a, b) => a - b)[0];
      if (step !== undefined && (sent === null || step < sent)) {
        reminders.push({ key, days });
        sent = step;
      }
    }
    nextState[key] = { expires, sent };
  }
  return { reminders, nextState };
}

// ── On the server ──────────────────────────────────────────────────────────────────────────────────────────
function journalLines(path) {
  if (!existsSync(path)) return [];
  const raw = readFileSync(path);
  return (path.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8').split('\n');
}

/** The copy outside the server (offsite-backup.sh) left within the last 26 hours; true when it is not set up. */
function sentOutside(dir, now) {
  if (!existsSync(`${dir}/yandex.conf`)) return true;
  try {
    return now - statSync(`${dir}/last-sent`).mtimeMs < 26 * 3_600_000;
  } catch {
    return false;
  }
}

/** A daily copy (scripts/daily-backup.sh) made within the last 26 hours and not empty. */
function freshCopy(dir, now) {
  if (!existsSync(dir)) return false;
  return readdirSync(dir).some((name) => {
    if (!name.endsWith('.dump')) return false;
    const file = statSync(`${dir}/${name}`);
    return now - file.mtimeMs < DAY + 2 * 60 * 60 * 1000 && file.size >= 1_000_000;
  });
}

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

async function tellOwner(body) {
  const response = await fetch(`${process.env.SUPABASE_URL}/functions/v1/security-notice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ANON_KEY}`, apikey: process.env.ANON_KEY, 'X-Health-Secret': process.env.MEMORY_HEALTH_SECRET },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  console.log(`${new Date().toISOString()} message to the owner: HTTP ${response.status}`);
  return response.ok;
}

async function main() {
  if (process.argv.includes('--hello')) process.exit((await tellOwner({ test: true })) ? 0 : 1);
  const dry = process.argv.includes('--dry');
  const access = ['/var/log/nginx/access.log', '/var/log/nginx/access.log.1', '/var/log/nginx/access.log.2.gz'].flatMap(journalLines);
  const ssh = run('journalctl', ['-u', 'ssh', '--since', '24 hours ago', '--no-pager']).split('\n');

  // The keys that may sign in were written down when the watch was set up; a change of the lists is told once.
  const keyFiles = ['/root/.ssh/authorized_keys', '/home/deploy/.ssh/authorized_keys'].filter((file) => existsSync(file));
  const knownKeys = keyFiles.flatMap((file) => run('ssh-keygen', ['-lf', file]).split('\n').map((row) => row.split(' ')[1]).filter(Boolean));
  const stamp = createHash('sha256').update(keyFiles.map((file) => readFileSync(file, 'utf8')).join('\n--\n')).digest('hex');
  const stampFile = '/root/.staysee-security-keys';
  const keysChanged = existsSync(stampFile) && readFileSync(stampFile, 'utf8').trim() !== stamp;

  const bigSpenders = Number(run('docker', ['exec', 'staysee-selfhost-db', 'psql', '-U', 'postgres', '-At', '-c',
    "SELECT count(*) FROM (SELECT user_id FROM public.ai_usage_logs WHERE created_at > now() - interval '24 hours' GROUP BY user_id HAVING sum(cost) * 90 > 300) x"]).trim()) || 0;

  const backupFresh = freshCopy('/root/backups/daily', Date.now());
  const offsiteFresh = sentOutside('/root/backup-offsite', Date.now());
  const findings = findingsFrom({ access, ssh, keysChanged, bigSpenders, backupFresh, offsiteFresh, now: Date.now(), knownKeys });
  const termsFile = '/root/key-expiry.conf';
  const keyStateFile = '/root/.staysee-key-reminders.json';
  let keyState = {};
  try {
    keyState = JSON.parse(readFileSync(keyStateFile, 'utf8'));
  } catch {
    keyState = {};
  }
  const keyResult = keyRemindersFrom({ terms: existsSync(termsFile) ? parseKeyTerms(readFileSync(termsFile, 'utf8')) : [], state: keyState, now: Date.now() });
  console.log(`${new Date().toISOString()} key terms: ${keyResult.reminders.map((r) => `${r.key}=${r.days}d`).join(' ') || 'nothing to tell'}`);
  console.log(`${new Date().toISOString()} journals read: ${access.length} web lines; found: ${findings.map((f) => `${f.code}=${f.count}`).join(' ') || 'nothing'}`);
  if (dry) return;
  // The reminder about a key is sent first and its state is written only when it was told: a reminder that could not be told comes the next day.
  let keyReminderFailed = false;
  if (keyResult.reminders.length > 0) {
    if (await tellOwner({ keys: keyResult.reminders })) writeFileSync(keyStateFile, JSON.stringify(keyResult.nextState), { mode: 0o600 });
    else keyReminderFailed = true;
  }
  if (findings.length > 0 && !(await tellOwner({ findings }))) process.exit(1);
  if (keyReminderFailed) process.exit(1);
  // Written only now: a change that could not be told is told the next day.
  writeFileSync(stampFile, `${stamp}\n`, { mode: 0o600 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`security watch failed: ${error?.message ?? 'unknown'}`);
    process.exit(1);
  });
}
