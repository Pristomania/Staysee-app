/**
 * «Вышла новая версия приложения» inside the Android app (owner's question of 04.12.2026: «can't the app just update itself?»).
 * Android lets nobody but a store install over an app without a tap, so the app notices the new file itself and takes the person to it
 * in one tap; the phone then asks once «Install?». Run: npx tsx src/lib/androidUpdate.cases.test.ts
 */
import {
  ANDROID_UPDATE_PLUGIN,
  LATER_FOR_MS,
  checkForAppUpdate,
  isNewerBuild,
  laterKey,
  offerWanted,
  openAppFile,
  rememberLater,
  readLater,
} from './androidUpdate.ts';
import type { NativeBridge } from './nativeBiometric.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

type Call = { plugin: string; method: string; options?: Record<string, unknown> };

function bridgeAnswering(answers: Record<string, unknown>, calls: Call[] = []): NativeBridge {
  return {
    nativePromise(plugin, method, options) {
      calls.push({ plugin, method, options });
      if (method in answers) {
        const answer = answers[method];
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      }
      return Promise.reject(new Error(`no such method ${method}`));
    },
  };
}

function fetchGiving(body: string, ok = true): typeof fetch {
  return (async () => ({ ok, text: async () => body })) as unknown as typeof fetch;
}

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

async function main() {
  assert(ANDROID_UPDATE_PLUGIN === 'StaySeeUpdate', 'the name the plugin is registered under on the Android side');

  // ── which file is newer ────────────────────────────────────────────────────
  assert(isNewerBuild('1.0.10', '1.0.11') === true, 'the next build is newer');
  assert(isNewerBuild('1.0.9', '1.0.10') === true, 'numbers, not letters: 10 is more than 9');
  assert(isNewerBuild('1.0.11', '1.0.11') === false, 'the same file is not an update');
  assert(isNewerBuild('1.0.12', '1.0.11') === false, 'an older file on the site never takes the app back');
  assert(isNewerBuild('1.1.0', '1.0.99') === false, 'compared part by part');
  assert(isNewerBuild(null, '1.0.11') === false, 'an app that does not know its own version is not nagged');
  assert(isNewerBuild('1.0.10', null) === false, 'no file on the site');
  assert(isNewerBuild('1.0', '1.0.1') === true, 'a shorter number is compared as if it ended with zeros');
  assert(isNewerBuild('debug', '1.0.11') === false, 'not a version');

  // ── the offer ──────────────────────────────────────────────────────────────
  const day = LATER_FOR_MS;
  assert(offerWanted({ installed: '1.0.10', available: '1.0.11', later: null, now: 1000 }) === true, 'a new file and nobody said «later»');
  assert(offerWanted({ installed: '1.0.11', available: '1.0.11', later: null, now: 1000 }) === false, 'nothing new');
  assert(offerWanted({ installed: '1.0.10', available: '1.0.11', later: { version: '1.0.11', at: 1000 }, now: 1000 + day - 1 }) === false, '«later» holds for a day');
  assert(offerWanted({ installed: '1.0.10', available: '1.0.11', later: { version: '1.0.11', at: 1000 }, now: 1000 + day }) === true, 'then it asks again');
  assert(offerWanted({ installed: '1.0.10', available: '1.0.12', later: { version: '1.0.11', at: 1000 }, now: 2000 }) === true, '«later» was for another file: a newer one is offered at once');
  assert(offerWanted({ installed: '1.0.10', available: '1.0.11', later: { version: '1.0.11', at: 5000 }, now: 1000 }) === false, 'a clock that went back does not make «later» expire');

  // ── «later» is remembered on the phone ─────────────────────────────────────
  const store = memoryStorage();
  assert(readLater(store) === null, 'nothing remembered at first');
  rememberLater(store, '1.0.11', 777);
  const later = readLater(store);
  assert(later?.version === '1.0.11' && later.at === 777, 'what was said is read back');
  store.setItem(laterKey, 'not json');
  assert(readLater(store) === null, 'a spoiled note is nothing');
  store.setItem(laterKey, JSON.stringify({ version: 5, at: 'x' }));
  assert(readLater(store) === null, 'a note of the wrong shape is nothing');
  const broken = { getItem: () => { throw new Error('closed'); }, setItem: () => { throw new Error('closed'); }, removeItem: () => {} };
  assert(readLater(broken) === null, 'a closed storage does not throw into the page');
  rememberLater(broken, '1.0.11', 1);

  // ── checking: what the app has and what the site has ───────────────────────
  const siteInfo = JSON.stringify({ version: '1.0.11', size: 6_300_000 });
  const found = await checkForAppUpdate(bridgeAnswering({ version: { name: '1.0.10', code: 10 } }), fetchGiving(siteInfo));
  assert(found?.version === '1.0.11' && found.megabytes === 6, 'a new file: its version and size (6 MB, not 6.0)');

  assert((await checkForAppUpdate(bridgeAnswering({ version: { name: '1.0.11', code: 11 } }), fetchGiving(siteInfo))) === null, 'the same file: nothing');
  assert((await checkForAppUpdate(bridgeAnswering({ version: { name: '1.0.12', code: 12 } }), fetchGiving(siteInfo))) === null, 'a newer app than the site: nothing');
  assert((await checkForAppUpdate(null, fetchGiving(siteInfo))) === null, 'in a browser there is nothing to update');
  assert((await checkForAppUpdate(bridgeAnswering({ version: new Error('no such plugin (an older file of the app)') }), fetchGiving(siteInfo))) === null, 'the file of the app without the plugin: not asked');
  assert((await checkForAppUpdate(bridgeAnswering({ version: { name: 7 } }), fetchGiving(siteInfo))) === null, 'a strange answer of the plugin is no version');
  assert((await checkForAppUpdate(bridgeAnswering({ version: { name: '1.0.10' } }), fetchGiving('<!doctype html>'))) === null, 'the start page the web server gives for a missing file is not a description');
  assert((await checkForAppUpdate(bridgeAnswering({ version: { name: '1.0.10' } }), fetchGiving(siteInfo, false))) === null, 'no description on the site');
  const noNet = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
  assert((await checkForAppUpdate(bridgeAnswering({ version: { name: '1.0.10' } }), noNet)) === null, 'no connection never throws into the page');

  // ── taking the person to the file ──────────────────────────────────────────
  const calls: Call[] = [];
  assert((await openAppFile(bridgeAnswering({ download: {} }, calls), 'https://app.stayseeai.online')) === true, 'opened');
  assert(
    calls.length === 1 && calls[0].plugin === 'StaySeeUpdate' && calls[0].method === 'download' && calls[0].options?.url === 'https://app.stayseeai.online/downloads/staysee-android.apk',
    'the plugin gets the address of the file of the same site the page was loaded from',
  );
  assert((await openAppFile(null, 'https://app.stayseeai.online')) === false, 'no bridge, no opening');
  assert((await openAppFile(bridgeAnswering({ download: new Error('no browser') }), 'https://app.stayseeai.online')) === false, 'a phone that cannot open it says so');

  console.log('All androidUpdate cases passed.');
}

void main();
