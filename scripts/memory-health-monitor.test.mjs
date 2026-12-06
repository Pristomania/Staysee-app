// The hourly memory check runs on the server (moved from GitHub Actions on 06.12.2026, to save the free minutes of a closed repository).
// The script is run for real against a made-up function and a made-up Telegram: one failure is quiet, two in a row call the owner once,
// the recovery is told, and the secret never reaches an answer or a message.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = join(root, 'deploy/ru-server/memory-health/memory-health-run.py');
const python = process.platform === 'win32' ? 'python' : 'python3';
const SECRET = 'health-secret-for-the-test-0123456789';
const BOT = '123456789:AAFakeTelegramTokenForTheTest-0123456789ab';

async function world() {
  const state = { functionCode: 200, calls: [], telegram: [] };
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.url.startsWith('/fn')) {
        state.calls.push({ secret: req.headers['x-health-secret'], body });
        res.writeHead(state.functionCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: state.functionCode === 200 }));
      } else {
        state.telegram.push({ url: req.url, body: JSON.parse(body || '{}') });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const dir = mkdtempSync(join(tmpdir(), 'memhealth-'));
  const run = (...args) => new Promise((resolve) => {
    const child = spawn(python, [SCRIPT, ...args], {
      env: {
        ...process.env,
        STAYSEE_MEMORY_HEALTH_URL: `http://127.0.0.1:${port}/fn`,
        STAYSEE_MEMORY_HEALTH_STATE: join(dir, 'state.json'),
        STAYSEE_MEMORY_HEALTH_ENV_JSON: JSON.stringify({ MEMORY_HEALTH_SECRET: SECRET, STAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN: BOT, STAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID: '-1001234567890' }),
        STAYSEE_MEMORY_HEALTH_TELEGRAM_BASE: `http://127.0.0.1:${port}/tg`,
        STAYSEE_MEMORY_HEALTH_RETRY_SECONDS: '0',
      },
    });
    let out = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { out += c; });
    child.on('close', (code) => resolve({ code, out }));
  });
  return { state, run, dir, close: () => server.close() };
}
test('a healthy answer: exit 0, the secret goes in the header, nothing is sent to the owner', async () => {
  const w = await world();
  try {
    const r = await w.run('--run');
    assert.equal(r.code, 0, r.out);
    assert.equal(w.state.calls[0].secret, SECRET);
    assert.equal(w.state.calls[0].body, '{}');
    assert.equal(w.state.telegram.length, 0);
    assert.ok(!r.out.includes(SECRET), 'the secret is never printed');
  } finally { w.close(); }
});

test('one failure is quiet; the second in a row calls the owner once, in words; more failures do not repeat it at once', async () => {
  const w = await world();
  try {
    w.state.functionCode = 503;
    assert.equal((await w.run('--run')).code, 1);
    assert.equal(w.state.telegram.length, 0, 'one failure alone is not a call');
    assert.equal((await w.run('--run')).code, 1);
    assert.equal(w.state.telegram.length, 1, 'the second failure in a row calls');
    const text = w.state.telegram[0].body.text;
    assert.match(text, /проверк\S* памяти/i);
    assert.match(text, /Что (случилось|значит|сделать)/);
    assert.ok(!text.includes(SECRET) && !text.includes(BOT), 'no secret in the message');
    assert.equal(w.state.telegram[0].body.chat_id, '-1001234567890');
    assert.ok(w.state.telegram[0].url.includes(BOT), 'sent through the bot of the owner alerts');
    assert.equal((await w.run('--run')).code, 1);
    assert.equal(w.state.telegram.length, 1, 'six hours must pass before the same call is repeated');
  } finally { w.close(); }
});

test('after the call the recovery is told once, and a failure after it starts counting from zero', async () => {
  const w = await world();
  try {
    w.state.functionCode = 500;
    await w.run('--run'); await w.run('--run');
    assert.equal(w.state.telegram.length, 1);
    w.state.functionCode = 200;
    assert.equal((await w.run('--run')).code, 0);
    assert.equal(w.state.telegram.length, 2, 'the recovery message');
    assert.match(w.state.telegram[1].body.text, /снова отвечает|восстанов/i);
    assert.equal((await w.run('--run')).code, 0);
    assert.equal(w.state.telegram.length, 2, 'told once');
    w.state.functionCode = 500;
    await w.run('--run');
    assert.equal(w.state.telegram.length, 2, 'a new failure is quiet again until the second');
  } finally { w.close(); }
});

test('--dry-run asks for a report without alerts, keeps no state and sends nothing', async () => {
  const w = await world();
  try {
    w.state.functionCode = 503;
    const r = await w.run('--dry-run');
    assert.equal(r.code, 1);
    assert.equal(w.state.calls[0].body, '{"dryRun":true}');
    assert.equal(w.state.telegram.length, 0);
    assert.ok(!existsSync(join(w.dir, 'state.json')), 'a dry run leaves no state');
  } finally { w.close(); }
});

test('a missing secret is a failure that is told, not a silent success', async () => {
  const w = await world();
  try {
    const r = await new Promise((resolve) => {
      const child = spawn(python, [SCRIPT, '--run'], { env: { ...process.env, STAYSEE_MEMORY_HEALTH_URL: 'http://127.0.0.1:9/fn', STAYSEE_MEMORY_HEALTH_STATE: join(w.dir, 's2.json'), STAYSEE_MEMORY_HEALTH_ENV_JSON: JSON.stringify({}), STAYSEE_MEMORY_HEALTH_RETRY_SECONDS: '0' } });
      let out = ''; child.stdout.on('data', (c) => { out += c; }); child.stderr.on('data', (c) => { out += c; });
      child.on('close', (code) => resolve({ code, out }));
    });
    assert.equal(r.code, 1);
    assert.match(r.out, /not configured|не настро/i);
  } finally { w.close(); }
});

test('the units run the script as the hour check, hardened like the payment monitor, and GitHub keeps only a daily outside-the-server look', () => {
  const service = readFileSync(join(root, 'deploy/ru-server/memory-health/staysee-memory-health.service'), 'utf8');
  const timer = readFileSync(join(root, 'deploy/ru-server/memory-health/staysee-memory-health.timer'), 'utf8');
  assert.match(service, /ExecStart=\/usr\/bin\/python3 \/opt\/staysee-memory-health\/memory-health-run\.py --run/);
  assert.match(service, /ProtectSystem=strict/);
  assert.match(service, /ReadWritePaths=\/opt\/staysee-memory-health/);
  assert.match(timer, /OnCalendar=\*-\*-\* \*:17:00/);
  assert.match(timer, /Persistent=true/);
  const workflow = readFileSync(join(root, '.github/workflows/memory-health.yml'), 'utf8').replace(/\r/g, '');
  const code = workflow.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.doesNotMatch(code, /cron: '17 \* \* \* \*'/, 'the hourly run no longer happens on GitHub (720 minutes a month)');
  assert.match(code, /cron: '\d+ \d+ \* \* \*'/, 'one run a day stays, as the only look from outside the server');
  assert.match(code, /inputs\.mode \|\| 'dry-run'/, 'the daily run only looks and sends nothing');
  assert.match(code, /workflow_dispatch/, 'a manual run stays possible');
});
