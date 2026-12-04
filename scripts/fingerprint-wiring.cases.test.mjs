// The fingerprint on the code lock of the Android app (04.12.2026): who asks for it, where it can be switched on, and what it must never do.
// The site is loaded from the web inside the app, so it speaks to the native plugin only through the bridge the app puts on the page (src/lib/nativeBiometric.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');

describe('the fingerprint on the code lock', () => {
  it('does not bring the plugin into the site: the page is loaded from the web and only talks to the bridge', () => {
    const pkg = JSON.parse(read('package.json'));
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    assert.ok(!names.some((name) => /biometric|@capacitor\//.test(name)), 'the site must not depend on the plugin or Capacitor');
    assert.doesNotMatch(read('src/lib/nativeBiometric.ts'), /^import .* from ['"][^.]/m, 'the library imports nothing from outside');
  });

  it('opens the lock after a touch, on the screen that asks for the code, only when the person switched it on', () => {
    const gate = read('src/components/appLock/AppLockGate.tsx');
    assert.match(gate, /import \{[^}]*\baskFingerprint\b[^}]*\} from '..\/..\/lib\/nativeBiometric'/);
    assert.match(gate, /hasFingerprint\(window\.localStorage, userId\)/, 'only for the person who chose it on this device');
    assert.match(gate, /Открыть отпечатком/);
    // A touch the phone accepted opens the app the same way a right code does.
    assert.match(gate, /=== 'ok'\)\s*\{?\s*appLockSession\.open\(userId\)/);
    // It is a shortcut, not a way around the code: the code pad and the way back to the password stay.
    assert.match(gate, /<CodePad /);
    assert.match(gate, /Забыли код\? Войти с паролем/);
    // The window is asked for once when the lock closes over the app, not again and again after «cancel».
    assert.match(gate, /askedOnce/);
  });

  it('is switched on in the cabinet, only in the app, only with a code on, and only after one real touch', () => {
    const section = read('src/components/appLock/AppLockSection.tsx');
    assert.match(section, /Открывать отпечатком/);
    assert.match(section, /nativeBridge\(\)/, 'nothing is shown in a browser');
    assert.match(section, /fingerprintAvailable\(/, 'nothing is shown on a phone with no fingerprint enrolled');
    const ask = section.indexOf('askFingerprint(');
    const save = section.indexOf('setFingerprint(window.localStorage, userId, true)');
    assert.ok(ask > 0 && save > ask, 'it is saved as «on» only after the phone accepted a touch');
  });

  it('is not offered as an app download inside the app itself (the shortcut button already hides there)', () => {
    assert.match(read('src/lib/homeScreenInstall.ts'), /env\.standalone \|\| env\.native/);
  });
});
