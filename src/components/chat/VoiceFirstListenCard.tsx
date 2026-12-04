import { useEffect, useRef } from 'react';
import { Volume2 } from 'lucide-react';
import { VOICE_CHOICE_COPY } from '../../lib/voice/voiceChoiceView';

/**
 * Asked at the first «Слушать» of a conversation, premium plan only (owner, 03.12.2026): «Выбрать» opens the voices of this conversation,
 * «Отложить» reads in the main voice at once and keeps it. Shaped after the other cards above the composer: a bordered row with an icon,
 * the text and its actions, `role="group"` (the chat behind stays readable).
 */
export function VoiceFirstListenCard(props: {
  onChoose(): void;
  onLater(): void;
  borderClass: string;
  surfaceClass: string;
  textClass: string;
  mutedClass: string;
}) {
  const { onChoose, onLater, borderClass, surfaceClass, textClass, mutedClass } = props;
  const chooseRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    chooseRef.current?.focus();
  }, []);

  return (
    <div
      className={`mb-3 rounded-xl border ${borderClass} ${surfaceClass} px-4 py-3 flex items-start gap-3`}
      role="group"
      aria-live="polite"
      aria-label={VOICE_CHOICE_COPY.firstTitle}
    >
      <Volume2 className="w-4 h-4 mt-0.5 shrink-0 text-[#c9a96e]" strokeWidth={1.5} />
      <div className="flex-1 min-w-0">
        <p className={`${textClass} text-xs font-light leading-relaxed`}>{VOICE_CHOICE_COPY.firstTitle}</p>
        <p className={`${mutedClass} text-xs font-light leading-relaxed mt-1.5`}>{VOICE_CHOICE_COPY.firstHint}</p>
        <div className="flex gap-2 mt-2.5">
          <button data-usage-id="VoiceFirstListenCard.button.1"
            ref={chooseRef}
            type="button"
            onClick={onChoose}
            className="px-3 py-1.5 rounded-lg border border-[#c9a96e]/30 bg-[#c9a96e]/8 text-[#c9a96e]/90 text-xs font-light transition-colors duration-200 hover:bg-[#c9a96e]/14"
          >
            {VOICE_CHOICE_COPY.firstChoose}
          </button>
          <button data-usage-id="VoiceFirstListenCard.button.2"
            type="button"
            onClick={onLater}
            className={`px-3 py-1.5 rounded-lg border text-xs font-light transition-colors duration-200 ${borderClass} ${mutedClass}`}
          >
            {VOICE_CHOICE_COPY.firstLater}
          </button>
        </div>
      </div>
    </div>
  );
}
