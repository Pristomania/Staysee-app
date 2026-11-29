import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usageRange, buildUsageReport } from './productUsageReport.ts';
import { parseAdminRequest, adminRpcCall } from './adminGuard.ts';
const row = { day: '2026-11-27', screen: 'main', action: 'screen.view', outcome: 'view', topic: '', example: '', tier: 'free', device: 'phone', technical: false, version: 'v1', amount: 4, users: { '1': 5 } };
const params = { since: '2026-11-27', until: '2026-11-28', include_technical: false, screen: '', tier: '', device: '' };
test('admin product statistics is separate from existing per-person usage, with bounded valid dates', () => {
  const parsed = parseAdminRequest({ action: 'product_usage', params });
  assert.ok(parsed.ok);
  if (parsed.ok) assert.equal(adminRpcCall(parsed.action, parsed.params, 'admin').name, 'admin_product_usage');
  assert.equal(parseAdminRequest({ action: 'product_usage', params: { ...params, since: '2026-02-30' } }).ok, false);
  assert.equal(parseAdminRequest({ action: 'product_usage', params: { ...params, since: '2025-01-01' } }).ok, false);
  assert.equal(parseAdminRequest({ action: 'usage', params: { user_id: '11111111-1111-4111-8111-111111111111' } }).ok, true);
});
test('date range is inclusive and the previous interval has the same number of days', () => {
  assert.deepEqual(usageRange('2026-11-27', '2026-11-28'), { since: '2026-11-27', until: '2026-11-28', previousSince: '2026-11-25', previousUntil: '2026-11-26', days: 2 });
  assert.equal(usageRange('2026-11-28', '2026-11-27'), null);
});
test('report excludes technical people and merges unique sketches rather than summing people', () => {
  const report = buildUsageReport({ rows: [row, { ...row, day: '2026-11-28', amount: 2 }, { ...row, amount: 100, technical: true }], meta: {} }, params);
  assert.equal(report.current[0].views, 6); assert.equal(report.current[0].users, 1);
  assert.ok(!JSON.stringify(report).includes('"users":{"'));
});
test('small sensitive groups are never returned; device/tariff filters cannot unmask them', () => {
  const report = buildUsageReport({ rows: [{ ...row, screen: 'conversation-guide', action: 'guide.copy', outcome: 'click', topic: 'tired', example: 'rest' }], meta: {} }, params);
  assert.ok(!JSON.stringify(report).includes('tired') && !JSON.stringify(report).includes('rest'));
  assert.equal(report.current[0].clicks, 4);
});
test('unknown versions do not produce fake unique sums and invalid rows do not become metrics', () => {
  const report = buildUsageReport({ rows: [row, { ...row, version: 'v2' }, { ...row, amount: -1 }], meta: {} }, params);
  assert.equal(report.current[0].users, null); assert.equal(report.current[0].views, 8);
});
test('dates and sensitive details have their own comparable previous groupings; clipped weeks are labelled', () => {
  const five = { '1': 3, '2': 4, '3': 2, '4': 1, '5': 5 };
  const r = { ...row, screen: 'conversation-guide', action: 'guide.copy', outcome: 'click', topic: 'tired', example: 'rest', users: five };
  const report = buildUsageReport({ rows: [r, { ...r, day: '2026-11-25', amount: 2 }], meta: {} }, { ...params, granularity: 'week' });
  assert.equal(report.previousDetails?.[0].clicks, 2);
  assert.match(report.timeline[0].period, /часть периода/);
  assert.equal(report.previousTimeline?.[0].clicks, 2);
});
