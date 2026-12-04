/**
 * «Вышла новая версия приложения» inside the Android app (owner's question of 04.12.2026: «can't the app just update itself?»).
 * The site itself always reaches the app at once; only the file of the app (its shell) is new from time to time. Android lets nobody
 * but a store put a new file over an old app without a tap, so the app notices the new file by itself (the site keeps a description
 * of the current one, /downloads/android.json), takes the person to it in one tap, and the phone asks once «Install?».
 * Nothing here ever throws into a screen: an older file of the app has no such plugin, and a browser has no bridge at all.
 */
import { ANDROID_APK_PATH, loadAndroidInfo, type AndroidDownloadInfo } from './androidDownload';
import type { NativeBridge } from './nativeBiometric';

/** The name the plugin of the app is registered under (android-app/.../StaySeeUpdatePlugin.java). */
export const ANDROID_UPDATE_PLUGIN = 'StaySeeUpdate';

/** After «Позже» the same file is not offered again for this long. */
export const LATER_FOR_MS = 24 * 60 * 60 * 1000;
/** Coming back to the app asks the site again, but never more often than this. */
export const CHECK_AGAIN_AFTER_MS = 10 * 60 * 1000;

export const laterKey = 'staysee-android-update-later';

export const ANDROID_UPDATE_COPY = {
  text: 'Вышла новая версия приложения.',
  button: 'Обновить',
  later: 'Позже',
  steps: 'Файл скачивается в браузере. Когда он скачается, нажмите на него и выберите «Установить».',
  failed: 'Не получилось открыть браузер. Откройте наш сайт в браузере телефона и скачайте файл на странице входа.',
  close: 'Понятно',
} as const;

const VERSION = /^\d+(\.\d+){1,3}$/;

function parts(version: string): number[] {
  return version.split('.').map(Number);
}

/** Part by part, as numbers (10 is more than 9); a shorter number counts as if it ended with zeros. Anything unknown is never «newer». */
export function isNewerBuild(installed: string | null, available: string | null): boolean {
  if (!installed || !available || !VERSION.test(installed) || !VERSION.test(available)) return false;
  const have = parts(installed);
  const want = parts(available);
  for (let i = 0; i < Math.max(have.length, want.length); i += 1) {
    const a = have[i] ?? 0;
    const b = want[i] ?? 0;
    if (a !== b) return b > a;
  }
  return false;
}

export interface LaterNote {
  version: string;
  at: number;
}

/** True while a «later» said for this very file is still within its day. A clock that went back does not end it early. */
export function laterHolds(later: LaterNote | null, available: string, now: number): boolean {
  return later !== null && later.version === available && now - later.at < LATER_FOR_MS;
}

export function offerWanted(input: { installed: string | null; available: string | null; later: LaterNote | null; now: number }): boolean {
  if (!input.available || !isNewerBuild(input.installed, input.available)) return false;
  return !laterHolds(input.later, input.available, input.now);
}

type NoteStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readLater(storage: Pick<Storage, 'getItem'>): LaterNote | null {
  try {
    const raw = storage.getItem(laterKey);
    if (!raw) return null;
    const value = JSON.parse(raw) as { version?: unknown; at?: unknown } | null;
    if (!value || typeof value.version !== 'string' || typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
    return { version: value.version, at: value.at };
  } catch {
    return null;
  }
}

export function rememberLater(storage: Pick<NoteStorage, 'setItem'>, version: string, now: number): void {
  try {
    storage.setItem(laterKey, JSON.stringify({ version, at: now }));
  } catch {
    // A closed storage only means the question may come again sooner.
  }
}

/** The version the installed app calls itself, or null (a browser, an older file without the plugin, a strange answer). */
async function installedVersion(bridge: NativeBridge | null): Promise<string | null> {
  if (!bridge) return null;
  try {
    const answer = (await bridge.nativePromise(ANDROID_UPDATE_PLUGIN, 'version')) as { name?: unknown } | null;
    return typeof answer?.name === 'string' && VERSION.test(answer.name) ? answer.name : null;
  } catch {
    return null;
  }
}

/** The file the site has, when it is newer than the app that asks; otherwise null. */
export async function checkForAppUpdate(bridge: NativeBridge | null, fetchImpl: typeof fetch = fetch): Promise<AndroidDownloadInfo | null> {
  const installed = await installedVersion(bridge);
  if (!installed) return null;
  const info = await loadAndroidInfo(fetchImpl);
  return info && isNewerBuild(installed, info.version) ? info : null;
}

/** Hands the file of the same site the page came from to the phone's browser, which downloads it and offers to install it. */
export async function openAppFile(bridge: NativeBridge | null, origin: string): Promise<boolean> {
  if (!bridge) return false;
  try {
    await bridge.nativePromise(ANDROID_UPDATE_PLUGIN, 'download', { url: `${origin}${ANDROID_APK_PATH}` });
    return true;
  } catch {
    return false;
  }
}
