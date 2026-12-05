import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import { roomDeletedLoginText } from '../../lib/roomCopy';
import { AUTH_NOTICE_COPY, forgetAuthCallbackNotice, peekAuthCallbackNotice } from '../../lib/authCallbackNotice';
import { forgetRoomDeletedNotice, peekRoomDeletedNotice } from '../../lib/roomDeletedNotice';
import { APP_CODE_EXHAUSTED_COPY, forgetAppCodeNotice, peekAppCodeNotice } from '../../lib/appLockSession';
import { Eye, EyeOff, Mail, Lock } from 'lucide-react';
import { ACCENT_TEXT_CLASS, AppContainer, LAYOUT_FORM_INNER_CLASS } from '../layout';
import { PublicLegalLinks } from '../legal/PublicLegalLinks';
import { HomeScreenInstall } from '../HomeScreenInstall';
import { AndroidAppDownload } from '../AndroidAppDownload';
import { PasswordRecoveryScreen } from './PasswordRecoveryScreen';
import { SmartCaptcha } from '../auth/SmartCaptcha';
import { signInGuardKind, signInGuardMessage } from '../../lib/signInGuard';
import { SignupSentCard } from '../auth/SignupSentCard';
import { forgetSignupSentNotice, peekSignupSentNotice } from '../../lib/signupSentNotice';

export function LoginScreen() {
  const { signIn } = useAuth();
  const { navigateTo } = useApp();
  const { theme } = useTheme();
  // Just registered: «Проверьте почту» with the address filled in. A person who comes back from the letter's link sees the
  // «Почта подтверждена» line instead, so the card gives way to it.
  const [sentNotice, setSentNotice] = useState(() => (peekAuthCallbackNotice() ? null : peekSignupSentNotice()));
  const [email, setEmail] = useState(sentNotice?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // Signed in to a deleted room a moment ago and brought back here: the message with the day the address opens again.
  const [error, setError] = useState<string | null>(() => {
    const deleted = peekRoomDeletedNotice();
    return deleted ? roomDeletedLoginText(deleted.availableFrom) : null;
  });
  // After the link in the confirmation email: one line saying the address is confirmed (or the link is used up).
  const [info, setInfo] = useState<string | null>(() => {
    const notice = peekAuthCallbackNotice();
    if (notice) return AUTH_NOTICE_COPY[notice];
    return peekAppCodeNotice() ? APP_CODE_EXHAUSTED_COPY : null;
  });
  // The person came back from the letter's link («Почта подтверждена» took the place of the card): the note about the sent letter is over.
  useEffect(() => { if (!sentNotice) forgetSignupSentNotice(); }, [sentNotice]);
  // Shown once: forgotten as soon as the screen is up, so a later visit to this screen does not repeat it.
  useEffect(() => {
    forgetAuthCallbackNotice();
    forgetRoomDeletedNotice();
    forgetAppCodeNotice();
  }, []);
  const [loading, setLoading] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);
  // After 3 wrong passwords the server asks the "I am not a robot" check; each proof works once.
  const [needCheck, setNeedCheck] = useState(false);
  const [checkToken, setCheckToken] = useState('');
  const [checkReset, setCheckReset] = useState(0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const { error } = await signIn(email, password, needCheck ? checkToken : undefined);
      if (error) {
        const guard = signInGuardKind(error);
        if (guard === 'closed') setNeedCheck(false);
        else if (guard || needCheck) setNeedCheck(true);
        if (guard !== 'closed') { setCheckToken(''); setCheckReset((n) => n + 1); }
        setError(
          error.message === 'room_deleted'
            ? roomDeletedLoginText((error as Error & { availableFrom?: string | null }).availableFrom)
            : signInGuardMessage(error, true) ?? 'Не удалось войти. Проверьте email и пароль.',
        );
        // Shown right here: the copy noted for a return trip is not needed.
        forgetRoomDeletedNotice();
      }
    } finally {
      setLoading(false);
    }
  };

  if (showRecovery) return <PasswordRecoveryScreen initialEmail={email} onBack={() => setShowRecovery(false)} />;

  return (
    <div className={`min-h-screen ${theme.bg} flex flex-col`}>
      <AppContainer className="flex-1 flex flex-col py-10 sm:py-12">
        <button data-usage-id="LoginScreen.button.1"
          type="button"
          onClick={() => navigateTo('welcome')}
          className={`self-start mb-5 sm:mb-6 ${theme.textMuted} transition-opacity duration-300 opacity-70 hover:opacity-100 text-lg`}
          aria-label="Назад"
        >
          ←
        </button>

        <div className={`flex-1 flex flex-col justify-center pb-6 ${LAYOUT_FORM_INNER_CLASS}`}>

          {sentNotice ? <SignupSentCard notice={sentNotice} /> : (
          <div className="text-center mb-10 sm:mb-12">
            <p className={`${theme.textPrimary} text-[19px] sm:text-[22px] font-light leading-[1.75] tracking-tight`}>
              Иногда человеку важнее
            </p>
            <p className={`${theme.textPrimary} text-[19px] sm:text-[22px] font-light leading-[1.75] tracking-tight`}>
              не получить ответ,
            </p>
            <p className={`${theme.textPrimary} text-[19px] sm:text-[22px] font-light leading-[1.75] tracking-tight`}>
              а наконец <span className={ACCENT_TEXT_CLASS}>услышать</span> <span className={ACCENT_TEXT_CLASS}>себя</span>.
            </p>
          </div>
          )}

          <form data-usage-id="LoginScreen.form.2" onSubmit={handleSubmit} className="space-y-3.5">
            <div className="relative">
              <Mail className={`absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 ${theme.textMuted}`} strokeWidth={1.5} />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`
                  w-full border rounded-xl py-3.5 pl-11 pr-4 outline-none transition-all duration-200 font-light text-sm
                  ${theme.inputBg} ${theme.inputBorder} ${theme.inputBorderFocus} ${theme.inputText} ${theme.inputPlaceholder}
                `}
                placeholder="Email"
                required
              />
            </div>

            <div className="relative">
              <Lock className={`absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 ${theme.textMuted}`} strokeWidth={1.5} />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`
                  w-full border rounded-xl py-3.5 pl-11 pr-11 outline-none transition-all duration-200 font-light text-sm
                  ${theme.inputBg} ${theme.inputBorder} ${theme.inputBorderFocus} ${theme.inputText} ${theme.inputPlaceholder}
                `}
                placeholder="Пароль"
                required
              />
              <button data-usage-id="LoginScreen.button.3"
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className={`absolute right-4 top-1/2 -translate-y-1/2 ${theme.textMuted} transition-colors duration-200`}
              >
                {showPassword
                  ? <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                  : <Eye className="w-4 h-4" strokeWidth={1.5} />}
              </button>
            </div>

            {needCheck && (
              <div className={theme.textSecondary}><SmartCaptcha onToken={setCheckToken} resetKey={checkReset} /></div>
            )}

            {error && (
              <p className="text-red-400/75 text-xs font-light pt-0.5 text-center">{error}</p>
            )}
            {info && (
              <p className={`${theme.textSecondary} text-xs font-light pt-0.5 text-center`}>{info}</p>
            )}

            <button data-usage-id="LoginScreen.button.4" type="button" disabled={loading} onClick={() => setShowRecovery(true)}
              className={`w-full text-center ${theme.textMuted} text-xs font-light underline underline-offset-2 decoration-dotted`}>
              Забыли пароль?
            </button>

            <button data-usage-id="LoginScreen.button.5"
              type="submit"
              disabled={loading || (needCheck && !checkToken)}
              className={`
                w-full py-4 rounded-xl border transition-all duration-300 mt-1 disabled:opacity-50
                ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover}
              `}
            >
              <span className={`${theme.btnText} font-light text-sm tracking-widest`}>
                {loading ? '·  ·  ·' : 'Войти'}
              </span>
            </button>
          </form>

          <div className={`my-8 sm:my-9 h-px ${theme.divider} opacity-40`} />

          <div className="text-center space-y-2">
            <p className={`${theme.textMuted} text-xs font-light`}>Впервые здесь?</p>
            <button data-usage-id="LoginScreen.button.6"
              type="button"
              onClick={() => { forgetSignupSentNotice(); setSentNotice(null); navigateTo('register'); }}
              className={`${theme.textSecondary} text-sm font-light underline underline-offset-4 decoration-dotted transition-opacity duration-200 hover:opacity-80`}
            >
              Создать своё пространство
            </button>
          </div>

          <HomeScreenInstall variant="link" />
          <AndroidAppDownload variant="link" />

        </div>
        <PublicLegalLinks className={theme.textSecondary} />
      </AppContainer>
    </div>
  );
}
