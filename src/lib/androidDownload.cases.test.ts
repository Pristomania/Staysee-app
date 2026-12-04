/**
 * The button «Скачать приложение для Android» (04.12.2026): shown only on an Android phone in a browser, and only when the site really has the file.
 * Run: npx tsx src/lib/androidDownload.cases.test.ts
 */
import { ANDROID_APK_PATH, ANDROID_INFO_PATH, androidDownloadWanted, loadAndroidInfo, parseAndroidInfo } from './androidDownload.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function main() {
  assert(ANDROID_APK_PATH === '/downloads/staysee-android.apk' && ANDROID_INFO_PATH === '/downloads/android.json', 'the two files the deploy puts on the site');

  // ── Who is offered it ─────────────────────────────────────────────────────────────────────────────────
  assert(androidDownloadWanted({ userAgent: ANDROID_CHROME, native: false }), 'an Android phone in a browser');
  assert(!androidDownloadWanted({ userAgent: ANDROID_CHROME, native: true }), 'not inside the app that was downloaded already');
  assert(!androidDownloadWanted({ userAgent: IPHONE, native: false }), 'an iPhone cannot install it');
  assert(!androidDownloadWanted({ userAgent: WINDOWS, native: false }), 'a computer has no use for it');
  assert(!androidDownloadWanted({ userAgent: '', native: false }), 'an unknown device');

  // ── What the deploy writes ────────────────────────────────────────────────────────────────────────────
  const good = parseAndroidInfo('{"version":"1.0.8","size":4404019}');
  assert(good !== null && good.version === '1.0.8' && good.megabytes === 4.2, 'version and size in megabytes, one decimal');
  assert(parseAndroidInfo('{"version":"1.0.8","size":10}')?.megabytes === 0.1, 'never shown as 0 MB');
  for (const bad of ['', 'not json', '<!doctype html><html></html>', '[]', 'null', '{}', '{"version":"1.0.8"}', '{"version":"1.0.8","size":0}', '{"version":"1.0.8","size":-5}', '{"version":"1.0.8","size":"big"}', '{"version":"","size":5}', '{"version":"<b>","size":5}', '{"version":1,"size":5}']) {
    assert(parseAndroidInfo(bad) === null, `not a file description: ${bad}`);
  }

  // ── Does the site have it ─────────────────────────────────────────────────────────────────────────────
  const answers = (status: number, body: string, contentType = 'application/json'): typeof fetch =>
    (async () => new Response(body, { status, headers: { 'content-type': contentType } })) as typeof fetch;
  assert((await loadAndroidInfo(answers(200, '{"version":"1.0.8","size":4404019}')))?.version === '1.0.8', 'the file is there');
  assert((await loadAndroidInfo(answers(404, 'not found'))) === null, 'no file: no button');
  // The web server answers any missing address with the start page: that is not a file.
  assert((await loadAndroidInfo(answers(200, '<!doctype html><html></html>', 'text/html'))) === null, 'the start page in place of the file: no button');
  assert((await loadAndroidInfo((async () => { throw new Error('offline'); }) as typeof fetch)) === null, 'no connection: no button, no error');

  let asked: { url: string; init?: RequestInit } | null = null;
  await loadAndroidInfo((async (url: RequestInfo | URL, init?: RequestInit) => { asked = { url: String(url), init }; return new Response('{}', { status: 200 }); }) as typeof fetch);
  assert(asked !== null && (asked as { url: string }).url === ANDROID_INFO_PATH && (asked as { init?: RequestInit }).init?.cache === 'no-store', 'asks for the real current file, not a kept one');

  console.log('All androidDownload cases passed.');
}

void main();
