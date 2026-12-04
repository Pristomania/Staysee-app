import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext';
import {
  markTourClosed,
  markTourPartDone,
  placeCard,
  readTourState,
  resolveTourStops,
  spotlightBox,
  tourStepsFor,
  type Box,
  type Size,
  type TourAccess,
  type TourPart,
  type TourStop,
  type TourStore,
  type TourTarget,
} from '../lib/firstVisitTour';

/** How long the screen is given to settle before the first button is lit. */
const SETTLE_MS = 700;
const CARD_WIDTH = 300;
const EDGE = 12;

/** A device whose memory cannot be opened remembers nothing, and the tour then stays quiet. */
const CLOSED_STORE: TourStore = {
  getItem: () => { throw new Error('storage is closed'); },
  setItem: () => { throw new Error('storage is closed'); },
};

function deviceStore(): TourStore {
  try {
    return window.localStorage;
  } catch {
    return CLOSED_STORE;
  }
}

const isShown = (element: Element): boolean => {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden';
};

/** The real button for a step: the one that is on the screen (a narrow screen and a wide one each have their own), the nearest to the eye. */
function findTarget(target: TourTarget): HTMLElement | null {
  const shown = [...document.querySelectorAll<HTMLElement>(`[data-tour~="${target}"]`)].filter(isShown);
  const inView = shown.filter((element) => {
    const rect = element.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= window.innerHeight;
  });
  return inView[inView.length - 1] ?? shown[shown.length - 1] ?? null;
}

const isMenuButton = (element: HTMLElement): boolean => element.hasAttribute('data-tour-menu');

/**
 * The walk through the real buttons at the first visit: the button is lit, a few words say what it is for, «Далее» goes on,
 * «Закрыть» ends the whole tour. The dim layer lets every press through (the buttons are real, and the emergency help stays at hand).
 * Shown once per part, per account, per device: the part counts as seen the moment it appears.
 */
export function FirstVisitTour({ part, userId, access, ready }: { part: TourPart; userId: string | null; access: TourAccess; ready: boolean }) {
  const { theme } = useTheme();
  const [stops, setStops] = useState<TourStop<HTMLElement>[] | null>(null);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardSize, setCardSize] = useState<Size>({ width: CARD_WIDTH, height: 130 });
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const decided = useRef(false);
  const accessRef = useRef(access);
  accessRef.current = access;
  const { dynamics, monthSummary, voiceInput, voiceChoice } = access;

  // Start: once the screen is ready, only if this account has not seen this part on this device.
  useEffect(() => {
    if (!ready || !userId || decided.current) return;
    const store = deviceStore();
    if (readTourState(store, userId)[part]) {
      decided.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      const found = resolveTourStops(tourStepsFor(part, accessRef.current), findTarget, isMenuButton);
      if (found.length === 0) return; // the buttons are not there (yet): nothing is marked, the next visit may try again
      decided.current = true;
      markTourPartDone(store, userId, part);
      setIndex(0);
      setStops(found);
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [ready, userId, part, dynamics, monthSummary, voiceInput, voiceChoice]);

  const finish = useCallback(() => {
    setStops(null);
    setBox(null);
  }, []);

  const close = useCallback(() => {
    if (userId) markTourClosed(deviceStore(), userId);
    finish();
  }, [finish, userId]);

  const next = useCallback(() => {
    if (!stops) return;
    if (index + 1 >= stops.length) {
      finish();
      return;
    }
    setBox(null);
    setIndex(index + 1);
  }, [finish, index, stops]);

  // Follow the lit button: on a new step, and when the screen is turned, resized or scrolled.
  useLayoutEffect(() => {
    if (!stops) return;
    const stop = stops[index];
    if (!stop) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const element = stop.element.isConnected && isShown(stop.element) ? stop.element : findTarget(stop.target);
      if (!element) {
        next(); // the button went away meanwhile: go on to the next one
        return;
      }
      const rect = element.getBoundingClientRect();
      setBox({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
    };
    stop.element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    measure();
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    return () => {
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [stops, index, next]);

  // The real size of the card, to place it well.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    setCardSize((current) => (Math.abs(current.width - rect.width) < 1 && Math.abs(current.height - rect.height) < 1 ? current : { width: rect.width, height: rect.height }));
  }, [stops, index, box]);

  useEffect(() => {
    if (!stops) return;
    nextRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [stops, index, close]);

  if (!stops || !box) return null;
  const stop = stops[index];
  if (!stop) return null;
  const last = index === stops.length - 1;
  const light = spotlightBox(box);
  const viewport: Size = { width: window.innerWidth, height: window.innerHeight };
  const width = Math.min(CARD_WIDTH, viewport.width - EDGE * 2);
  const place = placeCard(light, { width, height: cardSize.height }, viewport);

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[90]" role="dialog" aria-label="Знакомство с приложением" data-first-visit-tour={part}>
      <div
        aria-hidden
        className="absolute rounded-xl transition-all duration-200 motion-reduce:transition-none"
        style={{ top: light.top, left: light.left, width: light.width, height: light.height, boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)', border: '1.5px solid #c9a96e' }}
      />
      <div
        ref={cardRef}
        className={`pointer-events-auto absolute rounded-2xl border px-4 py-3 shadow-lg ${theme.border}`}
        style={{ top: place.top, left: place.left, width, background: theme.bgHex }}
      >
        <p className={`mb-1 text-[11px] font-light tabular-nums ${theme.textMuted}`}>{index + 1} из {stops.length}</p>
        <p className={`${theme.textPrimary} text-sm font-light leading-snug`} aria-live="polite">{stop.text}</p>
        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={close}
            className={`min-h-10 rounded-lg px-3 text-sm font-light ${theme.textSecondary} ${theme.surfaceHover}`}
          >
            Закрыть
          </button>
          <button
            ref={nextRef}
            type="button"
            onClick={next}
            className={`min-h-10 rounded-lg border px-5 text-sm font-light transition-colors duration-200 ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover} ${theme.btnText}`}
          >
            {last ? 'Готово' : 'Далее'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
