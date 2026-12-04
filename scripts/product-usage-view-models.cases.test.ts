import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datePreset, compareMetric, sortedMetrics, usageCsv, errorRatio, presentUsageRow, usageCatalogueRows } from '../src/lib/productUsage/viewModels';
import type { UsageMetric } from '../supabase/functions/_shared/productUsageReport';
const row: UsageMetric = { key: 'a', screen: 'chat', action: 'screen.view', topic: '', example: '', period: '', clicks: 2, views: 3, successes: 0, errors: 0, users: 1 };
test('presets respect Moscow day, leap years and previous month boundaries', () => {
  const now = new Date('2026-11-30T22:30:00Z');
  assert.deepEqual(datePreset('today', now), { since: '2026-12-01', until: '2026-12-01' });
  assert.deepEqual(datePreset('previous-month', now), { since: '2026-11-01', until: '2026-11-30' });
  assert.deepEqual(datePreset('month', new Date('2024-03-01T00:00:00Z')), { since: '2024-03-01', until: '2024-03-01' });
});
test('numeric sorting is stable; missing estimates stay last and rare actions include zeros', () => {
  const rows = [{ ...row, key: 'b', clicks: 4 }, { ...row, key: 'a', clicks: 4 }, { ...row, key: 'c', clicks: 0, users: null }];
  assert.deepEqual(sortedMetrics(rows, 'clicks', 'desc').map(r => r.key), ['a', 'b', 'c']);
  assert.deepEqual(sortedMetrics(rows, 'clicks', 'asc').map(r => r.key), ['c', 'a', 'b']);
  assert.equal(sortedMetrics(rows, 'users', 'asc').at(-1)?.key, 'c');
});
test('ratios require completed actions, sufficient sample and a nonzero comparison base', () => {
  assert.equal(errorRatio({ ...row, clicks: 100, successes: 8, errors: 1 }), null);
  assert.equal(errorRatio({ ...row, action: 'guide.copy', successes: 18, errors: 2 }), 0.1);
  assert.equal(errorRatio({ ...row, action: 'server.payment', successes: 100, errors: 0 }), null);
  assert.equal(compareMetric(2, 0).percent, null);
  assert.equal(compareMetric(5, 4).percent, 25);
});
test('CSV exports the supplied order only and neutralises spreadsheet formula injection', () => {
  const csv = usageCsv([{ ...row, period: '=1+1' }], { since: '2026-11-01', until: '2026-11-02' });
  assert.ok(csv.includes("'=1+1"));
  assert.ok(csv.includes('Europe/Moscow'));
  assert.ok(!csv.includes('user_id') && !csv.includes('email'));
});
test('CSV and screen share the same percentage/comparison presentation with denominators', () => {
  const metric = { ...row, action: 'guide.copy', successes: 18, errors: 2, clicks: 20 };
  const options = { share: true, totals: { ...metric, clicks: 40 }, comparison: true, previous: () => ({ ...metric, clicks: 10 }) };
  const cells = presentUsageRow(metric, options);
  assert.equal(cells[1], '50.0% (20/40)');
  assert.equal(cells[5], '10.0% (2/20)');
  assert.equal(cells[6], '+10 (100.0%)');
  const csv = usageCsv([metric], { view: 'actions', search: 'Копировать', mode: 'popular', sort: 'clicks', direction: 'desc', shares: true }, options);
  for (const cell of cells) assert.ok(csv.includes(cell.replace(/"/g, '""')));
  assert.ok(csv.includes('Копировать') && csv.includes('popular'));
});
test('a server success compares successes rather than its nonexistent clicks', () => {
  const metric = { ...row, action: 'server.payment', successes: 6 };
  const cells = presentUsageRow(metric, { comparison: true, previous: () => ({ ...metric, successes: 3 }) });
  assert.equal(cells[6], '+3 (100.0%)'); assert.equal(cells[3], '—');
});
test('rare inventory covers all screens and shared fixed choices without disabled payment placeholders', () => {
  const rows = usageCatalogueRows({});
  assert.ok(rows.some(r => r.screen === 'login' && r.action === 'PublicLegalLinks.a.1.terms'));
  assert.ok(rows.some(r => r.screen === 'conversation-dynamics' && r.action === 'ConversationHubNav.button.1.memory'));
  assert.ok(rows.some(r => r.action==='TariffsScreen.button.1'));
  assert.ok(rows.some(r => r.action==='TariffsScreen.button.3.basic'));
  assert.ok(rows.some(r => r.action==='TariffsScreen.button.3.premium'));
  assert.ok(!rows.some(r => r.screen === 'greeting' || r.action === 'ConversationHubNav.button.1'));
});
