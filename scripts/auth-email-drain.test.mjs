import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';

const root = resolve(import.meta.dirname, '..');

test('sender of waiting sign-in letters: offline behavior (order, refusals, no addresses in reports, local mail stub)', () => {
  const result = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-B', 'scripts/auth_email_drain_test.py'], {cwd: root, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
});
