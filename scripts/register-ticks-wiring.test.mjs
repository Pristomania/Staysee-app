// The ticks of the registration form are big enough for a thumb (owner, 06.12.2026). The real-browser check is
// scripts/check-register-ticks-browser.mjs; this keeps the four ticks on the shared sizes so a new one does not return to 16 pixels.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r/g, '');
const register = read('../src/components/screens/RegisterScreen.tsx');
const marketing = read('../src/components/marketing/MarketingConsentControl.tsx');
const sizes = read('../src/components/auth/consentTick.ts');

test('the shared tick is 20 pixels inside a 40 pixel touch area that does not move the rows', () => {
  assert.match(sizes, /CONSENT_TICK_BOX_CLASS = '[^']*\bh-5 w-5\b/);
  assert.match(sizes, /CONSENT_TICK_ZONE_CLASS = '[^']*\bh-10 w-10\b/);
  assert.match(sizes, /CONSENT_TICK_ZONE_CLASS = '[^']*-mt-2\b[^']*|CONSENT_TICK_ZONE_CLASS = '[^']*-mb-3\b/);
});

test('all four ticks of the registration use the shared sizes, none keeps the old 16 pixel square', () => {
  assert.equal((register.match(/CONSENT_TICK_ZONE_CLASS\}>\s*<input/g) ?? []).length, 3);
  assert.equal((register.match(/className=\{CONSENT_TICK_BOX_CLASS\}/g) ?? []).length, 3);
  assert.match(marketing, /CONSENT_TICK_ZONE_CLASS\}><input[\s\S]*?className=\{CONSENT_TICK_BOX_CLASS\}/);
  for (const source of [register, marketing]) assert.doesNotMatch(source, /type="checkbox"[\s\S]{0,300}\bw-4 h-4\b|\bh-4 w-4\b[^"]*accent/);
});
