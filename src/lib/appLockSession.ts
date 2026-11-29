/**
 * Whether the person has already shown who they are in this open page: by the code, by the password, or by having just
 * set the code. Kept in memory only, so that a page opened again asks anew.
 */
let openFor: string | null = null;
let version = 0;
const listeners = new Set<() => void>();

export const appLockSession = {
  openFor: (): string | null => openFor,
  open(userId: string): void {
    openFor = userId;
    for (const listener of listeners) listener();
  },
  close(): void {
    openFor = null;
    for (const listener of listeners) listener();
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
