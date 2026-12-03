import { useState, useSyncExternalStore } from 'react';
import { Smartphone } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { currentInstallWay, HOME_SCREEN_HINT, homeScreenInstall, openInstallPrompt } from '../lib/homeScreenInstall';

/**
 * «Добавить на экран телефона»: a quiet line, nothing to look at until it is needed. Shown only where it can be done
 * (see src/lib/homeScreenInstall.ts). `card` is a row of the cabinet; `link` is a small line under the entrance.
 */
export function HomeScreenInstall({ cardClass, variant }: { cardClass?: string; variant: 'card' | 'link' }) {
  const { theme } = useTheme();
  // Looks again when the browser hands over its window or the app is installed.
  useSyncExternalStore(homeScreenInstall.subscribe, homeScreenInstall.version);
  const [hintOpen, setHintOpen] = useState(false);
  const way = currentInstallWay();
  if (way === 'none') return null;

  function press() {
    if (way === 'prompt') {
      void openInstallPrompt();
      return;
    }
    setHintOpen((open) => !open);
  }

  const hint = way === 'share' || way === 'menu' ? HOME_SCREEN_HINT[way] : null;

  return (
    <div data-home-screen-install>
      {variant === 'card' ? (
        <button
          type="button"
          onClick={press}
          aria-expanded={hint ? hintOpen : undefined}
          className={`${cardClass ?? ''} w-full flex items-center gap-3 px-4 py-3 text-left ${theme.surfaceHover} transition-colors`}
        >
          <Smartphone className={`w-4 h-4 ${theme.textSecondary} shrink-0 opacity-75`} strokeWidth={1.5} />
          <span className={`${theme.textPrimary} text-sm font-light flex-1`}>Добавить на экран телефона</span>
        </button>
      ) : (
        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={press}
            aria-expanded={hint ? hintOpen : undefined}
            className={`${theme.textMuted} text-xs font-light underline underline-offset-4 decoration-dotted transition-opacity duration-200 hover:opacity-80`}
          >
            Добавить на экран телефона
          </button>
        </div>
      )}
      {hint && hintOpen && (
        <p className={`${theme.textSecondary} mt-2 px-1 text-xs font-light leading-relaxed ${variant === 'link' ? 'text-center' : ''}`} role="status">{hint}</p>
      )}
    </div>
  );
}
