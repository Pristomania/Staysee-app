/**
 * «Добавить на экран телефона» (owner's request of 03.12.2026): not everyone wants to download an app, and a page that sits on the home screen
 * opens like one. Three ways, by what the phone can do:
 *  - prompt: Chrome on Android (and some computers) offered its own window (`beforeinstallprompt`): the button opens it;
 *  - share:  iPhone and iPad have no such window: a short hint where the buttons are;
 *  - menu:   another phone browser: a short hint about its menu.
 * Nothing is shown where it is already done (the page is open from the home screen), inside the Android app, and on a computer without the offer.
 */

export type InstallWay = 'prompt' | 'share' | 'menu' | 'none';

export const HOME_SCREEN_HINT = {
  share: 'В Safari нажмите «Поделиться» внизу экрана и выберите «На экран «Домой»».',
  menu: 'Откройте меню браузера (три точки) и выберите «Добавить на главный экран» или «Установить приложение».',
} as const;

export interface InstallEnv {
  userAgent: string;
  /** The page is open from the home screen (display-mode: standalone, or the iPhone's own flag). */
  standalone: boolean;
  /** The page is inside the Android app. */
  native: boolean;
  /** The browser has handed over its own install window. */
  hasPrompt: boolean;
}

export function installWay(env: InstallEnv): InstallWay {
  if (env.standalone || env.native) return 'none';
  if (env.hasPrompt) return 'prompt';
  if (/iPhone|iPad|iPod/i.test(env.userAgent)) return 'share';
  if (/Android/i.test(env.userAgent)) return 'menu';
  return 'none';
}

// ── In the browser ───────────────────────────────────────────────────────────

/** The window the browser handed over; it can be opened once. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
let version = 0;
const listeners = new Set<() => void>();

function changed(): void {
  version += 1;
  listeners.forEach((listener) => listener());
}

/** Called once when the page is started: Chrome offers the window early, before any screen is drawn. */
export function captureInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    changed();
  });
}

export const homeScreenInstall = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  version: () => version,
};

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
  return installWay({ userAgent: navigator.userAgent ?? '', standalone, native: isNativeApp(), hasPrompt: deferred !== null });
}

/** Opens the browser's own window. True when the person agreed. */
export async function openInstallPrompt(): Promise<boolean> {
  const offer = deferred;
  if (!offer) return false;
  deferred = null;
  changed();
  try {
    await offer.prompt();
    return (await offer.userChoice).outcome === 'accepted';
  } catch {
    return false;
  }
}
