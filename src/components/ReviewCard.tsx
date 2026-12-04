import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

/** One review of «Динамика»: a card of its own with its date, folded and unfolded by the person. */
export function ReviewCard({ title, open, onToggle, busy = false, children }: {
  title: string; open: boolean; onToggle: () => void; busy?: boolean; children: ReactNode;
}) {
  const { theme } = useTheme();
  return (
    <section data-review className={`rounded-xl border ${theme.border} ${theme.surface} ${busy ? 'opacity-60' : ''}`}>
      <button data-usage-id="ReviewCard.button.1" type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-left">
        <span className={`${theme.textPrimary} min-w-0 text-sm`}>{title}</span>
        <ChevronDown aria-hidden="true" strokeWidth={1.5} className={`h-4 w-4 shrink-0 transition-transform ${theme.textSecondary} ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className={`border-t px-4 pb-3 pt-3 ${theme.border}`}>{children}</div>}
    </section>
  );
}
