import { useState } from 'react';
import { ChevronDown, Lock } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { checkAppCode, hasAppCode, removeAppCode, saveAppCode } from '../../lib/appLock';
import { appLockSession, rememberAppCodeNotice } from '../../lib/appLockSession';
import { CodePad } from './CodePad';

type Step = { name: 'closed' } | { name: 'first' } | { name: 'again'; first: string } | { name: 'off' };

/** «Код на вход» in the cabinet: switching the code on and off on this device. */
export function AppLockSection({ userId, cardClass, onPassword }: { userId: string; cardClass: string; onPassword(): Promise<void> }) {
  const { theme } = useTheme();
  const [step, setStep] = useState<Step>({ name: 'closed' });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const on = hasAppCode(window.localStorage, userId);
  const open = step.name !== 'closed';

  async function enter(code: string) {
    if (busy) return;
    if (step.name === 'first') {
      setNote(null);
      setStep({ name: 'again', first: code });
      return;
    }
    setBusy(true);
    if (step.name === 'again') {
      if (code !== step.first) {
        setNote('Коды не совпали. Придумайте код ещё раз.');
        setStep({ name: 'first' });
      } else {
        // Opened first: otherwise the app would ask for the code the moment it is saved.
        appLockSession.open(userId);
        const saved = await saveAppCode(window.localStorage, userId, code);
        setNote(saved ? 'Код включён.' : 'Не получилось сохранить код: браузер не даёт ничего запоминать.');
        setStep({ name: 'closed' });
      }
    } else if (step.name === 'off') {
      const answer = await checkAppCode(window.localStorage, userId, code);
      if (answer.state === 'right' || answer.state === 'none') {
        removeAppCode(window.localStorage, userId);
        setNote('Код выключен.');
        setStep({ name: 'closed' });
      } else if (answer.state === 'wrong') {
        setNote(`Неверный код. Осталось попыток: ${answer.left}.`);
      } else {
        rememberAppCodeNotice();
        await onPassword();
      }
    }
    setBusy(false);
  }

  const question =
    step.name === 'first' ? 'Придумайте 4 цифры. Приложение будет спрашивать их при открытии и после 5 минут отсутствия. Код хранится только на этом устройстве.'
      : step.name === 'again' ? 'Повторите код.'
        : 'Введите текущий код, чтобы выключить.';

  return (
    <div data-app-lock-section>
      <button
        type="button"
        onClick={() => {
          setNote(null);
          setStep(open ? { name: 'closed' } : on ? { name: 'off' } : { name: 'first' });
        }}
        aria-expanded={open}
        className={`${cardClass} w-full flex items-center gap-3 px-4 py-3 text-left ${theme.surfaceHover} transition-colors`}
      >
        <Lock className={`w-4 h-4 ${theme.textSecondary} shrink-0 opacity-75`} strokeWidth={1.5} />
        <span className={`${theme.textPrimary} text-sm font-light flex-1`}>Код на вход</span>
        <span className={`${theme.textMuted} text-xs font-light`}>{on ? 'включён' : 'выключен'}</span>
        <ChevronDown className={`w-4 h-4 ${theme.textMuted} shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} strokeWidth={1.5} />
      </button>
      {note && <p className={`${theme.textSecondary} mt-2 px-1 text-xs font-light`} role="status">{note}</p>}
      {open && (
        <div className={`${cardClass} mt-1.5 px-4 py-4`}>
          <p className={`${theme.textSecondary} mb-4 text-sm font-light leading-relaxed text-center`}>{question}</p>
          <CodePad key={step.name} onCode={(code) => void enter(code)} busy={busy} />
        </div>
      )}
    </div>
  );
}
