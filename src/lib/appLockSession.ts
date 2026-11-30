/**
 * Whether the person has already shown who they are: by the code, by the password, or by having just set the code. A
 * page loaded anew within five minutes of the person being there does not ask again (owner's decision of 01.12.2026);
 * what is noted for that lives in this tab only and goes when the app is closed.
 */
import { AWAY_LOCK_MS } from './appLock';

const OPEN_KEY = 'staysee:app-code-open';
/** Touches come in streams: the time is noted at most this often, and always when the page is left. */
const NOTE_EVERY_MS = 5_000;

/** The person the app stays open for, from what was noted before the page was loaded anew. */
export function openedHere(raw: string | null, now: number): string | null {
  try {
    const value = JSON.parse(raw ?? 'null') as { userId?: unknown; at?: unknown } | null;
    if (typeof value?.userId !== 'string' || typeof value.at !== 'number') return null;
    const away = now - value.at;
    // A clock moved back is not a reason to stay open.
    return away >= 0 && away < AWAY_LOCK_MS ? value.userId : null;
  } catch {
    return null;
  }
}

function noted(): string | null {
  try {
    return sessionStorage.getItem(OPEN_KEY);
  } catch {
    return null;
  }
}

let openFor: string | null = openedHere(noted(), Date.now());
let notedAt = 0;
let version = 0;
const listeners = new Set<() => void>();

function note(userId: string | null, now: number): void {
  notedAt = userId ? now : 0;
  try {
    if (userId) sessionStorage.setItem(OPEN_KEY, JSON.stringify({ userId, at: now }));
    else sessionStorage.removeItem(OPEN_KEY);
  } catch {
    // Nothing is kept: a page loaded anew asks for the code.
  }
}

export const appLockSession = {
  openFor: (): string | null => openFor,
  open(userId: string): void {
    openFor = userId;
    note(userId, Date.now());
    for (const listener of listeners) listener();
  },
  close(): void {
    openFor = null;
    note(null, 0);
    for (const listener of listeners) listener();
  },
  /** The person is here (a touch), or is just leaving the page. */
  seen(options: { now?: number; leaving?: boolean } = {}): void {
    const now = options.now ?? Date.now();
    if (!openFor || (!options.leaving && now - notedAt < NOTE_EVERY_MS)) return;
    note(openFor, now);
  },
  /** Counts saved codes, so that every screen that shows whether there is one looks again. */
  version: (): number => version,
  codeSaved(): void {
    version += 1;
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

const NOTICE_KEY = 'staysee:app-code-notice';

/** The line the sign-in screen shows after five wrong codes. */
export const APP_CODE_EXHAUSTED_COPY = 'Код введён неверно 5 раз. Войдите с паролем.';

export function rememberAppCodeNotice(): void {
  try {
    sessionStorage.setItem(NOTICE_KEY, '1');
  } catch {
    // The person is signed out either way.
  }
}

export function peekAppCodeNotice(): boolean {
  try {
    return sessionStorage.getItem(NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

export function forgetAppCodeNotice(): void {
  try {
    sessionStorage.removeItem(NOTICE_KEY);
  } catch {
    // Nothing was kept.
  }
}
