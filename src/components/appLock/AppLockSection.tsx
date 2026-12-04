import { useEffect, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Fingerprint, Lock } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { checkAppCode, hasAppCode, hasFingerprint, removeAppCode, setFingerprint, skipAppCodeOffer } from '../../lib/appLock';
import { appLockSession, rememberAppCodeNotice } from '../../lib/appLockSession';
import { askFingerprint, fingerprintAvailable, nativeBridge } from '../../lib/nativeBiometric';
import { CodePad } from './CodePad';
import { NewCode } from './NewCode';

/** menu: what to do with the code that is on; current: the old one is asked before it is changed or switched off. */
type Step = { name: 'closed' } | { name: 'new' } | { name: 'menu' } | { name: 'current'; then: 'change' | 'off' };

/** «Код на вход» in the cabinet: switching the code on this device on and off, and changing it. */
export function AppLockSection({ userId, cardClass, onPassword }: { userId: string; cardClass: string; onPassword(): Promise<void> }) {
  const { theme } = useTheme();
  const [step, setStep] = useState<Step>({ name: 'closed' });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Looks again when a code is saved elsewhere (the offer on entry).
  useSyncExternalStore(appLockSession.subscribe, appLockSession.version);
  const on = hasAppCode(window.localStorage, userId);
  const open = step.name !== 'closed';
  // The fingerprint row exists only in the Android app, on a phone that has a fingerprint enrolled, and only while there is a code.
  const [phoneHasFingerprint, setPhoneHasFingerprint] = useState(false);
  useEffect(() => {
    let alive = true;
    const bridge = nativeBridge();
    if (on && bridge) {
      void fingerprintAvailable(bridge).then((available) => {
        if (alive) setPhoneHasFingerprint(available);
      });
    } else {
      setPhoneHasFingerprint(false);
    }
    return () => {
      alive = false;
    };
  }, [on]);
  const fingerprintOn = hasFingerprint(window.localStorage, userId);

  async function switchFingerprint() {
    if (busy) return;
    if (fingerprintOn) {
      setFingerprint(window.localStorage, userId, false);
      appLockSession.codeSaved();
      setNote('Отпечаток выключен.');
      return;
    }
    setBusy(true);
    const answer = await askFingerprint(nativeBridge(), 'Приложите палец, чтобы открывать приложение отпечатком.');
    setBusy(false);
    if (answer === 'ok') {
      setNote(setFingerprint(window.localStorage, userId, true) ? 'Отпечаток включён.' : 'Не получилось сохранить выбор: браузер не даёт ничего запоминать.');
      appLockSession.codeSaved();
    } else if (answer === 'unavailable') {
      setNote('Отпечаток сейчас недоступен на этом телефоне.');
    } else if (answer === 'failed') {
      setNote('Отпечаток не подошёл. Попробуйте ещё раз.');
    }
  }

  async function current(code: string, then: 'change' | 'off') {
    if (busy) return;
    setBusy(true);
    const answer = await checkAppCode(window.localStorage, userId, code);
    setBusy(false);
    if (answer.state === 'wrong') {
      setNote(`Неверный код. Осталось попыток: ${answer.left}.`);
      return;
    }
    if (answer.state === 'exhausted') {
      rememberAppCodeNotice();
      await onPassword();
      return;
    }
    appLockSession.open(userId);
    if (then === 'change') {
      setNote(null);
      setStep({ name: 'new' });
      return;
    }
    removeAppCode(window.localStorage, userId);
    // Switched off by choice: not offered again on this device.
    skipAppCodeOffer(window.localStorage, userId);
    setNote('Код выключен.');
    setStep({ name: 'closed' });
  }

  const action = `${cardClass} w-full px-4 py-3 text-sm font-light ${theme.textPrimary} ${theme.surfaceHover} transition-colors`;

  return (
    <div data-app-lock-section>
      <button data-usage-id="AppLockSection.button.1"
        type="button"
        onClick={() => {
          setNote(null);
          setStep(open ? { name: 'closed' } : on ? { name: 'menu' } : { name: 'new' });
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
      {step.name === 'menu' && (
        <div className="mt-1.5 space-y-1.5">
          <button data-usage-id="AppLockSection.button.2" type="button" onClick={() => { setNote(null); setStep({ name: 'current', then: 'change' }); }} className={action}>Сменить код</button>
          <button data-usage-id="AppLockSection.button.3" type="button" onClick={() => { setNote(null); setStep({ name: 'current', then: 'off' }); }} className={action}>Выключить код</button>
        </div>
      )}
      {on && phoneHasFingerprint && (step.name === 'closed' || step.name === 'menu') && (
        <button data-usage-id="AppLockSection.button.4"
          type="button"
          disabled={busy}
          onClick={() => void switchFingerprint()}
          className={`${cardClass} mt-1.5 w-full flex items-center gap-3 px-4 py-3 text-left ${theme.surfaceHover} transition-colors`}
        >
          <Fingerprint className={`w-4 h-4 ${theme.textSecondary} shrink-0 opacity-75`} strokeWidth={1.5} />
          <span className={`${theme.textPrimary} text-sm font-light flex-1`}>Открывать отпечатком</span>
          <span className={`${theme.textMuted} text-xs font-light`}>{fingerprintOn ? 'включено' : 'выключено'}</span>
        </button>
      )}
      {step.name === 'current' && (
        <div className={`${cardClass} mt-1.5 px-4 py-4`}>
          <p className={`${theme.textSecondary} mb-4 text-sm font-light leading-relaxed text-center`}>Введите текущий код.</p>
          <CodePad key={`current-${step.then}`} onCode={(code) => void current(code, step.then)} busy={busy} />
        </div>
      )}
      {step.name === 'new' && (
        <div className={`${cardClass} mt-1.5 px-4 py-4`}>
          <NewCode
            userId={userId}
            first="Придумайте 4 цифры. Приложение будет спрашивать их при открытии и после 5 минут отсутствия. Код хранится только на этом устройстве."
            onDone={(saved) => {
              setNote(saved ? (on ? 'Код изменён.' : 'Код включён.') : 'Не получилось сохранить код: браузер не даёт ничего запоминать.');
              setStep({ name: 'closed' });
            }}
          />
        </div>
      )}
    </div>
  );
}
