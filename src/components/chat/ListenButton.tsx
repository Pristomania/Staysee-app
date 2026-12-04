import { Loader2, Square, Volume2 } from 'lucide-react';

/** «Слушать» under a saved answer: reads it aloud; a second press stops. */
export function ListenButton(props: {
  phase: 'idle' | 'loading' | 'playing';
  failed: boolean;
  notEnoughMinutes?: boolean;
  supportNeeded?: boolean;
  onPress(): void;
  mutedClass: string;
}) {
  const { phase, failed, notEnoughMinutes, supportNeeded, onPress, mutedClass } = props;
  const active = phase !== 'idle';
  const Icon = phase === 'loading' ? Loader2 : phase === 'playing' ? Square : Volume2;
  return (
    <div className="flex items-center gap-2">
      <button data-usage-id="ListenButton.button.1"
        type="button"
        onClick={onPress}
        aria-label={active ? 'Остановить чтение вслух' : 'Прочитать ответ вслух'}
        data-tour="listen"
        aria-pressed={active}
        className={`flex min-h-8 items-center gap-1.5 rounded-md px-1.5 text-xs font-light transition-colors ${active ? 'text-[#c9a96e]' : mutedClass}`}
      >
        <Icon className={`h-3.5 w-3.5 ${phase === 'loading' ? 'animate-spin' : ''}`} strokeWidth={1.5} />
        {active ? 'Стоп' : 'Слушать'}
      </button>
      {failed && (
        <span className={`text-xs font-light ${mutedClass}`} role="status">
          {supportNeeded ? 'Голос сейчас приостановлен. Сообщите в поддержку.' : notEnoughMinutes ? 'Не хватает минут голоса на этот ответ.' : 'Не получилось прочитать. Попробуй ещё раз.'}
        </span>
      )}
    </div>
  );
}
