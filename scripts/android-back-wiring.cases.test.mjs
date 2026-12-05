// The swipe or button "back" of the Android app (owner's report of 05.12.2026: opening the offer from the tariffs left no arrow back, and the swipe
// closed the whole app; opening the app again showed the offer). The shell does not carry @capacitor/app, so nothing handled "back" and the system closed
// the activity from every screen. MainActivity now hands "back" to the page history of the site, and lets the system close the app only when there is
// no page left. The Java cannot be run here (the "Build Android app" workflow compiles it on the pull request), so this test keeps its shape.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');
const activity = read('android-app/android/app/src/main/java/ru/staysee/app/MainActivity.java');

describe('the back gesture of the Android app', () => {
  it('is handled by a callback registered on the activity', () => {
    assert.match(activity, /import androidx\.activity\.OnBackPressedCallback;/);
    assert.match(activity, /getOnBackPressedDispatcher\(\)\.addCallback\(this, new OnBackPressedCallback\(true\)/);
    assert.match(activity, /public void handleOnBackPressed\(\)/);
  });

  it('goes back in the page history of the site when there is a page to go back to', () => {
    assert.match(activity, /import android\.webkit\.WebView;/);
    assert.match(activity, /getBridge\(\)\.getWebView\(\)/);
    assert.match(activity, /webView\.canGoBack\(\)/);
    assert.match(activity, /webView\.goBack\(\)/);
    // The step back happens only after the question, and ends the handling: the app must not also close.
    const handler = activity.slice(activity.indexOf('handleOnBackPressed'));
    assert.ok(handler.indexOf('canGoBack') < handler.indexOf('goBack()'));
    assert.match(handler.slice(handler.indexOf('goBack()')), /^goBack\(\);\s*return;/);
  });

  it('lets the system close the app only when there is nothing left to go back to, and listens again afterwards', () => {
    const handler = activity.slice(activity.indexOf('handleOnBackPressed'));
    const afterGoBack = handler.slice(handler.indexOf('return;'));
    const off = afterGoBack.indexOf('setEnabled(false)');
    const system = afterGoBack.indexOf('getOnBackPressedDispatcher().onBackPressed()');
    const on = afterGoBack.indexOf('setEnabled(true)');
    assert.ok(off >= 0 && system > off && on > system, 'switch off, hand to the system, switch on again');
  });

  it('is registered after the bridge exists, so the page can be asked', () => {
    assert.ok(activity.indexOf('super.onCreate(savedInstanceState)') < activity.indexOf('addCallback'));
  });
});
