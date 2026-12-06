import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext';
import {
  canBeginPart,
  journeyFor,
  markTourClosed,
  markTourPartDone,
  pickTourElement,
  placeCard,
  readTourState,
  spotlightBox,
  tourText,
  walkLeftBehind,
  type Box,
  type Size,
  type TourAccess,
  type TourPart,
  type TourStop,
  type TourStore,
  type TourTarget,
} from '../lib/firstVisitTour';

/** How long a screen is given to settle before the walk begins. */
const SETTLE_MS = 700;
/** How often the walk looks for the first button before it gives up (it tries again at the next visit of the screen). */
const START_TRIES = 8;
const START_RETRY_MS = 500;
/** How long the walk waits for the button of a step on a screen it has just come to, before it goes on without it. */
const ARRIVAL_PATIENCE_MS = 2500;
/** How long a button may be gone (a screen being redrawn) before the step is dropped. */
const LOST_PATIENCE_MS = 3000;
const CARD_WIDTH = 300;
const EDGE = 12;
/** The steps whose button sits in the «⋯» menu of a narrow screen: the walk opens the menu itself. */
const MENU_TARGETS: ReadonlySet<TourTarget> = new Set<TourTarget>(['notes', 'dynamics', 'voice-choice']);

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

const rectOf = (element: Element): Box => {
  const rect = element.getBoundingClientRect();
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
};

const isShown = (element: Element): boolean => {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden';
};

interface Hit { element: HTMLElement; viaMenu: boolean }

/** The real button of a step as it is on the screen right now. */
function findTarget(target: TourTarget): Hit | null {
  const candidates = [...document.querySelectorAll<HTMLElement>(`[data-tour~="${target}"]`)].map((element) => {
    const rect = element.getBoundingClientRect();
    return {
      element,
      shown: isShown(element),
      menu: element.hasAttribute('data-tour-menu'),
      inView: rect.top >= 0 && rect.bottom <= window.innerHeight,
    };
  });
  return pickTourElement(candidates);
}

const sameBox = (a: Box, b: Box): boolean =>
  Math.abs(a.top - b.top) < 0.5 && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

interface Run { part: TourPart; stops: TourStop[]; index: number }
interface View { box: Box; avoid: Box | null; /** The real button is the «⋯» button or a row of its menu: the words then name the menu. */ inMenu: boolean }

/**
 * The walk through the real buttons at the first visit, one walk for the whole application: it follows the person from screen to
 * screen. The lit frame follows the real button every moment (the size of the interface, the theme, a menu opening, a scroll all move
 * it), pressing the lit button works as «Далее», «Далее» on a button that leads away presses it and, later, brings the person back, and
 * on a narrow screen the walk opens the «⋯» menu itself. «Закрыть» ends the whole tour. The dim layer lets every press through, so the
 * real buttons and the emergency help keep working. Each part counts as seen the moment it begins.
 */
export function FirstVisitTour({ userId, screen, access, ready, goBack }: {
  userId: string | null;
  /** The screen of the application the person is on now. */
  screen: string;
  access: TourAccess;
  ready: boolean;
  /** «Назад» of the application, for the steps that bring the person home. */
  goBack: () => void;
}) {
  const { theme } = useTheme();
  const [run, setRun] = useState<Run | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [cardSize, setCardSize] = useState<Size>({ width: CARD_WIDTH, height: 130 });
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const hitRef = useRef<Hit | null>(null);
  const lastView = useRef<View | null>(null);
  const openedMenuFor = useRef('');
  const accessRef = useRef(access);
  accessRef.current = access;
  const { dynamics, monthSummary, voiceInput, voiceChoice } = access;

  const stop = run ? run.stops[run.index] : undefined;
  const here = !!stop && stop.screen === screen;
  const stepKey = run ? `${run.part}:${run.index}` : '';

  const showView = useCallback((next: View | null) => {
    const before = lastView.current;
    if (before && next && sameBox(before.box, next.box) && (before.avoid === null) === (next.avoid === null) && before.inMenu === next.inMenu
      && (!before.avoid || !next.avoid || sameBox(before.avoid, next.avoid))) return;
    lastView.current = next;
    setView(next);
  }, []);

  const advance = useCallback(() => {
    hitRef.current = null;
    showView(null);
    setRun((current) => {
      if (!current) return current;
      return current.index + 1 >= current.stops.length ? null : { ...current, index: current.index + 1 };
    });
  }, [showView]);

  const close = useCallback(() => {
    if (userId) markTourClosed(deviceStore(), userId);
    hitRef.current = null;
    showView(null);
    setRun(null);
  }, [showView, userId]);

  // A person who goes away (signs out) takes the walk with them.
  useEffect(() => {
    if (!userId) setRun(null);
  }, [userId]);

  // A walk is over when the person goes to a screen none of its steps is on (pressed «Начать беседу», or went to the cabinet by
  // themselves): the part of the new screen can then begin. Each part counts as seen from its start, so nothing comes back.
  useEffect(() => {
    if (!run || !walkLeftBehind(run.stops, screen)) return;
    hitRef.current = null;
    showView(null);
    setRun(null);
  }, [run, screen, showView]);

  // Begin: on the screen where a part begins, once the first button is really there, if this account has not seen the part, and only
  // while somebody looks at the page: the tab that stays behind when the link of the e-mail opens in another one must not use the part up.
  useEffect(() => {
    if (run || !ready || !userId) return;
    const store = deviceStore();
    let tries = 0;
    let timer = 0;
    const attempt = () => {
      // Read again at the moment of beginning: another tab may have used the part up, or the page may have been hidden meanwhile.
      const part = canBeginPart(screen, readTourState(store, userId), document.visibilityState === 'visible');
      if (!part) return;
      const stops = journeyFor(part, accessRef.current);
      if (findTarget(stops[0].target)) {
        markTourPartDone(store, userId, part);
        setRun({ part, stops, index: 0 });
        return;
      }
      tries += 1;
      if (tries < START_TRIES) timer = window.setTimeout(attempt, START_RETRY_MS);
    };
    const begin = () => {
      tries = 0;
      window.clearTimeout(timer);
      timer = window.setTimeout(attempt, SETTLE_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') begin();
    };
    document.addEventListener('visibilitychange', onVisibility);
    begin();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [run, ready, userId, screen, dynamics, monthSummary, voiceInput, voiceChoice]);

  // Follow the real button of the step, every frame: a change of size or theme, a menu, a scroll, a keyboard all move it.
  useEffect(() => {
    if (!stop || !here) {
      hitRef.current = null;
      showView(null);
      return;
    }
    let frame = 0;
    let foundOnce = false;
    let lostSince = 0;
    const arrival = window.setTimeout(() => {
      if (!foundOnce) advance();
    }, ARRIVAL_PATIENCE_MS);
    const tick = () => {
      frame = window.requestAnimationFrame(tick);
      const hit = findTarget(stop.target);
      hitRef.current = hit;
      if (!hit) {
        showView(null);
        if (foundOnce) {
          lostSince = lostSince || performance.now();
          if (performance.now() - lostSince > LOST_PATIENCE_MS) advance();
        }
        return;
      }
      lostSince = 0;
      if (!foundOnce) {
        foundOnce = true;
        window.clearTimeout(arrival);
        hit.element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
      if (hit.viaMenu && MENU_TARGETS.has(stop.target) && openedMenuFor.current !== stepKey && hit.element.getAttribute('aria-expanded') === 'false') {
        openedMenuFor.current = stepKey;
        hit.element.click(); // the menu opens; the next frames find the row inside it
      }
      const panel = hit.element.closest('[data-tour-panel]');
      showView({ box: rectOf(hit.element), avoid: panel ? rectOf(panel) : null, inMenu: hit.viaMenu || !!panel });
    };
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(arrival);
    };
  }, [stop, here, stepKey, advance, showView]);

  // Pressing the lit button that leads away works as «Далее»: the walk goes on to the screen it leads to.
  useEffect(() => {
    if (!stop?.go || !here) return;
    const onPress = (event: MouseEvent) => {
      const hit = hitRef.current;
      if (!event.isTrusted || !hit || hit.viaMenu) return; // a press of the walk itself, or of the «⋯» button that only opens the menu
      if (event.target instanceof Node && hit.element.contains(event.target)) advance();
    };
    document.addEventListener('click', onPress, true);
    return () => document.removeEventListener('click', onPress, true);
  }, [stop, here, advance]);

  const next = useCallback(() => {
    if (!stop) return;
    if (stop.back) {
      goBack();
      advance();
      return;
    }
    const hit = hitRef.current;
    if (stop.go && hit) {
      hit.element.click(); // «Далее» presses the real button; when it only opens the menu, the person presses «Далее» once more
      if (!hit.viaMenu) advance();
      return;
    }
    advance();
  }, [advance, goBack, stop]);

  // The real size of the card, to place it well.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    setCardSize((current) => (Math.abs(current.width - rect.width) < 1 && Math.abs(current.height - rect.height) < 1 ? current : { width: rect.width, height: rect.height }));
  }, [view, stepKey]);

  const visible = !!(run && stop && here && view);

  useEffect(() => {
    if (!visible) return;
    nextRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, stepKey, close]);

  if (!run || !stop || !here || !view) return null;
  const last = run.index === run.stops.length - 1;
  const light = spotlightBox(view.box);
  const viewport: Size = { width: window.innerWidth, height: window.innerHeight };
  const width = Math.min(CARD_WIDTH, viewport.width - EDGE * 2);
  const place = placeCard(light, { width, height: cardSize.height }, viewport, view.avoid ?? undefined);

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[35]" role="dialog" aria-label="Знакомство с приложением" data-first-visit-tour={run.part}>
      <div
        aria-hidden
        className="absolute rounded-xl"
        style={{ top: light.top, left: light.left, width: light.width, height: light.height, boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)', border: '1.5px solid #c9a96e' }}
      />
      <div
        ref={cardRef}
        className={`pointer-events-auto absolute rounded-2xl border px-4 py-3 shadow-lg ${theme.border}`}
        style={{ top: place.top, left: place.left, width, background: theme.bgHex }}
      >
        <p className={`mb-1 text-[11px] font-light tabular-nums ${theme.textMuted}`}>{run.index + 1} из {run.stops.length}</p>
        <p className={`${theme.textPrimary} text-sm font-light leading-snug`} aria-live="polite">{tourText(stop, view.inMenu)}</p>
        <div className="mt-3 flex items-center justify-between gap-2">
          <button data-usage-id="FirstVisitTour.button.1"
            type="button"
            onClick={close}
            className={`min-h-10 rounded-lg px-3 text-sm font-light ${theme.textSecondary} ${theme.surfaceHover}`}
          >
            Закрыть
          </button>
          <button data-usage-id="FirstVisitTour.button.2"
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
