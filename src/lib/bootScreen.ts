import { APP_HISTORY_TAG, isAppHistoryState, type AppHistoryState } from './appHistory';
import type { Screen } from '../types';

/**
 * The section the person had open stays open when the page is loaded anew: a reload for a new version, a swipe back from the payment page,
 * the phone dropping the page while the app was folded (owner's wish of 05.12.2026; before this every new load landed on the conversations).
 * The browser keeps the state of the history entry across such a load; the app reads it once, before anything can write over it.
 *
 * Only the sections that need no conversation are put back: the list of conversations is not known yet when the page starts, and a screen of
 * a conversation without it would send the person back to the conversations anyway.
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

let pending: AppHistoryState | null = null;
try {
  if (typeof window !== 'undefined') pending = restorableBootState(window.history.state);
} catch {
  pending = null;
}

/** The section to show once the person is known to be signed in; given out one time only. */
export function takeBootScreen(): AppHistoryState | null {
  const state = pending;
  pending = null;
  return state;
}
