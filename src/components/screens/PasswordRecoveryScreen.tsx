import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Mail } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { supabase } from '../../lib/supabase';
import { mapResetPasswordError, withAuthTimeout } from '../../lib/authErrors';
import { fetchMailDelayMinutes, mailDelayNotice } from '../../lib/authMailDelay';
import { AppContainer, LAYOUT_FORM_INNER_CLASS } from '../layout';
import { PublicLegalLinks } from '../legal/PublicLegalLinks';
import { SmartCaptcha } from '../auth/SmartCaptcha';

export function PasswordRecoveryScreen({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const { theme } = useTheme();
  const [email, setEmail] = useState(initialEmail);
  const [token, setToken] = useState('');
  const [reset, setReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [delayNotice, setDelayNotice] = useState('');
  const [retryAt, setRetryAt] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const confirmationHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!sent) return;
    confirmationHeading.current?.focus();
    const update = () => setSecondsLeft(Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [sent, retryAt]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !token || !email.trim()) return;
    setBusy(true); setError(''); setSent(false); setDelayNotice('');
    try {
      const { error: failure } = await withAuthTimeout(supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin, captchaToken: token,
      }));
      if (failure) setError(mapResetPasswordError(failure.message));
      else {
        // A letter over our sending limit waits in a queue: say so, with the time, so the person does not ask again.
        setDelayNotice(mailDelayNotice(await fetchMailDelayMinutes((name) => supabase.rpc(name))));
        setRetryAt(Date.now() + 60_000);
        setSecondsLeft(60);
        setSent(true);
      }
    } catch { setError('Сервер не ответил вовремя. Попробуйте ещё раз.'); }
    finally { setBusy(false); setToken(''); setReset(n => n + 1); }
  }
  return <div className={`min-h-screen ${theme.bg} flex flex-col`}>
    <AppContainer className="flex-1 flex flex-col py-10 sm:py-12">
      <button data-usage-id="PasswordRecoveryScreen.button.1" type="button" onClick={onBack} className={`self-start mb-6 ${theme.textMuted} text-sm`}>
        ← Назад ко входу
      </button>
      <div className={`flex-1 flex flex-col justify-center pb-6 ${LAYOUT_FORM_INNER_CLASS}`}>
        {sent ? <>
          <h1 ref={confirmationHeading} tabIndex={-1} className={`${theme.textPrimary} text-xl font-light text-center mb-3 outline-none`}>Проверьте почту</h1>
          <p className={`${theme.textSecondary} text-sm font-light text-center mb-7`}>
            {delayNotice
              ? `Если для этого адреса есть аккаунт, ссылка для восстановления пароля уже в очереди. ${delayNotice} Проверьте также папку «Спам».`
              : 'Если для этого адреса есть аккаунт, мы отправили ссылку для восстановления пароля. Проверьте также папку «Спам».'}
          </p>
          <button data-usage-id="PasswordRecoveryScreen.button.2" type="button" onClick={onBack}
            className={`w-full py-4 rounded-xl border ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover}`}>
            <span className={`${theme.btnText} font-light text-sm`}>Вернуться ко входу</span>
          </button>
          <button data-usage-id="PasswordRecoveryScreen.button.3" type="button" disabled={secondsLeft > 0}
            onClick={() => { if (Date.now() >= retryAt) setSent(false); }}
            className={`self-center mt-5 text-sm disabled:opacity-50 ${theme.textSecondary}`}>
            {secondsLeft > 0 ? `Повторить отправку через ${secondsLeft} с` : 'Отправить ещё раз'}
          </button>
        </> : <>
        <h1 className={`${theme.textPrimary} text-xl font-light text-center mb-3`}>Восстановление пароля</h1>
        <p className={`${theme.textSecondary} text-sm font-light text-center mb-7`}>
          Укажите почту своей комнаты. Отправим ссылку для нового пароля.
        </p>
        <form data-usage-id="PasswordRecoveryScreen.form.4" onSubmit={submit} className="space-y-4">
          <div className="relative">
            <Mail className={`absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 ${theme.textMuted}`} strokeWidth={1.5} />
            <input type="email" autoComplete="email" aria-label="Email" placeholder="Email" required
              value={email} onChange={event => { setEmail(event.target.value); setSent(false); }}
              className={`w-full border rounded-xl py-3.5 pl-11 pr-4 outline-none font-light text-sm ${theme.inputBg} ${theme.inputBorder} ${theme.inputBorderFocus} ${theme.inputText} ${theme.inputPlaceholder}`} />
          </div>
          {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
          <div className={theme.textSecondary}><SmartCaptcha onToken={setToken} resetKey={reset} /></div>
          <button data-usage-id="PasswordRecoveryScreen.button.5" type="submit" disabled={busy || !email.trim() || !token}
            className={`w-full py-4 rounded-xl border disabled:opacity-50 ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover}`}>
            <span className={`${theme.btnText} font-light text-sm`}>{busy ? 'Отправляем…' : 'Отправить письмо'}</span>
          </button>
        </form>
        </>}
      </div>
      <PublicLegalLinks className={theme.textSecondary} />
    </AppContainer>
  </div>;
}
