/**
 * The fingerprint of the Android app on the code lock (owner's request of 04.12.2026). The app (android-app/) is a shell around this
 * very site, loaded from the web, so the site cannot import the plugin: it calls the native side through the bridge the app puts on
 * the page (`window.Capacitor`). Nothing here ever throws into a screen: whatever goes wrong is an answer («not available», «failed»),
 * and the code of the app stays the way in.
 */

/** The name the plugin is registered under on the Android side (not the name of the npm package). */
export const FINGERPRINT_PLUGIN = 'BiometricAuthNative';

export interface NativeBridge {
  nativePromise(plugin: string, method: string, options?: Record<string, unknown>): Promise<unknown>;
}

/** ok: the phone accepted a touch; cancelled: the person chose the code; unavailable: nothing to touch right now; failed: the phone did not accept it. */
export type FingerprintAnswer = 'ok' | 'cancelled' | 'unavailable' | 'failed';

/** What the system window says. */
export const FINGERPRINT_WINDOW = {
  title: 'StaySee',
  subtitle: 'Вход по отпечатку пальца',
  cancel: 'Ввести код',
} as const;

const CANCELLED = new Set(['userCancel', 'systemCancel', 'appCancel', 'userFallback']);
const UNAVAILABLE = new Set(['biometryLockout', 'biometryNotAvailable', 'biometryNotEnrolled', 'noDeviceCredential', 'passcodeNotSet']);
/** The plugin's AndroidBiometryStrength.strong: a fingerprint, not a face that the phone itself calls weak. */
const STRONG = 1;

/** The bridge of the app, or null anywhere else (a browser, the site on a computer, a shortcut on the home screen). */
export function nativeBridge(win: object | undefined = typeof window === 'undefined' ? undefined : window): NativeBridge | null {
  const capacitor = (win as { Capacitor?: { isNativePlatform?: () => boolean; nativePromise?: NativeBridge['nativePromise'] } } | undefined)?.Capacitor;
  if (typeof capacitor?.isNativePlatform !== 'function' || capacitor.isNativePlatform() !== true) return null;
  if (typeof capacitor.nativePromise !== 'function') return null;
  const call = capacitor.nativePromise.bind(capacitor);
  return { nativePromise: (plugin, method, options) => call(plugin, method, options) };
}

/** True when a strong fingerprint is enrolled on the phone. */
export async function fingerprintAvailable(bridge: NativeBridge | null): Promise<boolean> {
  if (!bridge) return false;
  try {
    const answer = (await bridge.nativePromise(FINGERPRINT_PLUGIN, 'checkBiometry')) as { strongBiometryIsAvailable?: unknown } | null;
    return answer?.strongBiometryIsAvailable === true;
  } catch {
    return false;
  }
}

/** Opens the system window and waits for the touch. The plugin must be asked what the phone has first: it fails on its own without that. */
export async function askFingerprint(bridge: NativeBridge | null, reason: string): Promise<FingerprintAnswer> {
  if (!(await fingerprintAvailable(bridge)) || !bridge) return 'unavailable';
  try {
    await bridge.nativePromise(FINGERPRINT_PLUGIN, 'internalAuthenticate', {
      reason,
      androidTitle: FINGERPRINT_WINDOW.title,
      androidSubtitle: FINGERPRINT_WINDOW.subtitle,
      cancelTitle: FINGERPRINT_WINDOW.cancel,
      androidBiometryStrength: STRONG,
      // The phone's own screen password is not a way in: the code of the app is.
      allowDeviceCredential: false,
    });
    return 'ok';
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && CANCELLED.has(code)) return 'cancelled';
    if (typeof code === 'string' && UNAVAILABLE.has(code)) return 'unavailable';
    return 'failed';
  }
}
