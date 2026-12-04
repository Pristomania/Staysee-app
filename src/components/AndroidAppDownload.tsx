import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { ANDROID_APK_PATH, ANDROID_DOWNLOAD_HINT, androidDownloadWanted, loadAndroidInfo, type AndroidDownloadInfo } from '../lib/androidDownload';
import { isNativeApp } from '../lib/homeScreenInstall';

/**
 * «Скачать приложение для Android»: a quiet line for an Android phone in a browser, shown only when the site has the file
 * (src/lib/androidDownload.ts). It says plainly that the file is not from a store, and gives the link. `card` is a row of the cabinet;
 * `link` is a small line under the entrance.
 */
export function AndroidAppDownload({ cardClass, variant }: { cardClass?: string; variant: 'card' | 'link' }) {
  const { theme } = useTheme();
  const [info, setInfo] = useState<AndroidDownloadInfo | null>(null);
  const [open, setOpen] = useState(false);
  const wanted = typeof navigator !== 'undefined' && androidDownloadWanted({ userAgent: navigator.userAgent ?? '', native: isNativeApp() });

  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    void loadAndroidInfo().then((found) => {
      if (alive) setInfo(found);
    });
    return () => {
      alive = false;
    };
  }, [wanted]);

  if (!wanted || !info) return null;

  const toggle = () => setOpen((value) => !value);

  return (
    <div data-android-app-download>
      {variant === 'card' ? (
        <button data-usage-id="AndroidAppDownload.button.1"
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className={`${cardClass ?? ''} w-full flex items-center gap-3 px-4 py-3 text-left ${theme.surfaceHover} transition-colors`}
        >
          <Download className={`w-4 h-4 ${theme.textSecondary} shrink-0 opacity-75`} strokeWidth={1.5} />
          <span className={`${theme.textPrimary} text-sm font-light flex-1`}>Скачать приложение для Android</span>
        </button>
      ) : (
        <div className="mt-3 text-center">
          <button data-usage-id="AndroidAppDownload.button.2"
            type="button"
            onClick={toggle}
            aria-expanded={open}
            className={`${theme.textMuted} text-xs font-light underline underline-offset-4 decoration-dotted transition-opacity duration-200 hover:opacity-80`}
          >
            Скачать приложение для Android
          </button>
        </div>
      )}
      {open && (
        <div className={`${theme.textSecondary} mt-2 px-1 text-xs font-light leading-relaxed ${variant === 'link' ? 'text-center' : ''}`} role="status">
          <p>{ANDROID_DOWNLOAD_HINT}</p>
          <a data-usage-id="AndroidAppDownload.a.3" href={ANDROID_APK_PATH} download className={`${theme.btnText} mt-2 inline-block underline underline-offset-4`}>
            Скачать файл (версия {info.version}, {info.megabytes.toLocaleString('ru-RU')} МБ)
          </a>
        </div>
      )}
    </div>
  );
}
