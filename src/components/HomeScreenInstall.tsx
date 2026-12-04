import { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { currentInstallWay, HOME_SCREEN_HINT } from '../lib/homeScreenInstall';

/**
 * «Добавить на главный экран»: a quiet line that only says where the phone's own button is (see src/lib/homeScreenInstall.ts). It does not
 * install anything. `card` is a row of the cabinet; `link` is a small line under the entrance.
 */
export function HomeScreenInstall({ cardClass, variant }: { cardClass?: string; variant: 'card' | 'link' }) {
  const { theme } = useTheme();
  const [hintOpen, setHintOpen] = useState(false);
  const way = currentInstallWay();
  if (way === 'none') return null;

  const hint = HOME_SCREEN_HINT[way];
  const toggle = () => setHintOpen((open) => !open);

  return (
    <div data-home-screen-install>
      {variant === 'card' ? (
        <button data-usage-id="HomeScreenInstall.button.1"
          type="button"
          onClick={toggle}
          aria-expanded={hintOpen}
          className={`${cardClass ?? ''} w-full flex items-center gap-3 px-4 py-3 text-left ${theme.surfaceHover} transition-colors`}
        >
          <Smartphone className={`w-4 h-4 ${theme.textSecondary} shrink-0 opacity-75`} strokeWidth={1.5} />
          <span className={`${theme.textPrimary} text-sm font-light flex-1`}>Добавить на главный экран</span>
        </button>
      ) : (
        <div className="mt-5 text-center">
          <button data-usage-id="HomeScreenInstall.button.2"
            type="button"
            onClick={toggle}
            aria-expanded={hintOpen}
            className={`${theme.textMuted} text-xs font-light underline underline-offset-4 decoration-dotted transition-opacity duration-200 hover:opacity-80`}
          >
            Добавить на главный экран
          </button>
        </div>
      )}
      {hintOpen && (
        <p className={`${theme.textSecondary} mt-2 px-1 text-xs font-light leading-relaxed ${variant === 'link' ? 'text-center' : ''}`} role="status">{hint}</p>
      )}
    </div>
  );
}
