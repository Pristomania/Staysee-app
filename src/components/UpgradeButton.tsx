import { useApp } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import { UPGRADE_LABEL } from '../lib/featureUnavailable';

/** The button of every offer to go up: «Повысить» takes to the tariffs (owner, 03.12.2026). */
export function UpgradeButton({ className = '' }: { className?: string }) {
  const { theme } = useTheme();
  const { navigateTo } = useApp();
  return (
    <button data-usage-id="UpgradeButton.button.1"
      type="button"
      onClick={() => navigateTo('tariffs')}
      className={`shrink-0 rounded-lg border px-4 py-2 text-sm font-light transition-all duration-200 ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover} ${theme.btnText} ${className}`}
    >
      {UPGRADE_LABEL}
    </button>
  );
}
