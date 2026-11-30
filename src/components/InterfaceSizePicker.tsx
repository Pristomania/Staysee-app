import { Minus, Plus } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { stepInterfaceSize } from '../lib/interfaceSize';

export function InterfaceSizePicker({ compact = false }: { compact?: boolean }) {
  const { theme, interfaceSize, setInterfaceSize } = useTheme();
  const button = `flex ${compact ? 'h-[32px] w-[32px]' : 'h-8 w-8'} shrink-0 items-center justify-center rounded-lg ${theme.surfaceHover} disabled:opacity-25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2`;
  return <div role="group" aria-label="Размер интерфейса" className={`inline-flex shrink-0 items-center ${theme.textSecondary}`}>
    <button type="button" className={button} aria-label="Уменьшить интерфейс" disabled={interfaceSize === 100}
      onClick={() => setInterfaceSize(stepInterfaceSize(interfaceSize, -1))}><Minus className="h-3.5 w-3.5" aria-hidden /></button>
    <span className={compact ? 'sr-only' : 'text-xs tabular-nums text-center min-w-[2.4em]'} aria-live="polite" aria-atomic="true" title={`Размер интерфейса: ${interfaceSize}%`}>
      <span aria-hidden>Аа</span><span className="sr-only">Размер интерфейса {interfaceSize}%</span>
    </span>
    <button type="button" className={button} aria-label="Увеличить интерфейс" disabled={interfaceSize === 130}
      onClick={() => setInterfaceSize(stepInterfaceSize(interfaceSize, 1))}><Plus className="h-3.5 w-3.5" aria-hidden /></button>
  </div>;
}
