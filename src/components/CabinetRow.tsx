import type { ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import type { Theme } from '../context/ThemeContext';

/**
 * One row of the cabinet: an icon, the title, and after it an arrow (turning when the row is open) or a sign of going to another screen.
 * The whole row is one wide button, so it opens and closes by pressing anywhere on it.
 */
export function CabinetRow({
  icon: Icon,
  title,
  theme,
  cardClass,
  onClick,
  expanded,
  trailing = 'navigate',
  indicator,
}: {
  icon: LucideIcon;
  title: string;
  theme: Theme;
  cardClass: string;
  onClick?: () => void;
  expanded?: boolean;
  trailing?: 'expand' | 'navigate';
  indicator?: ReactNode;
}) {
  return (
    <button data-usage-id="CabinetRow.button.1" data-usage-variant={({ 'Динамика бесед':'dynamics','Записки':'notes','Память бесед':'memory','Как начать беседу':'guide','Документы':'documents','Оферта':'terms','Публичная оферта':'terms','Конфиденциальность':'privacy','Политика обработки данных':'policy','Согласие на обработку данных':'consent','Дисклеймер':'disclaimer','Тарифы и лимиты':'tariffs' } as Record<string,string>)[title]}
      type="button"
      onClick={onClick}
      aria-expanded={trailing === 'expand' ? expanded === true : undefined}
      className={`${cardClass} relative w-full flex items-center gap-3 px-4 py-3 text-left ${theme.surfaceHover} transition-colors`}
    >
      <Icon className={`w-4 h-4 ${theme.textSecondary} shrink-0 opacity-75`} strokeWidth={1.5} />
      <span className={`${theme.textPrimary} text-sm font-light flex-1`}>{title}</span>
      {indicator}
      {trailing === 'expand' ? (
        <ChevronDown
          className={`w-4 h-4 ${theme.textMuted} shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
          strokeWidth={1.5}
        />
      ) : (
        <span className={`${theme.textMuted} text-xs opacity-50`}>›</span>
      )}
    </button>
  );
}
