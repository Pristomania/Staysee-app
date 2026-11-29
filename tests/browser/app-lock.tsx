import { createRoot } from 'react-dom/client';
import { AppLockGate } from '../../src/components/appLock/AppLockGate';
import { AppLockSection } from '../../src/components/appLock/AppLockSection';
import { ThemeProvider } from '../../src/context/ThemeContext';
import { appLockSession } from '../../src/lib/appLockSession';
import '../../src/index.css';

// The code on the app, as the cabinet and the whole app wire it. The result lands in window.__lockResult.

const USER = 'browser-check';
let passwordAsked = 0;
const onPassword = async () => { passwordAsked += 1; };

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <AppLockGate userId={USER} onPassword={onPassword}>
      <div className="p-4">
        <textarea data-secret className="text-black" defaultValue="моя беседа" />
        <AppLockSection userId={USER} cardClass="rounded-xl border" onPassword={onPassword} />
      </div>
    </AppLockGate>
  </ThemeProvider>,
);

const pause = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));
const lock = () => document.querySelector('[data-app-lock]');
const section = () => document.querySelector<HTMLElement>('[data-app-lock-section]')!;
const check = (yes: unknown, message: string) => { if (!yes) throw Error(message); };
const until = async (done: () => unknown, message: string) => {
  for (let i = 0; i < 60; i += 1) {
    if (done()) return;
    await pause(100);
  }
  throw Error(message);
};
async function type(root: Element, code: string) {
  for (const digit of code) {
    [...root.querySelectorAll<HTMLButtonElement>('[data-code-pad] button')].find((b) => b.textContent === digit)!.click();
    await pause(30);
  }
  await pause(500);
}

async function run() {
  const passed: string[] = [];
  const done = (value: unknown) => { (window as unknown as { __lockResult: unknown }).__lockResult = value; };
  try {
    localStorage.clear();
    sessionStorage.clear();
    await pause();
    check(!lock() && section().textContent!.includes('выключен'), 'код есть до того, как его поставили');

    section().querySelector('button')!.click();
    await pause();
    await type(section(), '4821');
    check(section().textContent!.includes('Повторите код'), 'не просит повторить');
    await type(section(), '4822');
    await until(() => section().textContent!.includes('Коды не совпали'), 'разные коды приняты');
    await type(section(), '4821');
    await type(section(), '4821');
    await until(() => section().textContent!.includes('Код включён'), 'код не включился');
    check(!lock() && section().textContent!.includes('включён'), 'закрылось сразу после установки');
    passed.push('код ставится с повтором и не спрашивается сразу');

    appLockSession.close();
    await pause();
    check(lock(), 'после нового открытия не спрашивает');
    check(document.querySelector('[data-secret]')!.closest('[inert]'), 'под замком можно нажимать');
    if (location.search.includes('hold')) return done({ ok: true, held: true });
    passed.push('при открытии закрыто, приложение под замком недоступно');

    await type(lock()!, '0000');
    await until(() => lock()?.textContent?.includes('Осталось попыток: 4'), 'нет счёта попыток');
    await type(lock()!, '4821');
    await until(() => !lock(), 'верный код не открыл');
    check(!document.querySelector('[inert]'), 'приложение осталось недоступным');
    passed.push('неверный код считается, верный открывает');

    // Five minutes away from the app, by the clock.
    let shown: DocumentVisibilityState = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => shown });
    const real = Date.now;
    shown = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    Date.now = () => real() + 60_000;
    shown = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await pause();
    check(!lock(), 'спросил после минуты отсутствия');
    Date.now = real;
    shown = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    Date.now = () => real() + 6 * 60_000;
    shown = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await pause();
    Date.now = real;
    check(lock(), 'не спросил после 5 минут отсутствия');
    passed.push('после 5 минут отсутствия спрашивает, после минуты нет');

    for (let i = 0; i < 4; i += 1) await type(lock()!, '1111');
    check(passwordAsked === 0, 'пароль раньше пятой ошибки');
    await type(lock()!, '1111');
    await until(() => passwordAsked === 1, 'после пятой ошибки не ушло на пароль');
    check(sessionStorage.getItem('staysee:app-code-notice') === '1', 'нет сообщения для экрана входа');
    passed.push('пятая ошибка ведёт на вход с паролем');

    done({ ok: true, passed });
  } catch (error) {
    done({ ok: false, passed, error: String(error) });
  }
}
void run();
