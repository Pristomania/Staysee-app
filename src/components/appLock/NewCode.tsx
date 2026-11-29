import { useState } from 'react';
import { useTheme } from '../../context/ThemeContext';
import { saveAppCode } from '../../lib/appLock';
import { appLockSession } from '../../lib/appLockSession';
import { CodePad } from './CodePad';

/** A new code: typed, typed once more, saved. Used by the offer on entry and by the cabinet. */
export function NewCode({ userId, first, onDone }: { userId: string; first: string; onDone(saved: boolean): void }) {
  const { theme } = useTheme();
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function enter(code: string) {
    if (busy) return;
    if (typed === null) {
      setProblem(null);
      setTyped(code);
      return;
    }
    if (code !== typed) {
      setProblem('Коды не совпали. Придумайте код ещё раз.');
      setTyped(null);
      return;
    }
    setBusy(true);
    // Opened first: otherwise the app would ask for the code the moment it is saved.
    appLockSession.open(userId);
    const saved = await saveAppCode(window.localStorage, userId, code);
    appLockSession.codeSaved();
    setBusy(false);
    onDone(saved);
  }

  return (
    <div data-new-code>
      <p className={`${theme.textSecondary} mb-3 text-sm font-light leading-relaxed text-center`}>{typed === null ? first : 'Повторите код.'}</p>
      <p className="min-h-5 mb-3 text-xs font-light text-center text-red-400/80" role="status">{problem ?? ''}</p>
      <CodePad key={typed === null ? 'first' : 'again'} onCode={(code) => void enter(code)} busy={busy} />
    </div>
  );
}
