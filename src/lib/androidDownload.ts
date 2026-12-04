/**
 * «Скачать приложение для Android» (04.12.2026): the file of the Android app (android-app/) is a finished APK that the deploy of the site takes
 * from the release `android-latest` and puts at /downloads/staysee-android.apk, together with a small description next to it
 * (/downloads/android.json: the version and the size in bytes). The button is shown only to an Android phone in a browser, and only when the
 * description is really there: the site is deployed without the file until the first one is published.
 */

export const ANDROID_APK_PATH = '/downloads/staysee-android.apk';
export const ANDROID_INFO_PATH = '/downloads/android.json';

export const ANDROID_DOWNLOAD_HINT =
  'Файл скачивается с нашего сайта, а не из магазина приложений. Телефон спросит разрешение на установку: разрешите его для этого браузера, затем откройте скачанный файл.';

export interface AndroidDownloadInfo {
  version: string;
  megabytes: number;
}

export function androidDownloadWanted(env: { userAgent: string; native: boolean }): boolean {
  return !env.native && /Android/i.test(env.userAgent);
}

export function parseAndroidInfo(text: string): AndroidDownloadInfo | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { version, size } = value as { version?: unknown; size?: unknown };
  if (typeof version !== 'string' || !/^\d+(\.\d+){1,3}$/.test(version)) return null;
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) return null;
  return { version, megabytes: Math.max(0.1, Math.round((size / 1_048_576) * 10) / 10) };
}

/** The description of the file the site has, or null (no file yet, no connection, or the start page that the web server gives for any missing address). */
export async function loadAndroidInfo(fetchImpl: typeof fetch = fetch): Promise<AndroidDownloadInfo | null> {
  try {
    const answer = await fetchImpl(ANDROID_INFO_PATH, { cache: 'no-store' });
    if (!answer.ok) return null;
    return parseAndroidInfo(await answer.text());
  } catch {
    return null;
  }
}
