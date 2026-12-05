import { useTheme } from '../context/ThemeContext';
import { counterLines, type MessageCounter } from '../lib/messageCounter';
import { VoiceMinutesLine } from './VoiceMinutesLine';

/**
 * What the person has, line by line and in one size: the tariff (named as such), the messages left, the bought messages (only when there are some), the voice,
 * and last the date the plan is paid to.
 * The cabinet and the tariffs screen both show it (owner's remark of 05.12.2026: it ran as one block that broke wherever the screen ended,
 * and the voice was drawn smaller than the rest).
 */
export function UsageSummary({ label, counter, renewal, userId }: { label: string; counter: MessageCounter; renewal: string; userId: string | null }) {
  const { theme } = useTheme();
  const line = `${theme.textSecondary} text-sm font-light`;
  return (
    <div className="min-w-0 space-y-1">
      <p className={`${theme.textPrimary} text-sm font-light`}>{`Тариф: ${label}`}</p>
      {counterLines(counter).map((text) => <p key={text} className={line}>{text}</p>)}
      <VoiceMinutesLine userId={userId} className={line} />
      {renewal && <p className={line}>{renewal}</p>}
    </div>
  );
}
