import { APP_HISTORY_TAG, isAppHistoryState, type AppHistoryState } from './appHistory';
import type { Screen } from '../types';

/**
 * The section the person had open stays open when the page is loaded anew: a reload for a new version, a swipe back from the payment page,
 * the phone dropping the page while the app was folded (owner's wish of 05.12.2026; before this every new load landed on the conversations).
 * The browser keeps the state of the history entry across such a load; the app reads it once, before anything can write over it.
 *
 * Only the sections that need no conversation are put back: the list of conversations is not known yet when the page starts, and a screen of
 * a conversation without it would send the person back to the conversations anyway.
 *
 * Only a QUICK return puts a section back (owner, 06.12.2026: «всегда список бесед», except the way back from payment): the page must have
 * been hidden no more than RESTORE_WINDOW_MS ago. A person who left for the payment page comes back to «Тарифы» whenever they return.
 */
export const RESTORABLE_SCREENS: readonly Screen[] = ['profile', 'tariffs', 'conversation-guide', 'conversation-notes'];

const chatOrProfile = (value: unknown, fallback: 'chat' | 'profile'): 'chat' | 'profile' => (value === 'chat' || value === 'profile' ? value : fallback);

/** The state to show again, or null when this one is not a section to put back (or is not the app's own). */
export function restorableBootState(state: unknown): AppHistoryState | null {
  if (!isAppHistoryState(state) || !RESTORABLE_SCREENS.includes(state.screen)) return null;
  return {
    app: APP_HISTORY_TAG,
    screen: state.screen,
    conversationId: null,
    memoryReturnScreen: chatOrProfile(state.memoryReturnScreen, 'chat'),
    notesReturnScreen: chatOrProfile(state.notesReturnScreen, 'chat'),
    dynamicsReturnScreen: chatOrProfile(state.dynamicsReturnScreen, 'chat'),
    legalReturnScreen: typeof state.legalReturnScreen === 'string' ? state.legalReturnScreen : 'profile',
  };
}

/** How long a section stays «open» for a person who left: a reload for a new version, a phone that dropped the page. */
export const RESTORE_WINDOW_MS = 30 * 60 * 1000;

export interface BootMarks {
  /** When the page was last hidden (ms), or null when it is not known. */
  leftAt: number | null;
  /** The person pressed pay and the browser went to the payment page. */
  leftForPayment: boolean;
}

/** The part of `sessionStorage` the marks need; a test hands a plain object instead. */
export interface MarkStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const LEFT_AT_KEY = 'staysee-left-at';
const LEFT_FOR_PAYMENT_KEY = 'staysee-left-for-payment';

/** A closed or spoiled memory knows nothing: the start is then the list of conversations. */
export function readBootMarks(store: MarkStore): BootMarks {
  try {
    const raw = store.getItem(LEFT_AT_KEY);
    const leftAt = raw === null ? null : Number(raw);
    return {
      leftAt: leftAt !== null && Number.isFinite(leftAt) ? leftAt : null,
      leftForPayment: store.getItem(LEFT_FOR_PAYMENT_KEY) === '1',
    };
  } catch {
    return { leftAt: null, leftForPayment: false };
  }
}

export function noteLeft(store: MarkStore, now: number): void {
  try {
    store.setItem(LEFT_AT_KEY, String(now));
  } catch {
    /* Nothing to do: the next start finds no time and opens the list of conversations. */
  }
}

export function noteLeftForPayment(store: MarkStore): void {
  try {
    store.setItem(LEFT_FOR_PAYMENT_KEY, '1');
  } catch {
    /* Same: no mark, no way back to «Тарифы» by itself. */
  }
}

/** The section to show again, or null: not a section to put back, or the person was away too long. */
export function bootStateToShow(state: unknown, marks: BootMarks, now: number): AppHistoryState | null {
  const back = restorableBootState(state);
  if (!back) return null;
  if (back.screen === 'tariffs' && marks.leftForPayment) return back;
  if (marks.leftAt === null) return null;
  const away = now - marks.leftAt;
  return away >= 0 && away <= RESTORE_WINDOW_MS ? back : null;
}

function sessionMarks(): MarkStore | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Called right before the browser goes to the payment page. */
export function markLeavingForPayment(): void {
  const store = sessionMarks();
  if (store) noteLeftForPayment(store);
}

let pending: AppHistoryState | null = null;
try {
  if (typeof window !== 'undefined') {
    const store = sessionMarks();
    // Read first, then start writing: the listeners below would write over the time of the last visit.
    pending = bootStateToShow(window.history.state, store ? readBootMarks(store) : { leftAt: null, leftForPayment: false }, Date.now());
    const left = () => {
      const marks = sessionMarks();
      if (marks) noteLeft(marks, Date.now());
    };
    window.addEventListener('pagehide', left);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') left();
    });
  }
} catch {
  pending = null;
}

/** The section to show once the person is known to be signed in; given out one time only. */
export function takeBootScreen(): AppHistoryState | null {
  const state = pending;
  pending = null;
  if (state) {
    try {
      sessionMarks()?.removeItem(LEFT_FOR_PAYMENT_KEY);
    } catch {
      /* The mark stays; it is read together with the saved state of the page only. */
    }
  }
  return state;
}
