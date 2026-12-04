/** «Добавить на главный экран»: a shortcut of the page, never an app (owner's correction of 04.12.2026). Run: npx tsx src/lib/homeScreenInstall.cases.test.ts */
import { androidBrowser, androidGuide, installWay, iphoneBrowser, iphoneGuide } from './homeScreenInstall.ts';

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

// ── Android: which browser the person is in ────────────────────────────────
const SAMSUNG = 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36';
const YANDEX_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 YaBrowser/24.10.0.0 Mobile Safari/537.36';
const FIREFOX_ANDROID = 'Mozilla/5.0 (Android 14; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0';
const EDGE_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 EdgA/130.0.0.0';
const OPERA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 OPR/80.0.0.0';
const WEBVIEW_ANDROID = 'Mozilla/5.0 (Linux; Android 10; SM-A505F; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36';
const INSTAGRAM_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 Instagram 330.0.0.12.114 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 7; panther; panther; ru_RU)';
assert(androidBrowser(ANDROID) === 'chrome', 'Chrome');
assert(androidBrowser(SAMSUNG) === 'other', 'Samsung Internet carries the word Chrome too, but it is another browser');
assert(androidBrowser(YANDEX_ANDROID) === 'other', 'Yandex Browser');
assert(androidBrowser(FIREFOX_ANDROID) === 'other', 'Firefox');
assert(androidBrowser(EDGE_ANDROID) === 'other', 'Edge');
assert(androidBrowser(OPERA_ANDROID) === 'other', 'Opera');
assert(androidBrowser(WEBVIEW_ANDROID) === 'inapp', 'a window inside an app (the engine of Android, mark «wv»)');
assert(androidBrowser(INSTAGRAM_ANDROID) === 'inapp', 'Instagram');

// ── Android: the guide, in the words of the help of Chrome ──────────────────
const chrome = androidGuide('chrome');
const chromeText = chrome.steps.join(' ');
assert(chrome.intro.includes('Это не скачивание приложения'), 'says it is not a download');
for (const word of ['три точки', 'Установить и создать ярлык', 'Создать ярлык', 'Добавить', 'StaySee']) {
  assert(chromeText.includes(word), `Chrome steps name «${word}»`);
}
assert(chromeText.includes('Добавить на главный экран'), 'the older name of the same item is named, for an older Chrome');
assert(chromeText.includes('Не нажимайте «Установить»'), 'the app install is not what is wanted (owner\'s correction of 04.12.2026)');
assert(chromeText.includes('Добавить автоматически'), 'the phone may ask where to put the icon');
assert(chrome.steps.length >= 5 && chrome.steps.every((step) => step.length > 10), 'whole steps');

const otherAndroid = androidGuide('other');
assert(otherAndroid.steps[0].includes('Добавить на главный экран') && otherAndroid.steps[0].includes('Добавить ярлык'), 'another browser: look for the item by its usual names');
assert(otherAndroid.steps[1].includes('Chrome') && otherAndroid.steps[1].includes('скопируйте'), 'and if there is none, copy the address and open it in Chrome');
assert(otherAndroid.steps.slice(-chrome.steps.length).join('|') === chrome.steps.join('|'), 'then the steps of Chrome, to the end');

const inappAndroid = androidGuide('inapp');
assert(inappAndroid.intro.includes('внутри другого приложения'), 'says where the person is');
assert(inappAndroid.steps[0].includes('Открыть в браузере'), 'inside another app: first open it in the browser');
assert(inappAndroid.steps.slice(-chrome.steps.length).join('|') === chrome.steps.join('|'), 'then the steps of Chrome');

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
