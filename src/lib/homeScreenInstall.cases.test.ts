/** «Добавить на главный экран»: a shortcut of the page, never an app (owner's correction of 04.12.2026). Run: npx tsx src/lib/homeScreenInstall.cases.test.ts */
import { HOME_SCREEN_HINT, installWay, iphoneBrowser, iphoneGuide } from './homeScreenInstall.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const base = { standalone: false, native: false };

assert(installWay({ ...base, userAgent: ANDROID }) === 'menu', 'Android: the hint about the menu of the browser');
assert(installWay({ ...base, userAgent: IPHONE }) === 'share', 'iPhone: the steps with Share');
assert(installWay({ ...base, userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' }) === 'share', 'iPad');
// Nothing is shown where it is already done or not needed: on the home screen, inside the Android app, on a computer.
assert(installWay({ ...base, userAgent: ANDROID, standalone: true }) === 'none', 'already on the home screen');
assert(installWay({ ...base, userAgent: ANDROID, native: true }) === 'none', 'inside the Android app');
assert(installWay({ ...base, userAgent: DESKTOP }) === 'none', 'a computer: nothing');
assert(installWay({ ...base, userAgent: '' }) === 'none', 'unknown');

// The Android words name the real buttons and say plainly that nothing is downloaded.
assert(HOME_SCREEN_HINT.menu.includes('Это не скачивание приложения'), 'Android: says it is not a download');
assert(HOME_SCREEN_HINT.menu.includes('меню') && HOME_SCREEN_HINT.menu.includes('Добавить на главный экран'), 'menu hint');

// ── iPhone: which browser the person is in ──────────────────────────────────
const CHROME_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1';
const YANDEX_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 YaBrowser/24.10.5.627.10 Mobile/15E148 Safari/605.1';
const FIREFOX_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/131.0 Mobile/15E148 Safari/605.1.15';
const INSTAGRAM_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F90 Instagram 330.0.0.12.114 (iPhone14,5; iOS 17_5; ru_RU; ru; scale=3.00; 1170x2532; 1)';
const WEBVIEW_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
assert(iphoneBrowser(IPHONE) === 'safari', 'Safari');
assert(iphoneBrowser(CHROME_IOS) === 'other', 'Chrome on the iPhone is another browser');
assert(iphoneBrowser(YANDEX_IOS) === 'other', 'Yandex Browser on the iPhone is another browser');
assert(iphoneBrowser(FIREFOX_IOS) === 'other', 'Firefox on the iPhone is another browser');
assert(iphoneBrowser(INSTAGRAM_IOS) === 'inapp', 'a window inside another app');
assert(iphoneBrowser(WEBVIEW_IOS) === 'inapp', 'a page without the Safari mark is a window inside an app');

// ── iPhone: the guide, in the words of Apple's own guide ────────────────────
const safari = iphoneGuide('safari');
const safariText = safari.steps.join(' ');
assert(safari.intro.includes('Это не скачивание приложения'), 'says it is not a download');
for (const word of ['Поделиться', 'Меню страницы', 'На экран "Домой"', 'Редактировать действия', 'Добавить', 'Открыть как веб-приложение']) {
  assert(safariText.includes(word), `Safari steps name «${word}»`);
}
assert(!safariText.includes('внизу экрана'), 'the button is not promised to be at the bottom: with another layout of tabs it is not');
assert(safari.steps.length >= 4 && safari.steps.every((step) => step.length > 10), 'whole steps');

const other = iphoneGuide('other');
assert(/копируйте/i.test(other.steps[0]), 'another browser: first copy the address');
assert(other.steps.some((step) => step.includes('Safari') && step.includes('Вставьте')), 'then paste it into Safari');
assert(other.steps.slice(-safari.steps.length).join('|') === safari.steps.join('|'), 'and then the same steps as in Safari, to the end');

const inapp = iphoneGuide('inapp');
assert(inapp.intro.includes('внутри другого приложения'), 'says where the person is');
assert(inapp.steps[0].includes('Открыть в Safari'), 'inside another app: first open it in Safari');
assert(inapp.steps.slice(-safari.steps.length).join('|') === safari.steps.join('|'), 'then the same steps as in Safari');

console.log('home screen shortcut: ok');
