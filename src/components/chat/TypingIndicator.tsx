import { useTheme } from '../../context/ThemeContext';
import stayseeMark from '../../assets/staysee-mark-muted.webp';

/** Transient UI only: never stored as part of an answer. */
export function TypingIndicator() {
  const { theme } = useTheme();
  return (
    <div role="status" aria-label="Стейси пишет" className={`flex min-h-9 items-center gap-2.5 ${theme.textPrimary}`}>
      <img src={stayseeMark} alt="" width={461} height={640}
        className="h-8 w-auto shrink-0 animate-typing-pulse" />
      <span aria-hidden="true" className="flex items-baseline text-sm font-light">
        <span className="animate-typing-pulse">Пишет</span>
        <span className="ml-0.5 inline-flex" aria-hidden="true">
          {[0, 1, 2].map((dot) => <span key={dot} className="animate-typing-dot" style={{ animationDelay: `${dot * 180}ms` }}>.</span>)}
        </span>
      </span>
    </div>
  );
}
