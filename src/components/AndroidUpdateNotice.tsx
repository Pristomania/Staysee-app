import { useEffect, useRef, useState } from 'react';
import { type AndroidDownloadInfo } from '../lib/androidDownload';
import {
  ANDROID_UPDATE_COPY,
  CHECK_AGAIN_AFTER_MS,
  checkForAppUpdate,
  laterHolds,
  openAppFile,
  readLater,
  rememberLater,
} from '../lib/androidUpdate';
import { nativeBridge } from '../lib/nativeBiometric';

type Step = 'offer' | 'opened' | 'failed';

/**
 * «Вышла новая версия приложения»: shown only inside the Android app, when the site has a newer file than the installed one
 * (src/lib/androidUpdate.ts). One quiet card with a button; the button hands the file to the phone's browser, which downloads it and
 * offers to install it. «Позже» (and «Понятно» after the file was opened) keeps the same file quiet for a day. Rendered once, over every screen.
 */
export function AndroidUpdateNotice() {
  const [offer, setOffer] = useState<AndroidDownloadInfo | null>(null);
  const [step, setStep] = useState<Step>('offer');
  const lastCheck = useRef<number | null>(null);

  useEffect(() => {
    const bridge = nativeBridge();
    if (!bridge) return;
    let alive = true;

    const check = async () => {
      const now = Date.now();
      if (lastCheck.current !== null && now - lastCheck.current < CHECK_AGAIN_AFTER_MS) return;
      lastCheck.current = now;
      const found = await checkForAppUpdate(bridge);
      if (!alive || !found) return;
      if (laterHolds(readLater(window.localStorage), found.version, Date.now())) return;
      setOffer((current) => current ?? found);
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };

    void check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (!offer) return null;

  const later = () => {
    rememberLater(window.localStorage, offer.version, Date.now());
    setOffer(null);
    setStep('offer');
  };

  const update = async () => {
    const opened = await openAppFile(nativeBridge(), window.location.origin);
    setStep(opened ? 'opened' : 'failed');
  };

  const button = 'rounded-full border border-[#c9a96e]/40 px-3 py-1 text-[#c9a96e]';

  return (
    <div
      role="status"
      data-android-update
      className="fixed inset-x-3 bottom-20 z-40 mx-auto max-w-sm rounded-2xl border border-white/15 bg-[#161b2a]/95 px-4 py-3 text-xs font-light leading-relaxed text-[#e8e4dc] shadow-lg backdrop-blur"
    >
      {step === 'offer' && (
        <p>
          {ANDROID_UPDATE_COPY.text} Версия {offer.version}, {offer.megabytes.toLocaleString('ru-RU')} МБ.
        </p>
      )}
      {step === 'opened' && <p>{ANDROID_UPDATE_COPY.steps}</p>}
      {step === 'failed' && <p>{ANDROID_UPDATE_COPY.failed}</p>}
      <div className="mt-2 flex items-center justify-end gap-2">
        {step === 'offer' ? (
          <>
            <button data-usage-id="AndroidUpdateNotice.button.1" type="button" onClick={later} className="px-3 py-1 text-[#e8e4dc]/70">
              {ANDROID_UPDATE_COPY.later}
            </button>
            <button data-usage-id="AndroidUpdateNotice.button.2" type="button" onClick={() => void update()} className={button}>
              {ANDROID_UPDATE_COPY.button}
            </button>
          </>
        ) : (
          <button data-usage-id="AndroidUpdateNotice.button.3" type="button" onClick={later} className={button}>
            {ANDROID_UPDATE_COPY.close}
          </button>
        )}
      </div>
    </div>
  );
}
