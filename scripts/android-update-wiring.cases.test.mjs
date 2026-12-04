// «Вышла новая версия приложения» inside the Android app (04.12.2026). The pieces are checked together: the site notices a newer file and offers it,
// the plugin of the app tells its own version and hands the file to the phone's browser (and only that file, of only our own addresses).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ANDROID_APK_PATH } from '../src/lib/androidDownload.ts';
import { EXTRA_APP_HOSTS } from '../src/lib/appOrigins.ts';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');
const PLUGIN = 'android-app/android/app/src/main/java/ru/staysee/app/StaySeeUpdatePlugin.java';

describe('the update of the Android app', () => {
  it('has a plugin that tells the version of the installed app', () => {
    const plugin = read(PLUGIN);
    assert.match(plugin, /@CapacitorPlugin\(name = "StaySeeUpdate"\)/);
    assert.match(plugin, /@PluginMethod\s+public void version\(PluginCall call\)/);
    assert.match(plugin, /getPackageInfo\(/, 'the version is the one the phone has on record for the app');
    assert.match(plugin, /ret\.put\("name", /);
    assert.match(plugin, /ret\.put\("code", /);
  });

  it('hands to the phone\'s browser only the file of the app, only over https, only from the addresses of the app itself', () => {
    const plugin = read(PLUGIN);
    assert.match(plugin, /@PluginMethod\s+public void download\(PluginCall call\)/);
    assert.match(plugin, /Intent\.ACTION_VIEW/);
    assert.match(plugin, /"https"\.equals\(/, 'no other scheme');
    assert.ok(plugin.includes(`"${ANDROID_APK_PATH}"`), 'the path of the file is the one the site publishes');
    for (const host of ['staysee.ru', ...EXTRA_APP_HOSTS]) {
      if (host === 'staysee.online') continue; // the old stub address is not an address of the app
      assert.ok(plugin.includes(`"${host}"`), `${host} is an address of the app`);
    }
    assert.doesNotMatch(plugin, /getHost\(\)\s*\.\s*(endsWith|startsWith|contains)\(/, 'a host is compared whole: a look-alike address (evil-staysee.ru) is not ours');
    assert.match(plugin, /OWN_HOSTS\.contains\(uri\.getHost\(\)\)/, 'the whole host must be one of the listed ones');
    assert.match(plugin, /uri\.getUserInfo\(\) == null/, 'https://staysee.ru@evil.example/ is not ours');
    assert.match(plugin, /ActivityNotFoundException/, 'a phone without a browser is an answer, not a crash');
  });

  it('is registered before the activity starts, or the bridge would not know the plugin', () => {
    const main = read('android-app/android/app/src/main/java/ru/staysee/app/MainActivity.java');
    const register = main.indexOf('registerPlugin(StaySeeUpdatePlugin.class)');
    const start = main.indexOf('super.onCreate(savedInstanceState)');
    assert.ok(register > 0 && start > register, 'registered before super.onCreate');
  });

  it('is shown by the page once, over every screen, and nowhere but in the app', () => {
    const app = read('src/App.tsx');
    assert.match(app, /import \{ AndroidUpdateNotice \} from '\.\/components\/AndroidUpdateNotice'/);
    assert.match(app, /<AndroidUpdateNotice \/>/);
    const notice = read('src/components/AndroidUpdateNotice.tsx');
    assert.match(notice, /nativeBridge\(\)/, 'only where the app\'s bridge is');
    assert.match(notice, /checkForAppUpdate\(/);
    assert.match(notice, /openAppFile\(/);
    assert.match(notice, /rememberLater\(/);
    assert.match(notice, /visibilitychange/, 'coming back to the app asks the site again');
  });
});
