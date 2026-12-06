// The "is the site alive?" watcher that runs in Yandex Cloud Functions, outside our own server (added 06.12.2026).
// Its Python tests use a made-up site on 127.0.0.1 and never call the cloud; here they are run with the rest of the offline tests.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = join(root, 'deploy/yandex-site-watch');
const python = process.platform === 'win32' ? 'python' : 'python3';

test('site watcher: its own Python tests pass', () => {
  const run = spawnSync(python, ['-B', '-I', '-c', "import sys; sys.path.insert(0, '.'); import unittest; unittest.main(module='test_site_watch', argv=['x'])"], {
    cwd: dir,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stderr, /Ran \d+ tests?/u);
});

test('site watcher: holds no secret and sends no message itself (only the public site key and metrics)', () => {
  const code = readFileSync(join(dir, 'index.py'), 'utf8');
  assert.doesNotMatch(code, /api\.telegram\.org|sendMessage|BOT_TOKEN|SERVICE_ROLE|service_role|PRIVATE KEY/iu);
  assert.doesNotMatch(code, /eyJ[A-Za-z0-9_-]{20,}/u, 'no key may be written into the code');
  assert.match(code, /os\.environ\.get\('SUPABASE_ANON_KEY'/u);
});
