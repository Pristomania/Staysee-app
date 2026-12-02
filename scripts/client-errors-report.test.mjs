// Run: node --test scripts/client-errors-report.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { renderReport, summarizeReports } from './client-errors-report.mjs';

const row = (over = {}) => ({
  created_at: '2026-12-02T09:00:00Z', kind: 'js_error', fingerprint: 'e0000001', message: 'boom', route: 'chat', build: 'index-A',
  platform: 'android', browser: 'chrome', device: 'phone', install_id: 'i1', effective_type: '4g', details: {}, ...over,
});

test('groups by kind and by error, counts devices not just reports, and ranks by devices', () => {
  const summary = summarizeReports([
    row(), row({ install_id: 'i2' }), row({ install_id: 'i2' }),
    row({ fingerprint: 'e0000002', message: 'other', install_id: 'i1', kind: 'request_failed' }),
  ]);
  assert.equal(summary.total, 4);
  assert.equal(summary.devices, 2);
  assert.deepEqual(summary.byKind, { js_error: 3, request_failed: 1 });
  assert.equal(summary.errors[0].fingerprint, 'e0000001');
  assert.equal(summary.errors[0].reports, 3);
  assert.equal(summary.errors[0].devices, 2);
});

test('tells the slow starts apart by how long the person waited', () => {
  const summary = summarizeReports([
    row({ kind: 'startup_slow', fingerprint: 'e0000003', message: 'first screen shown late', details: { readyMs: 9000 }, install_id: 'i1' }),
    row({ kind: 'startup_slow', fingerprint: 'e0000004', message: 'first screen not shown in 15 s', details: { waitedMs: 15000 }, install_id: 'i2' }),
  ]);
  assert.equal(summary.slowStarts.late, 1);
  assert.equal(summary.slowStarts.never, 1);
});

test('counts by platform and browser, and names the connections', () => {
  const summary = summarizeReports([row(), row({ platform: 'ios', browser: 'safari', install_id: 'i3', effective_type: '3g' })]);
  assert.deepEqual(summary.byPlatform, { android: 1, ios: 1 });
  assert.deepEqual(summary.byBrowser, { chrome: 1, safari: 1 });
  assert.deepEqual(summary.byConnection, { '4g': 1, '3g': 1 });
});

test('the printed report is plain Russian and says so when there is nothing', () => {
  assert.match(renderReport(summarizeReports([]), 24), /за 24 ч ошибок нет/i);
  const text = renderReport(summarizeReports([row(), row({ install_id: 'i2' })]), 24);
  assert.match(text, /всего сообщений: 2/i);
  assert.match(text, /устройств: 2/i);
  assert.match(text, /boom/);
});
