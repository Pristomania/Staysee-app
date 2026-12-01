import React from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '../../src/context/ThemeContext';
import { PasswordRecoveryScreen } from '../../src/components/screens/PasswordRecoveryScreen';
import { supabase } from '../../src/lib/supabase';
import '../../src/index.css';

const fixture = document.querySelector('#fixture')!;
const results = document.querySelector('#results')!;
const pause = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms));
const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
const button = (text: string) => [...fixture.querySelectorAll('button')].find(el => el.textContent?.includes(text))!;
document.querySelector<HTMLButtonElement>('#run')!.onclick = async () => {
  if (location.search === '?preview') {
    document.querySelector<HTMLButtonElement>('#run')!.hidden = true;
    (results as HTMLElement).hidden = true;
  }
  const originalReset = supabase.auth.resetPasswordForEmail;
  const originalCaptcha = window.smartCaptcha;
  const originalNow = Date.now;
  let now = originalNow(), requests = 0, renders = 0, destroys = 0, backs = 0;
  let tokenCallback: (token: string) => void = () => {};
  let resolveRequest: (value: { data: Record<string, never>; error: null | { message: string } }) => void = () => {};
  const root = createRoot(fixture);
  try {
    Date.now = () => now;
    supabase.auth.resetPasswordForEmail = ((email: string, options: { captchaToken: string; redirectTo: string }) => {
      check(email === 'fixture@example.invalid', 'wrong email');
      check(options.captchaToken.startsWith('fixture-'), 'missing fresh captcha');
      check(options.redirectTo === location.origin, 'redirect changed');
      requests++;
      return new Promise(resolve => { resolveRequest = resolve; });
    }) as typeof originalReset;
    window.smartCaptcha = {
      render(container, options) { renders++; tokenCallback = options.callback; container.textContent = 'TEST CAPTCHA'; return renders; },
      destroy() { destroys++; }, subscribe() { return () => {}; },
    };
    root.render(<ThemeProvider><PasswordRecoveryScreen initialEmail="fixture@example.invalid" onBack={() => { backs++; }} /></ThemeProvider>);
    await pause();
    check(button('Отправить письмо').disabled, 'submit enabled without captcha');
    tokenCallback('fixture-one'); await pause(); button('Отправить письмо').click(); await pause();
    check(requests === 1 && button('Отправляем').disabled, 'pending submit is not disabled');
    button('Отправляем').click(); check(requests === 1, 'duplicate request');
    resolveRequest({ data: {}, error: null }); await pause();
    check(fixture.querySelector('h1')?.textContent === 'Проверьте почту', 'success must replace form with confirmation');
    check(!fixture.querySelector('form') && !fixture.querySelector('input'), 'form remains on success');
    check(renders === 1 && destroys === 1, 'captcha reloaded after success');
    check(document.activeElement === fixture.querySelector('h1'), 'confirmation heading not focused');
    check(button('Повторить').disabled, 'retry is enabled before cooldown');
    if (location.search === '?preview') { results.textContent = 'Confirmation preview (no email sent)'; return; }
    now += 61000; await pause(1100);
    check(!button('Отправить ещё раз').disabled && renders === 1, 'cooldown should not automatically load captcha');
    button('Отправить ещё раз').click(); await pause();
    check(renders === 2 && button('Отправить письмо').disabled, 'retry must require a fresh token');
    tokenCallback('fixture-two'); await pause(); button('Отправить письмо').click(); await pause();
    resolveRequest({ data: {}, error: { message: 'captcha_failed' } }); await pause();
    check(!!fixture.querySelector('[role="alert"]') && !!fixture.querySelector('form'), 'failure incorrectly confirms success');
    check(renders === 3 && button('Отправить письмо').disabled, 'failure must reset captcha');
    button('Назад ко входу').click(); check(backs === 1, 'back navigation broken');
    results.textContent = 'PASS: success replaces form, no captcha reload; cooldown; fresh retry token; failure; pending duplicate; redirect; back; focus.';
  } catch (error) { results.textContent = 'FAIL: ' + String(error); }
  finally { if (location.search !== '?preview') root.unmount(); supabase.auth.resetPasswordForEmail = originalReset; window.smartCaptcha = originalCaptcha; Date.now = originalNow; }
};
