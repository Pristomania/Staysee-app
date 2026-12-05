// The address the Android app opens (owner's instruction of 04.12.2026: it must be app.stayseeai.online, not staysee.ru, which does not open on some
// Russian networks). Opened at that address the site talks to the proxy of that same address (src/lib/appOrigins.ts), so the address must be one of the
// extra hosts the site knows, and every place of the shell that names the address must say the same.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { EXTRA_APP_HOSTS } from '../src/lib/appOrigins.ts';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');
const APP_URL = 'https://app.stayseeai.online';

describe('the address of the Android app', () => {
  const config = JSON.parse(read('android-app/capacitor.config.json'));

  it('opens app.stayseeai.online', () => {
    assert.equal(config.server.url, APP_URL);
  });

  it('is an address the site itself serves as an app (its database proxy is that address, not staysee.ru)', () => {
    assert.ok(EXTRA_APP_HOSTS.has(new URL(config.server.url).hostname));
  });

  it('still lets the app follow links to the old address and to the payment service (the way back from a payment may name either)', () => {
    for (const host of ['app.stayseeai.online', 'staysee.ru', '*.staysee.ru', 'robokassa.ru', '*.robokassa.ru']) {
      assert.ok(config.server.allowNavigation.includes(host), host);
    }
  });

  // Owner's report of 05.12.2026: the offer opened INSIDE the app, replacing it, with no arrow back, and the swipe closed the app. Capacitor loads inside the
  // window every address listed in allowNavigation and sends all others to the phone's browser, so the public site (the documents) must not be listed.
  it('opens the documents of the public site in the phone browser, never inside the app window', () => {
    const allowed = config.server.allowNavigation;
    for (const host of ['stayseeai.online', '*.stayseeai.online', 'www.stayseeai.online', '*']) {
      assert.ok(!allowed.includes(host), `${host} would load the documents inside the app`);
    }
    // The payment returns name only these two addresses (billingClient.ts, robokassaLiveCheckout.ts): both stay inside the app.
    assert.ok(allowed.includes('staysee.ru') && new URL(config.server.url).hostname === 'app.stayseeai.online');
    // Every document link of the app points at the public site, which is not an app address.
    const site = read('src/lib/publicSite.ts');
    assert.match(site, /PUBLIC_SITE_URL = 'https:\/\/stayseeai\.online'/);
    assert.ok(!allowed.some((host) => new URL(`https://${host.replace(/^\*\./, '')}`).hostname === new URL('https://stayseeai.online').hostname));
  });

  it('says the same everywhere in the shell: the start page, the page without connection and the description', () => {
    assert.match(read('android-app/www/index.html'), /window\.location\.replace\('https:\/\/app\.stayseeai\.online'\)/);
    assert.match(read('android-app/www/offline.html'), /window\.location\.href = 'https:\/\/app\.stayseeai\.online'/);
    assert.match(read('android-app/README.md'), /It opens `https:\/\/app\.stayseeai\.online`/);
  });
});
