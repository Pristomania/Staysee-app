import { useTheme } from '../../context/ThemeContext';

export type SupportReportState = 'none' | 'offer' | 'sending' | 'sent' | 'failed';

/** «Сообщить в поддержку» under the notice that the sending is paused (the spending ceiling, beta). */
export function SupportReport({ state, onPress }: { state: SupportReportState; onPress: () => void }) {
  const { theme } = useTheme();
  if (state === 'none') return null;
  if (state === 'sent') {
    return <p role="status" className={`mb-2 px-1 text-xs font-light ${theme.textSecondary}`}>Сообщение отправлено в поддержку.</p>;
  }
  return (
    <div className="mb-2 px-1">
      {state === 'failed' && (
        <p role="alert" className={`mb-2 text-xs font-light ${theme.textSecondary}`}>
          Не получилось отправить. Напишите на support.stayseeai@gmail.com.
        </p>
      )}
      <button data-usage-id="SupportReport.button.1"
        type="button"
        data-support-report
        disabled={state === 'sending'}
        onClick={onPress}
        className={`w-full rounded-lg border py-2.5 text-sm font-light disabled:opacity-50 ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover} ${theme.btnText}`}
      >
        {state === 'sending' ? 'Отправляю…' : 'Сообщить в поддержку'}
      </button>
    </div>
  );
}
