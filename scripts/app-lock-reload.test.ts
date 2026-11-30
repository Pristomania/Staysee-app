/**
 * The app code is not asked again when the page is loaded anew within five minutes of the person being there (owner's
 * decision of 01.12.2026); after the app is closed or five minutes away it is, as before.
 * Run: npx tsx scripts/app-lock-reload.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const KEY = 'staysee:app-code-open';
const kept = new Map<string, string>();
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => { kept.set(key, value); },
    removeItem: (key: string) => { kept.delete(key); },
  },
});
// A page loaded anew a minute after the person was there.
kept.set(KEY, JSON.stringify({ userId: 'anna', at: Date.now() - 60_000 }));

const load = () => import('../src/lib/appLockSession');

describe('the code after the page is loaded anew', () => {
  it('is not asked within five minutes', async () => {
    const { appLockSession } = await load();
    assert.equal(appLockSession.openFor(), 'anna');
  });

  it('is asked after five minutes, with a clock moved back, and with anything unreadable', async () => {
    const { openedHere } = await load();
    const now = 10_000_000;
    const at = (when: number) => JSON.stringify({ userId: 'anna', at: when });
    assert.equal(openedHere(at(now - (5 * 60_000 - 1)), now), 'anna');
    assert.equal(openedHere(at(now - 5 * 60_000), now), null);
    assert.equal(openedHere(at(now + 60_000), now), null);
    for (const wrong of [null, '', 'rubbish', '{}', '{"userId":5,"at":1}', 'null']) assert.equal(openedHere(wrong, now), null, String(wrong));
  });

  it('notes when the person was last there, not on every touch, and forgets at once when it closes', async () => {
    const { appLockSession } = await load();
    const noted = () => (JSON.parse(kept.get(KEY) ?? 'null') as { userId: string; at: number } | null);
    appLockSession.open('boris');
    assert.equal(noted()?.userId, 'boris');
    const first = noted()!.at;
    appLockSession.seen({ now: first + 1_000 });
    assert.equal(noted()!.at, first, 'a touch a second later writes nothing');
    appLockSession.seen({ now: first + 6_000 });
    assert.equal(noted()!.at, first + 6_000);
    appLockSession.seen({ now: first + 6_500, leaving: true });
    assert.equal(noted()!.at, first + 6_500, 'leaving the page is always noted');
    appLockSession.close();
    assert.equal(kept.has(KEY), false);
    appLockSession.seen({ now: first + 60_000, leaving: true });
    assert.equal(kept.has(KEY), false, 'a locked app notes nothing');
  });

  it('is noted by the screen on a touch and on leaving', () => {
    const gate = readFileSync(new URL('../src/components/appLock/AppLockGate.tsx', import.meta.url), 'utf8');
    assert.match(gate, /const touched = \(\) => \{\s*appLockSession\.seen\(\);/);
    assert.match(gate, /leftAt = Date\.now\(\);\s*appLockSession\.seen\(\{ leaving: true \}\);/);
  });
});
