import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../../context/ThemeContext';

type CaptchaApi = {
  render: (container: HTMLElement, options: { sitekey: string; hl: 'ru'; theme: 'dark' | 'light'; callback: (token: string) => void }) => number;
  destroy: (id: number) => void;
  subscribe: (id: number, event: string, callback: () => void) => () => void;
};
declare global {
  interface Window { smartCaptcha?: CaptchaApi; stayseeCaptchaReady?: () => void }
}
// Public by design; the server key is never part of this bundle.
const SITE_KEY = 'ysc1_vWehS1IJ89CeowgffvnQveUvmfcw0AcZq3uHTKGc1ce04301';
let pending: Promise<CaptchaApi> | undefined;
function loadCaptcha(): Promise<CaptchaApi> {
  if (window.smartCaptcha) return Promise.resolve(window.smartCaptcha);
  if (pending) return pending;
  pending = new Promise<CaptchaApi>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      clearTimeout(timer); script.remove(); delete window.stayseeCaptchaReady;
      pending = undefined; reject(new Error('captcha_unavailable'));
    };
    const timer = window.setTimeout(fail, 15000);
    window.stayseeCaptchaReady = () => {
      if (!window.smartCaptcha) { fail(); return; }
      clearTimeout(timer); delete window.stayseeCaptchaReady; resolve(window.smartCaptcha);
    };
    script.src = 'https://smartcaptcha.cloud.yandex.ru/captcha.js?render=onload&onload=stayseeCaptchaReady';
    script.async = true; script.onerror = fail; document.head.appendChild(script);
  });
  return pending;
}

export function SmartCaptcha({ onToken, resetKey = 0 }: { onToken: (token: string) => void; resetKey?: number }) {
  const { theme } = useTheme();
  const captchaTheme = theme.name === 'light' ? 'light' : 'dark';
  const container = useRef<HTMLDivElement>(null);
  const callback = useRef(onToken);
  callback.current = onToken;
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let cleanup = () => {};
    callback.current(''); setFailed(false); setReady(false);
    loadCaptcha().then(api => {
      if (!active || !container.current) return;
      const id = api.render(container.current, { sitekey: SITE_KEY, hl: 'ru', theme: captchaTheme, callback: token => {
        if (active) { callback.current(token); setFailed(false); }
      } });
      const subscriptions = [
        api.subscribe(id, 'token-expired', () => callback.current('')),
        ...['network-error', 'javascript-error'].map(event => api.subscribe(id, event, () => {
          callback.current(''); setFailed(true);
        })),
      ];
      cleanup = () => { subscriptions.forEach(unsubscribe => unsubscribe()); api.destroy(id); };
      setReady(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; cleanup(); };
  }, [resetKey, attempt, captchaTheme]);
  return (
    <div className="w-full min-w-0 space-y-2">
      <div ref={container} style={{ minHeight: 100, height: 100 }} />
      {!ready && !failed && <p className="text-xs opacity-70" role="status">Загружаем проверку «Я не робот»…</p>}
      {failed && <div className="text-xs" role="alert">
        <p>Не удалось загрузить проверку. Проверьте интернет и попробуйте ещё раз.</p>
        <button data-usage-id="SmartCaptcha.button.1" type="button" className="mt-2 underline" onClick={() => setAttempt(n => n + 1)}>Повторить проверку</button>
      </div>}
    </div>
  );
}
