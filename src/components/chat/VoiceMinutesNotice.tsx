import { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import { voiceNotice, type VoiceMinutes } from '../../lib/voice/voiceMinutes';

/** What the person put off, kept while the page lives: «Позже» does not come back with every conversation. */
const putOff = new Set<string>();

/**
 * The notice above the composer from five minutes of voice before the end, with the way to buy more (owner's decision
 * of 29.11.2026). Put off, it comes back only when the minutes are out.
 */
export function VoiceMinutesNotice({ userId, minutes }: { userId: string; minutes: VoiceMinutes | null }) {
  const { theme } = useTheme();
  const { navigateTo } = useApp();
  const [, setPutOffCount] = useState(0);
  const notice = voiceNotice(minutes);
  if (!notice || putOff.has(`${userId}:${notice.kind}`)) return null;
  return (
    <div role="status" data-voice-minutes={notice.kind} className={`mb-2 rounded-xl border px-4 py-3 ${theme.surface} ${theme.border}`}>
      <p className={`mb-2.5 text-sm font-light leading-relaxed ${theme.textSecondary}`}>{notice.text}</p>
      <div className="flex gap-2">
        <button data-usage-id="VoiceMinutesNotice.button.1"
          type="button"
          onClick={() => navigateTo('tariffs')}
          className={`flex-1 rounded-lg border py-2.5 text-sm font-light ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover} ${theme.btnText}`}
        >
          Докупить минуты
        </button>
        <button data-usage-id="VoiceMinutesNotice.button.2"
          type="button"
          onClick={() => { putOff.add(`${userId}:${notice.kind}`); setPutOffCount((count) => count + 1); }}
          className={`flex-1 rounded-lg border py-2.5 text-sm font-light ${theme.btnBg} ${theme.btnBorder} ${theme.textSecondary}`}
        >
          Позже
        </button>
      </div>
    </div>
  );
}
