import { useEffect, useRef, useState } from 'react';
import { Delete } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';

/** Four dots and a digit pad, as in a bank's app. Hands the code on at the fourth digit and starts empty again. */
export function CodePad({ onCode, busy = false }: { onCode(code: string): void; busy?: boolean }) {
  const { theme } = useTheme();
  const [digits, setDigits] = useState('');
  const handed = useRef(onCode);
  handed.current = onCode;
  const typed = useRef('');

  const press = useRef((key: string) => {
    if (key === 'back') typed.current = typed.current.slice(0, -1);
    else if (typed.current.length < 4) typed.current += key;
    setDigits(typed.current);
    if (typed.current.length === 4) {
      const code = typed.current;
      typed.current = '';
      // The fourth dot is seen before the dots empty.
      window.setTimeout(() => {
        setDigits('');
        handed.current(code);
      }, 120);
    }
  });

  useEffect(() => {
    if (busy) return;
    const onKey = (event: KeyboardEvent) => {
      if (/^[0-9]$/.test(event.key)) press.current(event.key);
      else if (event.key === 'Backspace') press.current('back');
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy]);

  const key = `h-14 rounded-xl border ${theme.surface} ${theme.border} ${theme.surfaceHover} ${theme.textPrimary} text-xl font-light disabled:opacity-40`;

  return (
    <div data-code-pad className="w-full max-w-[16rem] mx-auto">
      <div className="flex justify-center gap-4 mb-6" aria-label={`Введено цифр: ${digits.length} из 4`} role="status">
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className={`h-3 w-3 rounded-full border ${theme.border} ${index < digits.length ? 'bg-[#c9a96e] border-[#c9a96e]' : ''}`} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
          <button key={digit} type="button" disabled={busy} onClick={() => press.current(digit)} className={key}>
            {digit}
          </button>
        ))}
        <span />
        <button type="button" disabled={busy} onClick={() => press.current('0')} className={key}>
          0
        </button>
        <button type="button" disabled={busy} onClick={() => press.current('back')} aria-label="Стереть цифру" className={`${key} flex items-center justify-center`}>
          <Delete className="h-5 w-5" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}
