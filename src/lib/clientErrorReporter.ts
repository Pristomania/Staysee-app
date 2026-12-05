/**
 * The app tells the server when it breaks on the person's phone or computer (02.12.2026, migration 154).
 *
 * Before this the owner learned of a white screen, a request that fails or a phone that «hangs» only when the person wrote about it.
 * A report is a technical picture: what kind of failure, a cleaned one-line text, which screen, which build, the kind of connection and
 * screen, how long it took. It never carries what the person wrote: texts are cleaned here (and again on the server), the reporter sends
 * at most 8 reports per page, the same error once, and nothing is tied to an account (the id is a random number the browser keeps).
 *
 * `createClientErrorReporter` and `wrapFetchForReports` have no browser in them so that the tests run anywhere; `startClientErrorReporting`
 * at the bottom is the one place that touches the page.
 */

export type ClientErrorKind =
  | 'js_error'
  | 'unhandled_rejection'
  | 'render_error'
  | 'resource_failed'
  | 'preload_failed'
  | 'request_failed'
  | 'startup_slow'
  | 'long_task';

/** The first screen did not appear in this time: the person is already waiting too long. */
export const STARTUP_SLOW_MS = 15_000;
/** The first screen appeared, but later than this: the person waited. */
export const STARTUP_LATE_MS = 8_000;
const MAX_REPORTS_PER_PAGE = 8;
const SLOW_REQUEST_MS = 25_000;
const LONG_TASK_MS = 5_000;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const LONG_HEX = /\b[0-9a-f]{24,}\b/gi;
const LONG_NUMBER = /\b\d{9,}\b/g;
const URL_WITH_TAIL = /(https?:\/\/[^\s"'<>)\]]+?)[?#][^\s"'<>)\]]*/g;

/** A text with what could identify a person or open an account taken out, on one line, cut to `max` (the server does the same again). */
export function sanitizeText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(URL_WITH_TAIL, '$1')
    .replace(JWT, '<token>')
    .replace(EMAIL, '<email>')
    .replace(UUID, '<id>')
    .replace(LONG_HEX, '<hex>')
    .replace(LONG_NUMBER, '<number>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function sanitizeStack(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .split(/\r?\n/)
    .map((line) => sanitizeText(line, 200))
    .filter(Boolean)
    .join('\n')
    .slice(0, 1500);
}

/** «script /assets/index-AbC123.js»: which file did not load, by its path alone (no address of ours, no query). */
export function describeResourceTarget(tagName: string, url: string): string {
  const tag = tagName.toLowerCase();
  if (!url || /\s/.test(url)) return tag;
  try {
    return `${tag} ${new URL(url, 'https://x.invalid').pathname}`.slice(0, 120);
  } catch {
    return tag;
  }
}

export interface ReporterContext {
  route: string;
  build: string;
  signedIn: boolean;
  online: boolean | null;
  effectiveType: string | null;
  viewport: string;
  installId: string;
}

export interface ReporterDeps {
  /** Fire and forget: the reporter never waits for the answer. */
  send(body: Record<string, unknown>): void;
  now(): number;
  context(): ReporterContext;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(id: unknown): void;
}

export interface ClientErrorReporter {
  report(kind: ClientErrorKind, error: unknown, details?: Record<string, unknown>): void;
  /** The first screen is shown. */
  markReady(): void;
}

function cleanDetails(details: Record<string, unknown> | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!details) return out;
  let count = 0;
  for (const [key, value] of Object.entries(details)) {
    if (count >= 12 || !/^[A-Za-z0-9_]{1,24}$/.test(key)) continue;
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = Math.round(value * 100) / 100;
    else if (typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'string') out[key] = sanitizeText(value, 120);
    else continue;
    count += 1;
  }
  return out;
}

export function createClientErrorReporter(deps: ReporterDeps): ClientErrorReporter {
  const seen = new Set<string>();
  let sent = 0;
  let ready = false;
  let startupReported = false;
  const startedAt = deps.now();

  function post(kind: ClientErrorKind, message: string, stack: string, details: Record<string, unknown> | undefined): void {
    const key = `${kind}|${message.slice(0, 80)}`;
    if (seen.has(key) || sent >= MAX_REPORTS_PER_PAGE) return;
    seen.add(key);
    sent += 1;
    const context = deps.context();
    try {
      deps.send({
        kind,
        message,
        stack,
        route: context.route,
        build: context.build,
        signedIn: context.signedIn,
        online: context.online,
        effectiveType: context.effectiveType,
        viewport: context.viewport,
        installId: context.installId,
        details: cleanDetails(details),
      });
    } catch {
      // A report that cannot be sent is not worth breaking anything for.
    }
  }

  function reportStartup(message: string, details: Record<string, unknown>): void {
    if (startupReported) return;
    startupReported = true;
    post('startup_slow', message, '', details);
  }

  const watchdog = deps.setTimer(() => {
    if (!ready) reportStartup(`first screen not shown in ${STARTUP_SLOW_MS / 1000} s`, { waitedMs: STARTUP_SLOW_MS });
  }, STARTUP_SLOW_MS);

  return {
    report(kind, error, details) {
      const message = sanitizeText(error instanceof Error ? error.message || error.name : typeof error === 'string' ? error : 'unknown error', 300) || 'unknown error';
      const stack = error instanceof Error ? sanitizeStack(error.stack) : '';
      post(kind, message, stack, details);
    },
    markReady() {
      if (ready) return;
      ready = true;
      deps.clearTimer(watchdog);
      const took = deps.now() - startedAt;
      if (took >= STARTUP_LATE_MS) reportStartup('first screen shown late', { readyMs: took });
    },
  };
}

export interface FetchWrapOptions {
  isOnline(): boolean;
  /** The page is being reloaded or closed: the browser cuts off every request in flight, and that is not a trouble of the server. */
  isLeaving(): boolean;
  /** The address the reports go to: never reported itself, so a broken report cannot make more reports. */
  reportPath: string;
  /** Only requests to our own server are of interest: others are not reported. */
  ownPrefix: string;
  now(): number;
}

/**
 * A fetch that behaves exactly like the original and tells the reporter about trouble with our own server: a server error (5xx), no answer
 * at all while the phone has a connection, or an answer that took very long. A refusal the app expects (401, 403, 404, 409, 429), a request the
 * app itself cancelled and a request cut off because the page is being reloaded or closed are not trouble.
 */
export function wrapFetchForReports(original: typeof fetch, reporter: ClientErrorReporter, options: FetchWrapOptions): typeof fetch {
  const wrapped = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const startedAt = options.now();
    let path = '';
    let method = 'GET';
    try {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      path = new URL(raw, 'https://x.invalid').pathname;
      method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET') ?? 'GET').toUpperCase();
    } catch {
      path = '';
    }
    const watched = path.startsWith(options.ownPrefix) && path !== options.reportPath;
    try {
      const response = await original(input as RequestInfo, init);
      if (watched) {
        const took = options.now() - startedAt;
        if (response.status >= 500) reporter.report('request_failed', `server answered ${response.status}`, { path, method, status: response.status, ms: took });
        else if (took >= SLOW_REQUEST_MS) reporter.report('request_failed', 'server answered very slowly', { path, method, status: response.status, ms: took });
      }
      return response;
    } catch (error) {
      const aborted = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
      if (watched && !aborted && options.isOnline() && !options.isLeaving()) {
        reporter.report('request_failed', 'no answer from the server', { path, method, outcome: 'network', ms: options.now() - startedAt });
      }
      throw error;
    }
  };
  return wrapped as typeof fetch;
}

// ── The page: the one place that touches the browser ──

const INSTALL_ID_KEY = 'staysee:install-id';
let currentRoute = '';
let started = false;
let leavingPage = false;

/**
 * The one door for reloading the page by itself (a new version, the button of a notice, a screen that broke): it says «I am leaving» BEFORE it asks
 * the browser. The requests cut off by a reload came earlier than the browser's own «pagehide», and were reported as «no answer from the server».
 */
export function reloadPage(): void {
  leavingPage = true;
  window.location.reload();
}
let readyHook: (() => void) | null = null;

/** The app tells which screen the person is on (a word like «chat»); reports carry it. */
export function setReportRoute(route: string): void {
  currentRoute = /^[a-z0-9_/-]{1,60}$/i.test(route) ? route : '';
}

/** The first screen is shown (the app calls it once it knows whether the person is signed in). */
export function markAppReady(): void {
  readyHook?.();
}

function installId(): string {
  try {
    const kept = localStorage.getItem(INSTALL_ID_KEY);
    if (kept && /^[0-9a-f-]{36}$/i.test(kept)) return kept;
    const made = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
    localStorage.setItem(INSTALL_ID_KEY, made);
    return made;
  } catch {
    return '00000000-0000-4000-8000-000000000000';
  }
}

function currentBuild(): string {
  const scripts = document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]');
  for (const script of Array.from(scripts)) {
    const match = /\/assets\/(index-[A-Za-z0-9_-]+)\.js$/.exec(script.getAttribute('src') ?? '');
    if (match) return match[1].slice(0, 40);
  }
  return '';
}

/** Starts the reporting on this page. Safe to call more than once; does nothing outside a browser. */
export function startClientErrorReporting(isSignedIn: () => boolean, target: { url: string; anonKey: string }): void {
  if (started || typeof window === 'undefined' || typeof document === 'undefined') return;
  started = true;
  const endpoint = `${target.url}/functions/v1/client-error-report`;
  const reportPath = new URL(endpoint, window.location.origin).pathname;
  const realFetch = window.fetch.bind(window);
  const id = installId();

  const reporter = createClientErrorReporter({
    send: (body) => {
      // Not sendBeacon: it cannot carry the key. A fetch with keepalive survives the page closing just the same.
      void realFetch(endpoint, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${target.anonKey}`, apikey: target.anonKey },
        body: JSON.stringify(body),
      }).catch(() => {});
    },
    now: () => performance.now(),
    context: () => {
      const connection = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
      return {
        route: currentRoute,
        build: currentBuild(),
        signedIn: isSignedIn(),
        online: typeof navigator.onLine === 'boolean' ? navigator.onLine : null,
        effectiveType: connection?.effectiveType ?? null,
        viewport: `${Math.round(window.innerWidth)}x${Math.round(window.innerHeight)}`,
        installId: id,
      };
    },
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (timerId) => window.clearTimeout(timerId as number),
  });
  readyHook = () => reporter.markReady();

  window.fetch = wrapFetchForReports(window.fetch.bind(window), reporter, {
    isOnline: () => navigator.onLine !== false,
    isLeaving: () => leavingPage,
    reportPath,
    ownPrefix: new URL(target.url, window.location.origin).pathname.replace(/\/?$/, '/'),
    now: () => performance.now(),
  });

  // The page going away (a reload for a new version, a closed tab) cuts off what is in flight; a page brought back from the cache is a page again.
  // «beforeunload» comes first (a pressed F5, a closed tab); no part of the app holds it back with a question, so the mark cannot stay by mistake.
  window.addEventListener('beforeunload', () => { leavingPage = true; });
  window.addEventListener('pagehide', () => { leavingPage = true; });
  window.addEventListener('pageshow', () => { leavingPage = false; });

  // Capture phase: a script, style or image that did not load does not bubble up, but it passes here.
  window.addEventListener('error', (event) => {
    const element = event.target as (HTMLElement & { src?: string; href?: string }) | null;
    if (element && element !== (window as unknown as HTMLElement) && element.tagName) {
      reporter.report('resource_failed', describeResourceTarget(element.tagName, element.src ?? element.href ?? ''));
      return;
    }
    reporter.report('js_error', event.error ?? event.message ?? 'script error');
  }, true);
  window.addEventListener('unhandledrejection', (event) => reporter.report('unhandled_rejection', event.reason ?? 'rejected without a reason'));
  window.addEventListener('vite:preloadError', (event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    reporter.report('preload_failed', payload instanceof Error ? payload : 'a part of the app did not load');
  });

  // «The phone hangs»: the page stood still for seconds.
  try {
    if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration >= LONG_TASK_MS) reporter.report('long_task', 'the page stood still', { ms: entry.duration });
        }
      }).observe({ entryTypes: ['longtask'] });
    }
  } catch {
    // Not every browser has it.
  }

  reportRender = (error, componentStack) => reporter.report('render_error', error, { where: componentStack });
  reportHealth = (message, details) => reporter.report('render_error', message, details);
}

let reportRender: (error: unknown, componentStack: string) => void = () => {};
let reportHealth: (message: string, details: Record<string, unknown>) => void = () => {};

/** The page came back (or started) and looked empty: the guard of src/lib/resumeGuard.ts tells what it saw. */
export function reportPageHealth(message: string, details: Record<string, unknown>): void {
  reportHealth(message, details);
}

/** The screen could not be drawn (called by the safety net around the app). */
export function reportRenderError(error: unknown, componentStack: string): void {
  reportRender(error, sanitizeText(componentStack.split('\n').slice(0, 3).join(' '), 120));
}
