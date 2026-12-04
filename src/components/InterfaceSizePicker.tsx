import { Minus, Plus } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { stepInterfaceSize } from '../lib/interfaceSize';

export function InterfaceSizePicker({ compact = false, dense = false }: { compact?: boolean; dense?: boolean }) {
  const { theme, interfaceSize, setInterfaceSize } = useTheme();
  const button = `flex ${dense ? 'h-8 w-7 min-[380px]:w-8' : compact ? 'h-[32px] w-[32px]' : 'h-8 w-8'} shrink-0 items-center justify-center rounded-lg ${theme.surfaceHover} disabled:opacity-25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2`;
  return <div role="group" aria-label="Размер интерфейса" data-tour="size" className={`inline-flex shrink-0 items-center ${theme.textSecondary}`}>
    <button data-usage-id="InterfaceSizePicker.button.1" type="button" className={button} aria-label="Уменьшить интерфейс" disabled={interfaceSize === 100}
      onClick={() => setInterfaceSize(stepInterfaceSize(interfaceSize, -1))}><Minus className={dense ? 'h-4 w-4' : 'h-3.5 w-3.5'} aria-hidden /></button>
    <span className={compact ? 'sr-only' : dense ? 'sr-only sm:not-sr-only sm:text-xs sm:tabular-nums sm:text-center sm:min-w-[2.4em]' : 'text-xs tabular-nums text-center min-w-[2.4em]'} aria-live="polite" aria-atomic="true" title={`Размер интерфейса: ${interfaceSize}%`}>
      <span aria-hidden>Аа</span><span className="sr-only">Размер интерфейса {interfaceSize}%</span>
    </span>
    <button data-usage-id="InterfaceSizePicker.button.2" type="button" className={button} aria-label="Увеличить интерфейс" disabled={interfaceSize === 130}
      onClick={() => setInterfaceSize(stepInterfaceSize(interfaceSize, 1))}><Plus className={dense ? 'h-4 w-4' : 'h-3.5 w-3.5'} aria-hidden /></button>
  </div>;
}
