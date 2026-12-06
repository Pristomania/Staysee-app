// The box «Применить баллы» and the refresh of the price on the payment screen (owner, 06.12.2026, on a new account with no points):
// with a zero balance the box must be inactive, and the refresh must say in words what it refreshes (a bare arrow told nobody).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/components/payments/ReferralBonusChoice.tsx', import.meta.url), 'utf8').replace(/\r/g, '');
const checkout = source.slice(source.indexOf('export function ReferralCheckout'), source.indexOf('export function ReferralRenewalChoice'));

test('the box «Применить баллы» is inactive when there are no points to apply', () => {
  const box = checkout.match(/<input data-usage-id="ReferralBonusChoice\.input\.2"[^>]*>/)?.[0] ?? '';
  assert.ok(box, 'the box is on the screen');
  assert.match(box, /disabled=\{[^}]*canApplyBonuses\(wallet\)/);
});

test('the refresh of the calculation has words next to its arrow, not an arrow alone', () => {
  const button = checkout.match(/<button data-usage-id="ReferralBonusChoice\.button\.3"[\s\S]*?<\/button>/)?.[0] ?? '';
  assert.ok(button, 'the refresh button is on the screen');
  assert.match(button, /<RefreshCw[^>]*\/>\s*(<span[^>]*>)?\s*Обновить расчёт/);
});
