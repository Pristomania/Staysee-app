import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { groupDynamicsArchive } from '../lib/dynamicsArchive';

export function DynamicsArchive<T extends { id: string; created_at: string }>({ entries, renderEntry }: {
  entries: T[]; renderEntry: (entry: T) => ReactNode;
}) {
  const { theme } = useTheme();
  if (!entries.length) return null;
  return <section className={`mt-8 border-t pt-5 ${theme.border}`} aria-label="Предыдущие обзоры">
    <h2 className={`mb-2 text-sm ${theme.textPrimary}`}>Предыдущие обзоры</h2>
    {groupDynamicsArchive(entries).map(({ year, months }) => <details key={year} className="group/year">
      <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between text-sm [&::-webkit-details-marker]:hidden ${theme.textPrimary}`}>
        {year}<ChevronDown aria-hidden="true" className="h-4 w-4 group-open/year:rotate-180" />
      </summary>
      <div className={`ml-2 border-l pl-4 ${theme.border}`}>
        {months.map(({ month, label, items }) => <details key={month} className="group/month">
          <summary className={`flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm [&::-webkit-details-marker]:hidden ${theme.textSecondary}`}>
            <span className="flex-1 capitalize">{label}</span><span className="text-xs">{items.length}</span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 group-open/month:rotate-180" />
          </summary>
          <div className="pb-3">{items.map(renderEntry)}</div>
        </details>)}
      </div>
    </details>)}
  </section>;
}
