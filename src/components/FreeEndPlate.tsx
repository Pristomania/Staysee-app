import { useTheme } from '../context/ThemeContext';
import { TRIAL_REPORT_COPY } from '../lib/trialReportView';

/** Above the input when the free messages are out: the way to the tariffs. busy: the last reply is still coming. */
export function FreeEndPlate({ busy, onTariffs }: { busy: boolean; onTariffs(): void }) {
  const { theme } = useTheme();
  return (
    <div data-free-end role="status" className={`mb-2 flex items-center gap-3 rounded-xl border px-4 py-3 ${theme.surface} ${theme.border}`}>
      <p className={`flex-1 text-sm font-light leading-relaxed ${theme.textSecondary}`}>{TRIAL_REPORT_COPY.ended}</p>
      <button data-usage-id="FreeEndPlate.button.1" type="button" disabled={busy} onClick={onTariffs} className={`shrink-0 rounded-lg border px-4 py-2 text-sm font-light disabled:opacity-40 ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnText}`}>
        {TRIAL_REPORT_COPY.tariffs}
      </button>
    </div>
  );
}
