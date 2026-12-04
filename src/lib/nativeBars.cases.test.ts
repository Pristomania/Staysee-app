/**
 * The strips under the phone's clock and its buttons in the Android app (owner's remark of 04.12.2026: white strips at the top and bottom).
 * The app draws its page between the system bars and paints what is behind them itself; it must be the colour of the chosen theme, and the
 * icons of the bars must stay readable on it. Run: npx tsx src/lib/nativeBars.cases.test.ts
 */
import { barsFor, syncNativeBars, NATIVE_BARS_PLUGIN } from './nativeBars.ts';
import type { NativeBridge } from './nativeBiometric.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function main() {
  assert(NATIVE_BARS_PLUGIN === 'StaySeeBars', 'the name the plugin is registered under on the Android side');

  assert(JSON.stringify(barsFor('deep')) === JSON.stringify({ color: '#0e1117', light: false }), 'a dark theme: dark strips, light icons');
  assert(JSON.stringify(barsFor('mist')) === JSON.stringify({ color: '#1a1e24', light: false }), 'the other dark theme');
  assert(JSON.stringify(barsFor('light')) === JSON.stringify({ color: '#f7f4ef', light: true }), 'the light theme: light strips, DARK icons (light: true means a light page)');
  assert(barsFor('nonsense').color === '#0e1117', 'an unknown theme name falls back to the default one');

  const calls: { plugin: string; method: string; options?: Record<string, unknown> }[] = [];
  const bridge: NativeBridge = {
    nativePromise(plugin, method, options) {
      calls.push({ plugin, method, options });
      return Promise.resolve(undefined);
    },
  };
  assert((await syncNativeBars(bridge, 'light')) === true, 'sent');
  assert(calls.length === 1 && calls[0].plugin === 'StaySeeBars' && calls[0].method === 'setColors', 'one call, to the plugin of the app');
  assert(calls[0].options?.color === '#f7f4ef' && calls[0].options?.light === true, 'with the colour and the kind of icons');

  assert((await syncNativeBars(null, 'deep')) === false, 'in a browser there is nothing to tell');
  const refusing: NativeBridge = { nativePromise: () => Promise.reject(new Error('no such plugin (an older file of the app)')) };
  assert((await syncNativeBars(refusing, 'deep')) === false, 'an older app without the plugin does not throw into the page');
  const throwing: NativeBridge = { nativePromise: () => { throw new Error('gone'); } };
  assert((await syncNativeBars(throwing, 'deep')) === false, 'a bridge that throws at once does not throw into the page');

  console.log('All nativeBars cases passed.');
}

void main();
