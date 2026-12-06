import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import { Eye, EyeOff, Mail, Lock } from 'lucide-react';
import { mapSignUpError } from '../../lib/authErrors';
import { fetchMailDelayMinutes, mailDelayNotice } from '../../lib/authMailDelay';
import { supabase } from '../../lib/supabase';
import { rememberSignupSentNotice } from '../../lib/signupSentNotice';
import { forgetReferralInvitation, readReferralInvitation } from '../../lib/referralViewModel';
import { ROOM_COPY } from '../../lib/roomCopy';
import { takeRegisterDraft } from '../../lib/registerDraft';
import { PublicDocumentLink } from '../legal/PublicLegalLinks';
import { OFFER_META } from '../../content/legal/offer';
import { CONSENT_META } from '../../content/legal/consent';
import { AGE_18_META } from '../../lib/consents';
import { ACCENT_TEXT_CLASS, AppContainer, LAYOUT_FORM_INNER_CLASS } from '../layout';
import { PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT } from '../../lib/passwordRules';
import { SmartCaptcha } from '../auth/SmartCaptcha';
import { CONSENT_TICK_BOX_CLASS, CONSENT_TICK_ZONE_CLASS } from '../auth/consentTick';
import { MarketingConsentControl } from '../marketing/MarketingConsentControl';
import { EMAIL_MARKETING_META } from '../../content/marketingConsent';

export function RegisterScreen() {
  const { signUp } = useAuth();
  const { navigateTo } = useApp();
  const { theme } = useTheme();
  // What was typed before a document was opened (see lib/registerDraft.ts).
  const [draft] = useState(() => takeRegisterDraft());
  const [email, setEmail] = useState(draft?.email ?? '');
  const [password, setPassword] = useState(draft?.password ?? '');
  const [confirmPassword, setConfirmPassword] = useState(draft?.confirmPassword ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaReset, setCaptchaReset] = useState(0);
  const [confirmedAge18, setConfirmedAge18] = useState(draft?.confirmedAge18 ?? false);
  const [acceptedTerms, setAcceptedTerms] = useState(draft?.acceptedTerms ?? false);
  const [acceptedPd, setAcceptedPd] = useState(draft?.acceptedPd ?? false);
  const [acceptedMarketing, setAcceptedMarketing] = useState(draft?.acceptedMarketing ?? false);

  const canSubmit = confirmedAge18 && acceptedTerms && acceptedPd && !!captchaToken && !loading;

  // The captcha is put on the page only once the three required agreements are ticked, and then stays (owner, 06.12.2026, twice: a tap on
  // the second tick set the captcha by itself and for a few seconds no tick answered). While the person ticks, nothing of the captcha is
  // on the page that a finger could reach.
  const [captchaWanted, setCaptchaWanted] = useState(false);
  const agreementsDone = confirmedAge18 && acceptedTerms && acceptedPd;
  useEffect(() => { if (agreementsDone) setCaptchaWanted(true); }, [agreementsDone]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!confirmedAge18) {
      setError(ROOM_COPY.age18Required);
      return;
    }
    if (!acceptedTerms) {
      setError('Нужно принять публичную оферту');
      return;
    }
    if (!acceptedPd) {
      setError('Нужно дать согласие на обработку персональных данных');
      return;
    }
    if (password !== confirmPassword) { setError('Пароли не совпадают'); return; }
    if (password.length < PASSWORD_MIN_LENGTH) { setError(PASSWORD_TOO_SHORT); return; }
    if (!captchaToken) { setError('Пройдите проверку «Я не робот».'); return; }
    setLoading(true);
    try {
      // The code of the invitation link, kept by this browser (lib/referralViewModel.ts). It travels with the sign-up, so the
      // database links the new account to the inviter at once. This attribution is not acceptance of referral rules.
      let invitation: string | null = null;
      try { invitation = readReferralInvitation(window.localStorage); } catch { /* Blocked storage never stops a registration. */ }
      // What the person agreed to: the version and the hash of the exact texts the app shows.
      const result = await signUp(email, password, {
        terms: { version: OFFER_META.version, sha256: OFFER_META.sha256 },
        pd_processing: { version: CONSENT_META.version, sha256: CONSENT_META.sha256 },
        // The tick that the person is 18 or older (it is checked above): recorded like the other two.
        age_18: AGE_18_META,
        ...(acceptedMarketing?{email_marketing:EMAIL_MARKETING_META}:{}),
      }, captchaToken, invitation);
      if (result.error) {
        setError(mapSignUpError(result.error.message));
        return;
      }
      if (result.status === 'already_registered') {
        setError(ROOM_COPY.roomExistsEmail);
        return;
      }
      // The account is made: the code of the link has done its work and is not offered to the next registration.
      try { forgetReferralInvitation(window.localStorage); } catch { /* Blocked storage never stops a registration. */ }
      if (result.status === 'confirm_email') {
        // The account exists and the letter is on its way: the person must see that something happened. The next screen is the
        // sign-in one with «Проверьте почту» on top and the address filled in; the form they filled in is not left behind.
        // A letter over our sending limit waits in a queue: say so, with the time, so the person does not ask again.
        const delay = mailDelayNotice(await fetchMailDelayMinutes((name) => supabase.rpc(name)));
        rememberSignupSentNotice({ email: email.trim(), delay });
        navigateTo('login', { replace: true });
        return;
      }
      // status === 'session' — App переключит экран на main
    } catch {
      setError(mapSignUpError('auth_timeout'));
    } finally {
      setLoading(false);
      setCaptchaToken('');
      setCaptchaReset(n => n + 1);
    }
  };

  return (
    <div className={`min-h-screen ${theme.bg} flex flex-col`}>
      <AppContainer className="flex-1 flex flex-col py-8 sm:py-10">
        <button data-usage-id="RegisterScreen.button.1"
          type="button"
          onClick={() => navigateTo('login')}
          className={`self-start mb-6 sm:mb-8 ${theme.textMuted} transition-opacity duration-300 opacity-70 hover:opacity-100 text-lg`}
        >
          ←
        </button>

        <div className={`flex-1 flex flex-col justify-center pb-6 ${LAYOUT_FORM_INNER_CLASS}`}>

        <div className="text-center mb-6 sm:mb-8">
          <h1 className={`${theme.textPrimary} text-[19px] sm:text-xl font-light leading-[1.75] tracking-tight mb-2`}>
            Создаём <span className={ACCENT_TEXT_CLASS}>пространство</span>.
          </h1>
          <p className={`${theme.textSecondary} text-sm font-light leading-[1.75] opacity-90`}>
            Ваше личное место для беседы.
          </p>
          <p className={`mt-4 text-sm font-light ${theme.textMuted}`}>
            {ROOM_COPY.alreadyHaveRoom}{' '}
            <button data-usage-id="RegisterScreen.button.2" type="button" onClick={() => navigateTo('login')}
              className={`${theme.textSecondary} underline underline-offset-4 decoration-dotted hover:opacity-80`}>
              Войти
            </button>
          </p>
        </div>

        {/* Form */}
        <form data-usage-id="RegisterScreen.form.2" onSubmit={handleSubmit} className="space-y-3.5">
          {/* Email */}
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

          {/* Password */}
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
            <button data-usage-id="RegisterScreen.button.3"
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className={`absolute right-4 top-1/2 -translate-y-1/2 ${theme.textMuted} transition-colors duration-200`}
            >
              {showPassword
                ? <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                : <Eye className="w-4 h-4" strokeWidth={1.5} />}
            </button>
          </div>

          {/* Confirm password */}
          <div className="relative">
            <Lock className={`absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 ${theme.textMuted}`} strokeWidth={1.5} />
            <input
              type={showConfirmPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={`
                w-full border rounded-xl py-3.5 pl-11 pr-11 outline-none transition-all duration-200 font-light text-sm
                ${theme.inputBg} ${theme.inputBorder} ${theme.inputBorderFocus} ${theme.inputText} ${theme.inputPlaceholder}
              `}
              placeholder="Повторите пароль"
              required
            />
            <button data-usage-id="RegisterScreen.button.4"
              type="button"
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              className={`absolute right-4 top-1/2 -translate-y-1/2 ${theme.textMuted} transition-colors duration-200`}
            >
              {showConfirmPassword
                ? <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                : <Eye className="w-4 h-4" strokeWidth={1.5} />}
            </button>
          </div>

          <label className="flex items-start gap-3 pt-1 cursor-pointer group">
            <span className={CONSENT_TICK_ZONE_CLASS}><input data-usage-id="RegisterScreen.input.5"
              type="checkbox"
              checked={confirmedAge18}
              onChange={(e) => setConfirmedAge18(e.target.checked)}
              className={CONSENT_TICK_BOX_CLASS}
            /></span>
            <span className={`${theme.textMuted} text-xs font-light leading-[1.65] group-hover:opacity-90`}>
              {ROOM_COPY.age18Confirm}
            </span>
          </label>

          <label className="flex items-start gap-3 cursor-pointer group">
            <span className={CONSENT_TICK_ZONE_CLASS}><input data-usage-id="RegisterScreen.input.6"
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className={CONSENT_TICK_BOX_CLASS}
            /></span>
            <span className={`${theme.textMuted} text-xs font-light leading-[1.65] group-hover:opacity-90`}>
              Я принимаю{' '}
              <PublicDocumentLink
                document="terms"
                pinned
                className={`${theme.textSecondary} underline underline-offset-2 decoration-dotted`}
              >
                публичную оферту
              </PublicDocumentLink>
              {' '}и ознакомлен(а) с{' '}
              <PublicDocumentLink
                document="policy"
                pinned
                className={`${theme.textSecondary} underline underline-offset-2 decoration-dotted`}
              >
                политикой обработки персональных данных
              </PublicDocumentLink>
              .
            </span>
          </label>

          <label className="flex items-start gap-3 cursor-pointer group">
            <span className={CONSENT_TICK_ZONE_CLASS}><input data-usage-id="RegisterScreen.input.7"
              type="checkbox"
              checked={acceptedPd}
              onChange={(e) => setAcceptedPd(e.target.checked)}
              className={CONSENT_TICK_BOX_CLASS}
            /></span>
            <span className={`${theme.textMuted} text-xs font-light leading-[1.65] group-hover:opacity-90`}>
              Даю{' '}
              <PublicDocumentLink
                document="consent"
                pinned
                className={`${theme.textSecondary} underline underline-offset-2 decoration-dotted`}
              >
                согласие на обработку персональных данных
              </PublicDocumentLink>
              .
            </span>
          </label>

          <MarketingConsentControl checked={acceptedMarketing} onChange={setAcceptedMarketing}/>

          {error && (
            <p className="text-red-400/75 text-xs font-light pt-0.5">{error}</p>
          )}

          {captchaWanted
            ? <div className={theme.textSecondary}><SmartCaptcha onToken={setCaptchaToken} resetKey={captchaReset} /></div>
            : <div aria-hidden="true" style={{ height: 120 }} />}
          {/* Submit */}
          <button data-usage-id="RegisterScreen.button.9"
            type="submit"
            disabled={!canSubmit}
            className={`
              w-full py-4 rounded-xl border transition-all duration-300 mt-1 disabled:opacity-50
              ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover}
            `}
          >
            <span className={`${theme.btnText} font-light text-sm tracking-widest`}>
              {loading ? '·  ·  ·' : 'Создать своё пространство'}
            </span>
          </button>
        </form>



        </div>
      </AppContainer>
    </div>
  );
}
