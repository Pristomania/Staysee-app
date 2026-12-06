// Decisions of 06.12.2026 that keep a closed repository within the free 2000 CI minutes a month (the repository is private
// once closed; a Windows minute counts twice). The numbers behind them are in the owner's agent folder:
// knowledge/claude-ci-minutes-report-2026-12-06.md (not in this repository).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = join(root, '.github/workflows');
const read = (name) => readFileSync(join(dir, name), 'utf8').replace(/\r/g, '');
const code = (text) => text.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');

test('a newer push cancels the older database test run of the same branch (a quick series of pushes is paid once)', () => {
  const workflow = code(read('db-integration.yml'));
  assert.match(workflow, /concurrency:\s*\n\s*group: db-integration-\$\{\{ github\.ref \}\}\s*\n\s*cancel-in-progress: true/);
});

test('no workflow runs on a schedule more often than once a day', () => {
  for (const name of readdirSync(dir).filter((file) => /\.ya?ml$/.test(file))) {
    for (const match of code(read(name)).matchAll(/cron:\s*'([^']+)'/g)) {
      const [minute, hour] = match[1].split(/\s+/);
      assert.match(hour, /^\d+$/, `${name}: the schedule "${match[1]}" runs more than once a day`);
      assert.match(minute, /^\d+$/, `${name}: the schedule "${match[1]}" runs more than once a day`);
    }
  }
});

test('the site check and deploy run on Linux; Windows is kept only for the builder checks that need it', () => {
  const windows = readdirSync(dir)
    .filter((file) => /\.ya?ml$/.test(file))
    .filter((file) => /windows-latest|\$\{\{ matrix\.os \}\}/.test(code(read(file))));
  assert.deepEqual(windows.sort(), ['functions-build-safety.yml', 'payment-monitor.yml']);
});
