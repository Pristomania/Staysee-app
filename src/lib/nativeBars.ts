/**
 * The strips under the phone's clock and its buttons in the Android app (owner's remark of 04.12.2026: white strips at the top and bottom).
 * The app draws the page between the system bars and paints what is behind them itself. The site tells it the colour of the chosen theme
 * (the very background of the page) and whether that page is light, so that the icons of the bars (time, battery) stay readable.
 * Nothing here ever throws into a screen: an older file of the app has no such plugin, and a browser has no bridge at all.
 */
import type { NativeBridge } from './nativeBiometric';

/** The name the plugin of the app is registered under (android-app/.../StaySeeBarsPlugin.java). */
export const NATIVE_BARS_PLUGIN = 'StaySeeBars';

/** Must be the background of each theme in src/context/ThemeContext.tsx (a test compares them). */
const BARS: Record<string, { color: string; light: boolean }> = {
  deep: { color: '#0e1117', light: false },
  light: { color: '#f7f4ef', light: true },
  mist: { color: '#1a1e24', light: false },
};

/** `light: true` is a light page: the icons of the bars are then dark. */
export function barsFor(themeName: string): { color: string; light: boolean } {
  return BARS[themeName] ?? BARS.deep;
}

export async function syncNativeBars(bridge: NativeBridge | null, themeName: string): Promise<boolean> {
  if (!bridge) return false;
  try {
    await bridge.nativePromise(NATIVE_BARS_PLUGIN, 'setColors', { ...barsFor(themeName) });
    return true;
  } catch {
    return false;
  }
}
