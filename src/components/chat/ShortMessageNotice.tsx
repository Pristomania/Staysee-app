import { useState } from 'react';
import { useTheme } from '../../context/ThemeContext';

/** The question above the composer before a very short message goes. The tick works with either button. */
export function ShortMessageNotice({ onAdd, onSend }: { onAdd: (forGood: boolean) => void; onSend: (forGood: boolean) => void }) {
  const { theme } = useTheme();
  const [forGood, setForGood] = useState(false);
  return (
    <div role="alert" data-short-message className={`mb-2 rounded-xl border px-4 py-3 ${theme.surface} ${theme.border}`}>
      <p className={`mb-2.5 text-sm font-light leading-relaxed ${theme.textSecondary}`}>
        Сообщение очень короткое и тоже расходует ваш лимит. Может, хотите что-то дописать?
      </p>
      <div className="flex gap-2">
        <button data-usage-id="ShortMessageNotice.button.1"
          type="button"
          onClick={() => onAdd(forGood)}
          className={`flex-1 rounded-lg border py-2.5 text-sm font-light ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover} ${theme.btnText}`}
        >
          Дописать
        </button>
        <button data-usage-id="ShortMessageNotice.button.2"
          type="button"
          onClick={() => onSend(forGood)}
          className={`flex-1 rounded-lg border py-2.5 text-sm font-light ${theme.btnBg} ${theme.btnBorder} ${theme.textSecondary}`}
        >
          Отправить
        </button>
      </div>
      <label className={`mt-2 flex min-h-[32px] cursor-pointer items-center gap-2 text-xs font-light ${theme.textSecondary} opacity-85`}>
        <input data-usage-id="ShortMessageNotice.input.3" type="checkbox" checked={forGood} onChange={(event) => setForGood(event.target.checked)} className="h-4 w-4 accent-[#c9a96e]" />
        Больше не напоминать
      </label>
    </div>
  );
}
