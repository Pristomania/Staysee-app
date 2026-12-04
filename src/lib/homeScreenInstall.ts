/**
 * «Добавить на главный экран» (owner's request of 03.12.2026, corrected 04.12.2026): a shortcut of the PAGE, not an app.
 * The first version kept a manifest and opened Chrome's own «install» window: on her phone it installed an app («WebAPK»), which she did not
 * ask for. Now there is no manifest and no system window: the button only says where the phone's own button is, and the phone makes a shortcut
 * that opens this page. The APK (a real app, to download) is a different thing with a different button.
 *
 * Numbered steps, by what the phone is and by the browser the person is in (owner's remarks of 04.12.2026: the words did not match what is on the
 * screen): iPhone and iPad in the words of Apple's own guide (Safari, another browser, a window inside another app); Android in the words of the
 * help of Chrome (Chrome, another browser, a window inside another app). For other Android browsers no official steps were found, so none are made up.
 * Nothing is shown where it is not needed: the page is already open from the home screen, it is inside the Android app, or it is a computer.
 */

export type InstallWay = 'share' | 'menu' | 'none';

/** Where the iPhone's person is: Safari itself, another browser (Chrome, Yandex Browser, Firefox...), or a window inside another app (Telegram, Instagram...). */
export type IphoneBrowser = 'safari' | 'other' | 'inapp';

export interface InstallGuide {
  intro: string;
  steps: string[];
}

const OTHER_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|DuckDuckGo|GSA\/|Vivaldi|Brave|Mercury/i;
const INSIDE_APP = /Instagram|FBAN|FBAV|FB_IAB|Line\/|MicroMessenger|VKClient|Telegram|Snapchat|Twitter|TikTok|musical_ly|Pinterest|LinkedInApp|WhatsApp|Viber|OKApp/i;

export function iphoneBrowser(userAgent: string): IphoneBrowser {
  if (INSIDE_APP.test(userAgent)) return 'inapp';
  if (OTHER_BROWSER.test(userAgent)) return 'other';
  // A window inside an app is the engine of Safari without its mark.
  return /Safari\//.test(userAgent) ? 'safari' : 'inapp';
}

/** The steps in Safari follow Apple's guide («Добавление значка сайта на экран «Домой»»). Where the Share button is depends on the layout of the tabs. */
const SAFARI_STEPS = [
  'Нажмите кнопку «Поделиться»: квадрат со стрелкой вверх. Если такой кнопки не видно, нажмите «Меню страницы» (три точки рядом со строкой адреса) и в нём «Поделиться».',
  'Листайте список вниз и нажмите «На экран "Домой"».',
  'Если такого пункта нет, в самом низу списка нажмите «Редактировать действия» и добавьте «На экран "Домой"», затем найдите его в списке.',
  'Если на экране есть «Открыть как веб-приложение»: с этим вариантом страница открывается на весь экран, как приложение, без него в Safari. Оставьте как удобнее.',
  'Нажмите «Добавить». Значок «StaySee» появится на экране «Домой». Если его не видно, пролистайте экраны вправо: он мог встать на следующий экран.',
];

export function iphoneGuide(browser: IphoneBrowser): InstallGuide {
  if (browser === 'other') {
    return {
      intro: 'В этом браузере нужной кнопки может не быть, поэтому надёжнее добавить значок через Safari. Значок открывает эту страницу. Это не скачивание приложения.',
      steps: [
        'Нажмите на строку адреса и скопируйте адрес страницы.',
        'Откройте Safari (значок компаса). Вставьте скопированный адрес в строку и перейдите на страницу.',
        ...SAFARI_STEPS,
      ],
    };
  }
  if (browser === 'inapp') {
    return {
      intro: 'Вы открыли страницу внутри другого приложения (например, Telegram или Instagram). Там значок на экран «Домой» добавить нельзя, сначала откройте страницу в Safari.',
      steps: [
        'Откройте меню страницы (чаще всего три точки или значок компаса в углу окна) и выберите «Открыть в Safari» (в некоторых приложениях «Открыть в браузере»).',
        ...SAFARI_STEPS,
      ],
    };
  }
  return {
    intro: 'Появится значок, который открывает эту страницу. Это не скачивание приложения.',
    steps: SAFARI_STEPS,
  };
}

/** Where the Android person is: Chrome, another browser (Samsung, Yandex, Firefox, Edge, Opera...), or a window inside another app (a web view). */
export type AndroidBrowser = 'chrome' | 'other' | 'inapp';

// Samsung Internet, Edge, Opera and others carry the word «Chrome» in their user agent too: their own marks come first.
const OTHER_ANDROID_BROWSER = /SamsungBrowser|YaBrowser|Firefox|EdgA|OPR\/|Opera|OPT\/|UCBrowser|Vivaldi|DuckDuckGo|MiuiBrowser|HuaweiBrowser|Brave/i;

export function androidBrowser(userAgent: string): AndroidBrowser {
  if (/; wv\)/.test(userAgent) || INSIDE_APP.test(userAgent)) return 'inapp';
  if (OTHER_ANDROID_BROWSER.test(userAgent)) return 'other';
  return /Chrome\//.test(userAgent) ? 'chrome' : 'other';
}

/** The steps in Chrome follow its help («Как создать ярлыки для сайтов в Chrome»); «Не нажимайте «Установить»» is the owner's correction of 04.12.2026 (an app is not wanted). */
const CHROME_STEPS = [
  'Нажмите три точки справа от адресной строки (значок меню).',
  'Выберите «Установить и создать ярлык» (в более старых версиях Chrome этот пункт называется «Добавить на главный экран»).',
  'Нажмите «Создать ярлык». Не нажимайте «Установить»: он ставит сайт как отдельное приложение, а нужен только значок.',
  'Название по умолчанию длинное: сотрите его и напишите «StaySee». Нажмите «Добавить».',
  'Телефон может спросить, куда положить значок: выберите «Добавить автоматически» (или перетащите значок на нужное место).',
  'Значок «StaySee» появится на главном экране. Маленький значок Chrome в углу так и должен быть: страница открывается в Chrome.',
];

export function androidGuide(browser: AndroidBrowser): InstallGuide {
  if (browser === 'other') {
    return {
      intro: 'Название нужного пункта зависит от браузера, а подробного описания для него у меня нет. Надёжнее добавить значок через Chrome. Значок открывает эту страницу. Это не скачивание приложения.',
      steps: [
        'Откройте меню браузера (три точки или три полоски) и поищите пункт «Добавить на главный экран», «Добавить ярлык» или «Добавить страницу в» с выбором «Главный экран». Если он есть, выберите его и подтвердите «Добавить»: на этом всё.',
        'Если такого пункта нет, нажмите на строку адреса и скопируйте адрес страницы, откройте Chrome, вставьте адрес и перейдите на страницу. Дальше шаги ниже.',
        ...CHROME_STEPS,
      ],
    };
  }
  if (browser === 'inapp') {
    return {
      intro: 'Вы открыли страницу внутри другого приложения (например, Telegram или Instagram). Там значок на главный экран добавить нельзя, сначала откройте страницу в браузере.',
      steps: [
        'Откройте меню окна (чаще всего три точки) и выберите «Открыть в браузере» (или «Открыть в Chrome»).',
        ...CHROME_STEPS,
      ],
    };
  }
  return {
    intro: 'Появится значок, который открывает эту страницу. Это не скачивание приложения.',
    steps: CHROME_STEPS,
  };
}

export interface InstallEnv {
  userAgent: string;
  /** The page is open from the home screen (display-mode: standalone, or the iPhone's own flag). */
  standalone: boolean;
  /** The page is inside the Android app. */
  native: boolean;
}

export function installWay(env: InstallEnv): InstallWay {
  if (env.standalone || env.native) return 'none';
  if (/iPhone|iPad|iPod/i.test(env.userAgent)) return 'share';
  if (/Android/i.test(env.userAgent)) return 'menu';
  return 'none';
}

// ── In the browser ───────────────────────────────────────────────────────────

export function isNativeApp(): boolean {
  const capacitor = (typeof window === 'undefined' ? undefined : (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor);
  return typeof capacitor?.isNativePlatform === 'function' && capacitor.isNativePlatform() === true;
}

export function currentInstallWay(): InstallWay {
  if (typeof window === 'undefined') return 'none';
  let standalone = false;
  try {
    standalone = window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as unknown as { standalone?: boolean }).standalone === true;
  } catch {
    standalone = false;
  }
  return installWay({ userAgent: navigator.userAgent ?? '', standalone, native: isNativeApp() });
}

/** The steps for this phone and this browser, or null where nothing is shown. */
export function guideFor(way: InstallWay, userAgent: string): InstallGuide | null {
  if (way === 'share') return iphoneGuide(iphoneBrowser(userAgent));
  if (way === 'menu') return androidGuide(androidBrowser(userAgent));
  return null;
}

export function currentInstallGuide(): InstallGuide | null {
  return guideFor(currentInstallWay(), typeof navigator === 'undefined' ? '' : (navigator.userAgent ?? ''));
}
