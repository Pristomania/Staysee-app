import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTheme } from '../../context/ThemeContext';
import { AWAY_LOCK_MS, checkAppCode, hasAppCode, shouldAskAfterAway } from '../../lib/appLock';
import { appLockSession, rememberAppCodeNotice } from '../../lib/appLockSession';
import { CodePad } from './CodePad';

/**
 * Covers the app while it waits for the person's code: when the page is opened, after five minutes away from it and
 * after five minutes without a touch. The app underneath stays as it was and cannot be reached.
 */
export function AppLockGate(props: {
  userId: string | null;
  /** Signs the person out: the password is then the only way in. */
  onPassword(): Promise<void>;
  children: ReactNode;
}) {
  const { userId, onPassword, children } = props;
  const { theme } = useTheme();
  const openFor = useSyncExternalStore(appLockSession.subscribe, appLockSession.openFor);
  const locked = !!userId && openFor !== userId && hasAppCode(window.localStorage, userId);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const under = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = under.current;
    if (!element) return;
    if (locked) {
      element.setAttribute('inert', '');
      (document.activeElement as HTMLElement | null)?.blur?.();
    } else {
      element.removeAttribute('inert');
      setProblem(null);
    }
  }, [locked]);

  // While open: ask again after a long absence, and after a long time without a touch.
  useEffect(() => {
    if (!userId || locked) return;
    let leftAt: number | null = null;
    let idle: number | undefined;
    const lockIfCoded = () => {
      if (hasAppCode(window.localStorage, userId)) appLockSession.close();
    };
    const touched = () => {
      window.clearTimeout(idle);
      idle = window.setTimeout(lockIfCoded, AWAY_LOCK_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        leftAt = Date.now();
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
      <div ref={under} aria-hidden={locked || undefined}>
        {children}
      </div>
      {locked && (
        <div data-app-lock role="dialog" aria-modal="true" aria-label="Введите код" className={`fixed inset-0 z-[2147483000] ${theme.bg} flex flex-col items-center justify-center overflow-y-auto px-6 py-8`}>
          <p className={`${theme.textPrimary} text-lg font-light mb-2`}>Введите код</p>
          <p className={`min-h-5 mb-5 text-xs font-light text-center ${problem ? 'text-red-400/80' : theme.textMuted}`} role="status">
            {problem ?? ''}
          </p>
          <CodePad onCode={(code) => void enter(code)} busy={busy} />
          <button type="button" disabled={busy} onClick={() => void withPassword()} className={`mt-7 text-xs font-light underline decoration-dotted underline-offset-4 ${theme.btnText}`}>
            Забыли код? Войти с паролем
          </button>
        </div>
      )}
    </>
  );
}
