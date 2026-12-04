import { useTheme } from '../context/ThemeContext';
export type MemoryTab = 'about' | 'conversation';
export function MemoryTabs({ value, onChange }: { value: MemoryTab; onChange(value: MemoryTab): void }) {
  const { theme } = useTheme();
  return <nav aria-label="Вид памяти" className={`mb-5 flex gap-1 rounded-xl border p-1 ${theme.border} ${theme.surface}`}>
    {([['about', 'Обо мне', 'Общие факты'], ['conversation', 'В беседе', 'Память разговора']] as const).map(([id, label, description]) =>
      <button data-usage-id="MemoryTabs.button.1" key={id} type="button" aria-pressed={value === id} aria-label={label} onClick={() => onChange(id)}
        className={`flex-1 rounded-lg px-3 py-2.5 text-sm transition-colors ${value === id ? `${theme.bg} ${theme.textPrimary} shadow-sm` : theme.textSecondary}`}><span className="block">{label}</span><span className={`mt-1 block text-[11px] font-light ${theme.textSecondary}`}>{description}</span></button>)}
  </nav>;
}
