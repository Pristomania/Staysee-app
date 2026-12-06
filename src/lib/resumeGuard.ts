/**
 * The window of the phone came back from being folded and showed an empty screen (owner, 05.12.2026, twice in an hour). Nothing reached the
 * server: the page was alive and counted itself as ready. A moment after the page comes back or starts, the guard checks that it is drawn
 * (a frame is produced) and has something in it. If not: a push to the drawing, a note to the server, and as the last resort the page is loaded
 * once more (never twice within two minutes, so a page that cannot start does not loop).
 */

export const CHECK_AFTER_MS = 1500;
export const RECHECK_AFTER_MS = 2500;
export const STARTUP_CHECK_MS = 7000;
export const RELOAD_GAP_MS = 2 * 60 * 1000;

export interface ResumeGuardDeps {
  now(): number;
  isVisible(): boolean;
  /** Calls back when the browser draws the next frame; never when the window is not drawing at all. */
  nextFrame(cb: () => void): void;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(id: unknown): void;
  /** Something the person can see or touch is in the page. */
  hasContent(): boolean;
  nudgePaint(): void;
  report(message: string, details: Record<string, unknown>): void;
  reload(): void;
  lastReloadAt(): number;
  markReload(): void;
}

type Phase = 'return' | 'start';

export function createResumeGuard(deps: ResumeGuardDeps) {
  let latest = 0;
  let timers: unknown[] = [];

  function look(phase: Phase, hiddenMs: number | null, delay: number): void {
    const mine = ++latest;
    for (const id of timers) deps.clearTimer(id);
    timers = [];
    let drawn = false;
    deps.nextFrame(() => { drawn = true; });
    const facts = (extra: Record<string, unknown> = {}) => ({ phase, hiddenMs: hiddenMs ?? -1, ...extra });
    timers.push(deps.setTimer(() => {
      if (mine !== latest || !deps.isVisible()) return;
      const hasContent = deps.hasContent();
      if (drawn && hasContent) return;
      deps.nudgePaint();
      deps.report(`page looked blank (${phase})`, facts({ painted: drawn, hasContent }));
      drawn = false;
      deps.nextFrame(() => { drawn = true; });
      timers.push(deps.setTimer(() => {
        if (mine !== latest || !deps.isVisible()) return;
        const stillContent = deps.hasContent();
        if (drawn && stillContent) {
          deps.report(`page recovered after a repaint push (${phase})`, facts({ painted: true, hasContent: true }));
          return;
        }
        if (deps.now() - deps.lastReloadAt() < RELOAD_GAP_MS) {
          deps.report(`page still blank, reload held back (${phase})`, facts({ painted: drawn, hasContent: stillContent }));
          return;
        }
        deps.markReload();
        deps.report(`page still blank, reloading (${phase})`, facts({ painted: drawn, hasContent: stillContent }));
        deps.reload();
      }, RECHECK_AFTER_MS));
    }, delay));
  }

  return {
    /** The page is in front of the person again after `hiddenMs` away (null when not known). */
    onReturn(hiddenMs: number | null): void {
      look('return', hiddenMs, CHECK_AFTER_MS);
    },
    /** The page has just started. */
    onStart(): void {
      look('start', null, STARTUP_CHECK_MS);
    },
  };
}

const RELOAD_KEY = 'staysee:resume-guard-reload-at';

/** True when something is in the page that a person can read or touch (a spinner counts: a page that is still loading is not an empty one). */
function pageHasContent(): boolean {
  const root = document.getElementById('root');
  if (!root) return true;
  if ((root.innerText ?? '').trim().length > 0) return true;
  return root.querySelector('button, input, textarea, select, img, svg, canvas, video, [role="status"], .animate-spin') !== null;
}

/** A frame with a changed layer: the window is asked to draw the page again. Only used on a page that already looks empty. */
function nudgePaint(): void {
  const el = document.documentElement;
  el.style.transform = 'translateZ(0)';
  window.requestAnimationFrame(() => { el.style.transform = ''; });
  window.dispatchEvent(new Event('resize'));
}

/**
 * A window that a program drives (the test windows of the checks) says so in `navigator.webdriver`; a person's window never does.
 * Such a window is open but often not shown: it has content and is never asked for a frame, which the guard would take for a blank screen
 * and send the owner an alert «белый экран у людей» (06.12.2026, three alerts in a row from two test windows).
 */
export function isDrivenByProgram(nav: { webdriver?: boolean } | undefined): boolean {
  return nav?.webdriver === true;
}

/** The one place that touches the page. */
export function startResumeGuard(report: ResumeGuardDeps['report'], reload: () => void): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (isDrivenByProgram(typeof navigator === 'undefined' ? undefined : navigator)) return;
  const guard = createResumeGuard({
    now: () => Date.now(),
    isVisible: () => document.visibilityState === 'visible',
    nextFrame: (cb) => { window.requestAnimationFrame(() => cb()); },
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (id) => window.clearTimeout(id as number),
    hasContent: pageHasContent,
    nudgePaint,
    report,
    reload,
    lastReloadAt: () => {
      try { return Number(window.sessionStorage.getItem(RELOAD_KEY) ?? 0) || 0; } catch { return 0; }
    },
    markReload: () => {
      try { window.sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* without it the guard may reload twice, never more often than the gap allows elsewhere */ }
    },
  });
  let hiddenAt: number | null = document.visibilityState === 'hidden' ? Date.now() : null;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    const away = hiddenAt === null ? null : Date.now() - hiddenAt;
    hiddenAt = null;
    guard.onReturn(away);
  });
  window.addEventListener('pageshow', (event) => {
    if ((event as PageTransitionEvent).persisted) guard.onReturn(null);
  });
  guard.onStart();
}
