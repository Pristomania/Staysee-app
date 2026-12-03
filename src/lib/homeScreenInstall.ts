/**
 * «Добавить на главный экран» (owner's request of 03.12.2026, corrected 04.12.2026): a shortcut of the PAGE, not an app.
 * The first version kept a manifest and opened Chrome's own «install» window: on her phone it installed an app («WebAPK»), which she did not
 * ask for. Now there is no manifest and no system window: the button only says where the phone's own button is, and the phone makes a shortcut
 * that opens this page. The APK (a real app, to download) is a different thing with a different button.
 *
 * Two hints, by what the phone is: iPhone and iPad (the button is under «Поделиться»), another phone (the menu of the browser).
 * Nothing is shown where it is not needed: the page is already open from the home screen, it is inside the Android app, or it is a computer.
 */

export type InstallWay = 'share' | 'menu' | 'none';

export const HOME_SCREEN_HINT = {
  share: 'В Safari нажмите «Поделиться» внизу экрана и выберите «На экран «Домой»». Появится значок, который открывает эту страницу. Это не скачивание приложения.',
  menu: 'Откройте меню браузера (три точки) и выберите «Добавить на главный экран». Появится значок, который открывает эту страницу. Это не скачивание приложения.',
} as const;

export interface InstallEnv {
  userAgent: string;
  /** The page is open from the home screen (display-mode: standalone, or the iPhone's own flag). */
  standalone: boolean;
  /** The page is inside the Android app. */
  native: boolean;
}

export function installWay(env: InstallEnv): InstallWay {
  if (env.standalone || env.native) return 'none';
  if (/iPhone|iPad|iPod/i.test(env.userAgent)) return 'share';
  if (/Android/i.test(env.userAgent)) return 'menu';
  return 'none';
}

// ── In the browser ───────────────────────────────────────────────────────────

export function isNativeApp(): boolean {
  const capacitor = (typeof window === 'undefined' ? undefined : (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor);
  return typeof capacitor?.isNativePlatform === 'function' && capacitor.isNativePlatform() === true;
}

export function currentInstallWay(): InstallWay {
  if (typeof window === 'undefined') return 'none';
  let standalone = false;
  try {
    standalone = window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as unknown as { standalone?: boolean }).standalone === true;
  } catch {
    standalone = false;
  }
  return installWay({ userAgent: navigator.userAgent ?? '', standalone, native: isNativeApp() });
}
