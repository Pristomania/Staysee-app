import { Fingerprint } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTheme } from '../../context/ThemeContext';
import { AWAY_LOCK_MS, checkAppCode, hasAppCode, hasFingerprint, shouldAskAfterAway, shouldOfferAppCode, skipAppCodeOffer } from '../../lib/appLock';
import { appLockSession, rememberAppCodeNotice } from '../../lib/appLockSession';
import { askFingerprint, nativeBridge } from '../../lib/nativeBiometric';
import { CodePad } from './CodePad';
import { NewCode } from './NewCode';
import { ProductUsageScreenView } from '../ProductUsageScreenView';

/**
 * Covers the app while it waits for the person's code: when the app is opened, after five minutes away from it and after
 * five minutes without a touch (a page loaded anew within those five minutes does not ask, appLockSession.ts). The app underneath stays as it was and cannot be reached. To a person who has no
 * code on this device and has not said no, it first offers to set one (right after registration, owner's request).
 */
export function AppLockGate(props: {
  userId: string | null;
  /** Signs the person out: the password is then the only way in. */
  onPassword(): Promise<void>;
  /** false while something else must be done first (a new password after the link from a letter). */
  offer?: boolean;
  children: ReactNode;
}) {
  const { userId, onPassword, offer = true, children } = props;
  const { theme } = useTheme();
  const openFor = useSyncExternalStore(appLockSession.subscribe, appLockSession.openFor);
  const locked = !!userId && openFor !== userId && hasAppCode(window.localStorage, userId);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Looks again when a code is saved or the offer is answered: both are written to the device, not to this screen.
  useSyncExternalStore(appLockSession.subscribe, appLockSession.version);
  // A browser that cannot keep the answer: not asked again until the next sign-in.
  const [gaveUp, setGaveUp] = useState<string | null>(null);
  useEffect(() => setGaveUp(null), [userId]);
  const offering = !!userId && offer && !locked && gaveUp !== userId && shouldOfferAppCode(window.localStorage, userId);
  const covered = locked || offering;
  const under = useRef<HTMLDivElement>(null);
  // The fingerprint (Android app only, and only for a person who switched it on in the cabinet): a quicker way to the same lock.
  const touchable = locked && !!userId && hasFingerprint(window.localStorage, userId) && nativeBridge() !== null;
  const touching = useRef(false);
  const askedOnce = useRef(false);

  useEffect(() => {
    const element = under.current;
    if (!element) return;
    if (covered) {
      element.setAttribute('inert', '');
      (document.activeElement as HTMLElement | null)?.blur?.();
    } else {
      element.removeAttribute('inert');
      setProblem(null);
    }
  }, [covered]);

  // While open: ask again after a long absence, and after a long time without a touch.
  useEffect(() => {
    if (!userId || locked) return;
    let leftAt: number | null = null;
    let idle: number | undefined;
    const lockIfCoded = () => {
      if (hasAppCode(window.localStorage, userId)) appLockSession.close();
    };
    const touched = () => {
      appLockSession.seen();
      window.clearTimeout(idle);
      idle = window.setTimeout(lockIfCoded, AWAY_LOCK_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        leftAt = Date.now();
        appLockSession.seen({ leaving: true });
        return;
      }
      // Timers sleep with the page, so the absence is measured by the clock.
      if (shouldAskAfterAway(leftAt, Date.now())) lockIfCoded();
      leftAt = null;
      touched();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    for (const name of events) window.addEventListener(name, touched, { capture: true, passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    touched();
    return () => {
      window.clearTimeout(idle);
      for (const name of events) window.removeEventListener(name, touched, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [userId, locked]);

  async function withFingerprint() {
    if (!userId || touching.current) return;
    touching.current = true;
    try {
      const answer = await askFingerprint(nativeBridge(), 'Приложение закрыто кодом.');
      if (answer === 'ok') {
        appLockSession.open(userId);
      } else if (answer === 'unavailable') {
        setProblem('Отпечаток сейчас не работает. Введите код.');
      } else if (answer === 'failed') {
        setProblem('Отпечаток не подошёл. Введите код.');
      }
    } finally {
      touching.current = false;
    }
  }

  // The window is asked for once when the lock closes over the app (a cancel leaves the code and the button), not again and again.
  useEffect(() => {
    if (!locked) {
      askedOnce.current = false;
      return;
    }
    if (touchable && !askedOnce.current) {
      askedOnce.current = true;
      void withFingerprint();
    }
    // withFingerprint reads only refs and the user; it is made anew on every render on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, touchable]);

  /** «Пропустить», or a code that could not be kept. */
  function noCode(user: string) {
    skipAppCodeOffer(window.localStorage, user);
    if (shouldOfferAppCode(window.localStorage, user)) setGaveUp(user);
    appLockSession.codeSaved();
  }

  async function withPassword() {
    setBusy(true);
    try {
      await onPassword();
    } finally {
      setBusy(false);
    }
  }

  async function enter(code: string) {
    if (!userId || busy) return;
    setBusy(true);
    const answer = await checkAppCode(window.localStorage, userId, code);
    if (answer.state === 'right' || answer.state === 'none') {
      setBusy(false);
      appLockSession.open(userId);
      return;
    }
    if (answer.state === 'wrong') {
      setBusy(false);
      setProblem(`Неверный код. Осталось попыток: ${answer.left}.`);
      return;
    }
    rememberAppCodeNotice();
    await withPassword();
  }

  return (
    <>
      <div ref={under} aria-hidden={covered || undefined}>
        {children}
      </div>
      {locked && (
        <div data-app-lock data-usage-screen="app-lock" role="dialog" aria-modal="true" aria-label="Введите код" className={`fixed inset-0 z-[2147483000] ${theme.bg} flex flex-col items-center justify-center overflow-y-auto px-6 py-8`}>
          <ProductUsageScreenView screen="app-lock" />
          <p className={`${theme.textPrimary} text-lg font-light mb-2`}>Введите код</p>
          <p className={`min-h-5 mb-5 text-xs font-light text-center ${problem ? 'text-red-400/80' : theme.textMuted}`} role="status">
            {problem ?? ''}
          </p>
          <CodePad onCode={(code) => void enter(code)} busy={busy} />
          {touchable && (
            <button data-usage-id="app.lock.biometric" type="button" disabled={busy} onClick={() => void withFingerprint()} className={`mt-6 flex items-center gap-2 text-sm font-light ${theme.btnText}`}>
              <Fingerprint className="w-5 h-5 shrink-0" strokeWidth={1.5} />
              Открыть отпечатком
            </button>
          )}
          <button data-usage-id="app.lock.password" type="button" disabled={busy} onClick={() => void withPassword()} className={`mt-7 text-xs font-light underline decoration-dotted underline-offset-4 ${theme.btnText}`}>
            Забыли код? Войти с паролем
          </button>
        </div>
      )}
      {offering && userId && (
        <div data-app-code-offer data-usage-screen="app-lock" role="dialog" aria-modal="true" aria-label="Код на вход" className={`fixed inset-0 z-[2147483000] ${theme.bg} flex flex-col items-center justify-center overflow-y-auto px-6 py-8`}>
          <ProductUsageScreenView screen="app-lock" />
          <p className={`${theme.textPrimary} text-lg font-light mb-4 text-center`}>Поставить код на вход?</p>
          <div className="w-full max-w-xs">
            <NewCode
              key={userId}
              userId={userId}
              first="Никто, взяв ваш телефон, не прочитает беседы. Придумайте 4 цифры: приложение будет спрашивать их при открытии и после 5 минут отсутствия."
              onDone={(saved) => {
                if (!saved) noCode(userId);
              }}
            />
          </div>
          <button data-usage-id="AppLockGate.button.skipSetup"
            type="button"
            onClick={() => noCode(userId)}
            className={`mt-7 text-sm font-light underline decoration-dotted underline-offset-4 ${theme.btnText}`}
          >
            Пропустить
          </button>
          <p className={`mt-3 text-xs font-light text-center ${theme.textMuted}`}>Включить или поменять код можно в разделе «Личный кабинет».</p>
        </div>
      )}
    </>
  );
}
