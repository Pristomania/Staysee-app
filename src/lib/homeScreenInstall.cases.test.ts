/** «Добавить на экран телефона» (owner's request of 03.12.2026). Run: npx tsx src/lib/homeScreenInstall.cases.test.ts */
import { HOME_SCREEN_HINT, installWay } from './homeScreenInstall.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const base = { standalone: false, native: false, hasPrompt: false };

// Chrome offered the system window: the button opens it.
assert(installWay({ ...base, userAgent: ANDROID, hasPrompt: true }) === 'prompt', 'Android Chrome with the system offer');
// A phone without the offer (another browser): a short hint where the button is in the menu.
assert(installWay({ ...base, userAgent: ANDROID }) === 'menu', 'Android without the offer: the hint about the menu');
// iPhone has no system window: the hint about «Поделиться».
assert(installWay({ ...base, userAgent: IPHONE }) === 'share', 'iPhone: the hint about Share');
assert(installWay({ ...base, userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' }) === 'share', 'iPad');
// Nothing is shown where it is already done or not needed: in the installed app, in the Android app, on a computer.
assert(installWay({ ...base, userAgent: ANDROID, standalone: true, hasPrompt: true }) === 'none', 'already on the home screen');
assert(installWay({ ...base, userAgent: ANDROID, native: true }) === 'none', 'inside the Android app');
assert(installWay({ ...base, userAgent: DESKTOP }) === 'none', 'a computer: nothing');
assert(installWay({ ...base, userAgent: DESKTOP, hasPrompt: true }) === 'prompt', 'a computer whose browser offers it: the button is fine');
assert(installWay({ ...base, userAgent: '' }) === 'none', 'unknown');

// The words are short, plain and name the real buttons.
assert(HOME_SCREEN_HINT.share.includes('Поделиться') && HOME_SCREEN_HINT.share.includes('На экран'), 'iPhone hint');
assert(HOME_SCREEN_HINT.menu.includes('меню') && HOME_SCREEN_HINT.menu.includes('главный экран'), 'menu hint');

console.log('home screen install: ok');
