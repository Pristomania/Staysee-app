/**
 * The fingerprint of the Android app on the code lock (owner's request of 04.12.2026). Run: npx tsx src/lib/nativeBiometric.cases.test.ts
 * The site is loaded from the web, so it cannot import the plugin: it speaks to the native side through the bridge the app puts on the page.
 * Here the bridge is a fake that records what was asked.
 */
import { askFingerprint, FINGERPRINT_PLUGIN, fingerprintAvailable, nativeBridge, type NativeBridge } from './nativeBiometric.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

type Call = { plugin: string; method: string; options?: Record<string, unknown> };

function fakeBridge(answers: { check?: unknown; authenticate?: 'ok' | { code: string } | 'throws' | 'weird' }) {
  const calls: Call[] = [];
  const bridge: NativeBridge = {
    nativePromise(plugin, method, options) {
      calls.push({ plugin, method, options });
      if (method === 'checkBiometry') {
        if (answers.check instanceof Error) return Promise.reject(answers.check);
        return Promise.resolve(answers.check);
      }
      if (method === 'internalAuthenticate') {
        if (answers.authenticate === 'throws') throw new Error('the bridge is gone');
        if (answers.authenticate === 'weird') return Promise.reject('plain text');
        if (typeof answers.authenticate === 'object') return Promise.reject(answers.authenticate);
        return Promise.resolve(undefined);
      }
      return Promise.reject(new Error(`unknown method ${method}`));
    },
  };
  return { bridge, calls };
}

const STRONG = { isAvailable: true, strongBiometryIsAvailable: true };

async function main() {
  // ── Where the app is ──────────────────────────────────────────────────────────────────────────────────
  assert(FINGERPRINT_PLUGIN === 'BiometricAuthNative', 'the native name of the plugin (as it is registered in the Android code)');
  assert(nativeBridge({}) === null, 'a browser has no bridge');
  assert(nativeBridge({ Capacitor: {} }) === null, 'a page with a half-made Capacitor is not the app');
  assert(nativeBridge({ Capacitor: { isNativePlatform: () => false, nativePromise: () => Promise.resolve() } }) === null, 'Capacitor on the web is not the app');
  assert(nativeBridge({ Capacitor: { isNativePlatform: () => true } }) === null, 'the app without a way to call the native side');
  const here = { isNativePlatform: () => true, nativePromise: () => Promise.resolve() };
  assert(nativeBridge({ Capacitor: here }) !== null, 'the app');

  // ── Is there a fingerprint to use ─────────────────────────────────────────────────────────────────────
  assert(!(await fingerprintAvailable(null)), 'no bridge: no fingerprint');
  assert(await fingerprintAvailable(fakeBridge({ check: STRONG }).bridge), 'a strong fingerprint is enrolled');
  assert(!(await fingerprintAvailable(fakeBridge({ check: { isAvailable: true, strongBiometryIsAvailable: false } }).bridge)), 'only a weak one (a face): not used for the lock');
  assert(!(await fingerprintAvailable(fakeBridge({ check: { isAvailable: false, strongBiometryIsAvailable: false } }).bridge)), 'nothing enrolled');
  assert(!(await fingerprintAvailable(fakeBridge({ check: new Error('boom') }).bridge)), 'a refusing bridge does not throw');
  assert(!(await fingerprintAvailable(fakeBridge({ check: 'strange' }).bridge)), 'a strange answer is «no»');
  assert(!(await fingerprintAvailable(fakeBridge({ check: null }).bridge)), 'an empty answer is «no»');

  // ── Asking for it ─────────────────────────────────────────────────────────────────────────────────────
  {
    const { bridge, calls } = fakeBridge({ check: STRONG, authenticate: 'ok' });
    assert((await askFingerprint(bridge, 'Откройте приложение')) === 'ok', 'a touch the phone accepted');
    assert(calls.length === 2 && calls[0].method === 'checkBiometry' && calls[1].method === 'internalAuthenticate', 'the plugin is asked what the phone has BEFORE the window (it fails without that)');
    assert(calls.every((call) => call.plugin === FINGERPRINT_PLUGIN), 'both go to the plugin');
    const options = calls[1].options ?? {};
    assert(options.reason === 'Откройте приложение', 'the reason is shown in the system window');
    assert(options.androidBiometryStrength === 1, 'the strong kind only (a fingerprint, not a face the phone calls weak)');
    assert(options.allowDeviceCredential === false, 'the phone own screen password is not a way in here: the code of the app is');
    assert(typeof options.cancelTitle === 'string' && options.cancelTitle.length > 0, 'the button that leaves to the code has a name');
    assert(typeof options.androidTitle === 'string' && options.androidTitle.length > 0, 'the window has a title');
  }
  {
    const { bridge, calls } = fakeBridge({ check: { isAvailable: false, strongBiometryIsAvailable: false }, authenticate: 'ok' });
    assert((await askFingerprint(bridge, 'x')) === 'unavailable', 'nothing enrolled');
    assert(calls.length === 1, 'the window is not opened when there is nothing to touch');
  }
  assert((await askFingerprint(null, 'x')) === 'unavailable', 'no bridge');

  for (const [code, answer] of [
    ['userCancel', 'cancelled'],
    ['systemCancel', 'cancelled'],
    ['appCancel', 'cancelled'],
    ['userFallback', 'cancelled'],
    ['biometryLockout', 'unavailable'],
    ['biometryNotAvailable', 'unavailable'],
    ['biometryNotEnrolled', 'unavailable'],
    ['noDeviceCredential', 'unavailable'],
    ['passcodeNotSet', 'unavailable'],
    ['authenticationFailed', 'failed'],
    ['somethingNew', 'failed'],
  ] as const) {
    const { bridge } = fakeBridge({ check: STRONG, authenticate: { code } });
    assert((await askFingerprint(bridge, 'x')) === answer, `${code} → ${answer}`);
  }
  assert((await askFingerprint(fakeBridge({ check: STRONG, authenticate: 'weird' }).bridge, 'x')) === 'failed', 'a refusal without a code is a failure');
  assert((await askFingerprint(fakeBridge({ check: STRONG, authenticate: 'throws' }).bridge, 'x')) === 'failed', 'a bridge that throws at once never throws into the screen');
  assert((await askFingerprint(fakeBridge({ check: new Error('boom') }).bridge, 'x')) === 'unavailable', 'a bridge that cannot even say what the phone has');

  console.log('All nativeBiometric cases passed.');
}

void main();
