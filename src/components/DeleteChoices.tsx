import { useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';

type Stage = 'choose' | 'downloading' | 'saved';

/**
 * The three answers to «удалить?» (owner's decision of 29.11.2026): cancel, download and delete, or just delete. The
 * browser cannot say whether the person kept the file (a phone asks them after the press), so downloading never deletes
 * by itself: the file is handed over, and the person presses delete once more.
 */
export function DeleteChoices({
  onDownload,
  onDelete,
  onCancel,
  busy = false,
  deleteLabel = 'Удалить',
  downloadLabel = 'Скачать и удалить',
}: {
  /** True when the file was handed to the browser. */
  onDownload: () => Promise<boolean>;
  onDelete: () => void;
  onCancel: () => void;
  busy?: boolean;
  deleteLabel?: string;
  downloadLabel?: string;
}) {
  const { theme } = useTheme();
  const [stage, setStage] = useState<Stage>('choose');
  const [failed, setFailed] = useState(false);
  const working = useRef(false);

  async function download() {
    if (working.current) return;
    working.current = true;
    const before = stage;
    setFailed(false);
    setStage('downloading');
    let handed = false;
    try {
      handed = await onDownload();
    } catch {
      setFailed(true);
    } finally {
      working.current = false;
    }
    setStage(handed ? 'saved' : before);
  }

  const off = busy || stage === 'downloading';
  const plain = `w-full rounded-lg border py-2.5 text-sm font-light disabled:opacity-50 ${theme.btnBg} ${theme.btnBorder} ${theme.textSecondary}`;
  const remove = 'w-full rounded-lg border border-red-400/25 bg-red-400/5 py-2.5 text-sm font-light text-red-400/85 hover:bg-red-400/10 disabled:opacity-50';

  return (
    <div className="flex flex-col gap-2">
      {failed && <p role="alert" className="text-xs font-light text-red-400/85">Не получилось скачать. Ничего не удалено, попробуйте ещё раз.</p>}
      {stage === 'saved' ? (
        <>
          <p role="status" className={`${theme.textSecondary} mb-1 text-xs font-light leading-relaxed`}>
            Файл отправлен в загрузки. Проверьте, что он сохранился: удалённое восстановить нельзя.
          </p>
          <button data-usage-id="DeleteChoices.button.1" type="button" data-delete="after-download" disabled={off} onClick={onDelete} className={remove}>{deleteLabel}</button>
          <button data-usage-id="DeleteChoices.button.2" type="button" data-delete="again" disabled={off} onClick={() => void download()} className={plain}>Скачать ещё раз</button>
          <button data-usage-id="DeleteChoices.button.3" type="button" data-delete="cancel" disabled={off} onClick={onCancel} className={plain}>Не удалять</button>
        </>
      ) : (
        <>
          <button data-usage-id="DeleteChoices.button.4"
            type="button"
            data-delete="download"
            disabled={off}
            onClick={() => void download()}
            className={`w-full rounded-lg border py-2.5 text-sm font-light disabled:opacity-50 ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover} ${theme.btnText}`}
          >
            {stage === 'downloading' ? 'Скачиваю…' : downloadLabel}
          </button>
          <button data-usage-id="DeleteChoices.button.5" type="button" data-delete="now" disabled={off} onClick={onDelete} className={remove}>{deleteLabel}</button>
          <button data-usage-id="DeleteChoices.button.6" type="button" data-delete="cancel" disabled={off} autoFocus onClick={onCancel} className={plain}>Отмена</button>
        </>
      )}
    </div>
  );
}
