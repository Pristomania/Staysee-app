import type { CSSProperties } from 'react';
import { Palette } from 'lucide-react';
import { useTheme, type ThemeName } from '../context/ThemeContext';
import { THEME_PREVIEW } from '../lib/themePreviews';

const ORDER: ThemeName[] = ['deep', 'light', 'mist'];

/** Коротко в узкой колонке; полное имя — в title и aria-label. */
const DISPLAY_LABEL: Record<ThemeName, string> = {
  deep: 'Ночь',
  light: 'Тишина',
  mist: 'Туман',
};

export function ThemePicker({ compact = false, inline = false }: { compact?: boolean; inline?: boolean }) {
  const { theme, themeName, setTheme, allThemes } = useTheme();

  if (compact) {
    return (
      <div role="group" aria-label="Оформление" className={`inline-flex shrink-0 items-center ${inline ? 'gap-0' : 'gap-1'}`} style={{ '--theme-control-accent': THEME_PREVIEW[themeName].accent } as CSSProperties}>
        {!inline && <span className={`mr-1 text-xs font-light ${theme.textSecondary}`}>Темы</span>}
        <Palette className={`mr-1 h-[18px] w-[18px] ${theme.textSecondary}`} strokeWidth={1.5} aria-hidden />
        {ORDER.map((name) => (
          <button data-usage-id="ThemePicker.button.1" data-usage-variant={name} key={name} type="button" onClick={() => setTheme(name)}
            aria-label={allThemes[name].label} title={allThemes[name].label}
            aria-pressed={themeName === name}
            className={`${inline ? 'h-6 w-6' : 'h-8 w-8'} flex shrink-0 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-control-accent)]`}>
            <span aria-hidden className={`h-3.5 w-3.5 rounded-full ${themeName === name ? 'ring-1 ring-[var(--theme-control-accent)] ring-offset-2' : ''}`}
              style={{ background: THEME_PREVIEW[name].bg, border: `1px solid ${THEME_PREVIEW[name].border}`, '--tw-ring-offset-color': THEME_PREVIEW[themeName].bg } as CSSProperties} />
          </button>
        ))}
      </div>
    );
  }

  const card = `w-full rounded-xl border ${theme.surface} ${theme.border}`;

  return (
    <div className={`${card} flex items-center gap-3 px-4 py-3`}>
      <Palette
        className={`w-4 h-4 ${theme.textSecondary} shrink-0 opacity-75`}
        strokeWidth={1.5}
        aria-hidden
      />
      <p className={`${theme.textPrimary} text-sm font-light shrink-0`}>Оформление</p>

      <div className="flex-1 grid grid-cols-3 gap-2 min-w-0">
        {ORDER.map((name) => {
          const meta = allThemes[name];
          const active = themeName === name;
          const sw = THEME_PREVIEW[name];

          return (
            <button data-usage-id="ThemePicker.button.1" data-usage-variant={name}
              key={name}
              type="button"
              onClick={() => setTheme(name)}
              aria-pressed={active}
              aria-label={meta.label}
              title={meta.label}
              className={`
                w-full flex flex-col items-center gap-1 min-w-0
                rounded-lg py-1.5 px-1 transition-colors
                ${active ? 'bg-[#c9a96e]/[0.08]' : theme.surfaceHover}
              `}
            >
              <span
                className={`
                  block w-full h-5 rounded-md transition-all
                  ${active ? 'ring-1 ring-[#c9a96e]/50' : ''}
                `}
                style={{
                  background: `linear-gradient(180deg, ${sw.bg} 55%, ${sw.surface} 100%)`,
                  boxShadow: `inset 0 0 0 1px ${sw.border}`,
                }}
              />
              <span
                className={`
                  text-[11px] font-light text-center leading-tight
                  ${active ? 'text-[#c9a96e]' : theme.textMuted}
                `}
              >
                {DISPLAY_LABEL[name]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
