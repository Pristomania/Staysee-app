// The colour behind the system bars of the Android app follows the theme of the site (04.12.2026). Before, the strips at the top and the bottom were
// the window's own background: white on a phone in light mode, next to a dark page. Here the pieces are checked together: the site tells, the plugin
// of the app listens, the window has a sensible colour before anything is told.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');

describe('the colour behind the system bars of the Android app', () => {
  it('is told by the site whenever the theme is chosen, and again when the app comes back to the front', () => {
    const theme = read('src/context/ThemeContext.tsx');
    assert.match(theme, /import \{[^}]*\bsyncNativeBars\b[^}]*\} from '..\/lib\/nativeBars'/);
    assert.match(theme, /syncNativeBars\(nativeBridge\(\), themeName\)/);
    assert.match(theme, /visibilitychange/, 'the app may reset the colour when the phone turns or changes its own light/dark mode');
  });

  it('is exactly the background of each theme, or the strips would be another shade than the page', async () => {
    const { barsFor } = await import('../src/lib/nativeBars.ts');
    const source = read('src/context/ThemeContext.tsx');
    for (const name of ['deep', 'light', 'mist']) {
      const start = source.indexOf(`name: '${name}',`);
      assert.ok(start > 0, `the theme ${name} exists`);
      const background = /bg: 'bg-\[(#[0-9a-fA-F]{6})\]'/.exec(source.slice(start));
      assert.ok(background, `the theme ${name} has a background of one colour`);
      assert.equal(background[1].toLowerCase(), barsFor(name).color, name);
    }
  });

  it('is set by a small plugin of the app itself, with a colour it has checked', () => {
    const plugin = read('android-app/android/app/src/main/java/ru/staysee/app/StaySeeBarsPlugin.java');
    assert.match(plugin, /@CapacitorPlugin\(name = "StaySeeBars"\)/);
    assert.match(plugin, /@PluginMethod\s+public void setColors\(PluginCall call\)/);
    assert.match(plugin, /\^#\[0-9a-fA-F\]\{6\}\$/, 'only a colour of the form #rrggbb is accepted');
    assert.match(plugin, /runOnUiThread/, 'windows are touched on the main thread');
    assert.match(plugin, /setAppearanceLightStatusBars/);
    assert.match(plugin, /setAppearanceLightNavigationBars/);
    assert.match(plugin, /View decor = window\.getDecorView\(\);\s+decor\.setBackgroundColor\(parsed\);/, 'what is behind the bars is the background of the window itself');
  });

  it('is registered before the activity starts, or the bridge would not know the plugin', () => {
    const main = read('android-app/android/app/src/main/java/ru/staysee/app/MainActivity.java');
    const register = main.indexOf('registerPlugin(StaySeeBarsPlugin.class)');
    const start = main.indexOf('super.onCreate(savedInstanceState)');
    assert.ok(register > 0 && start > register, 'registered before super.onCreate');
  });

  it('has a dark window colour of its own before the site says anything (the first second, and a site that cannot be reached)', () => {
    const styles = read('android-app/android/app/src/main/res/values/styles.xml');
    const block = /<style name="AppTheme\.NoActionBar"[\s\S]*?<\/style>/.exec(styles);
    assert.ok(block);
    assert.match(block[0], /<item name="android:windowBackground">#0e1117<\/item>/);
  });
});
