/**
 * Run: npx tsx src/lib/bootScreen.cases.test.ts
 * When the page is loaded anew (a reload for a new version, a swipe back from the payment page, the phone dropping the page while the app was
 * folded) the person stays in the section they had open instead of landing on the conversations (owner's wish of 05.12.2026).
 * Only the sections that need no conversation can be put back at once: the list of conversations is not known yet when the page starts.
 */
import { restorableBootState, RESTORABLE_SCREENS } from './bootScreen.ts';
import { APP_HISTORY_TAG } from './appHistory.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const state = (screen: string, extra: Record<string, unknown> = {}) => ({
  app: APP_HISTORY_TAG,
  screen,
  conversationId: null,
  memoryReturnScreen: 'chat',
  notesReturnScreen: 'chat',
  dynamicsReturnScreen: 'chat',
  legalReturnScreen: 'profile',
  ...extra,
});

for (const screen of ['tariffs', 'profile', 'conversation-guide', 'conversation-notes']) {
  const back = restorableBootState(state(screen));
  assert(back !== null && back.screen === screen, `${screen} is put back`);
}
assert(RESTORABLE_SCREENS.length === 4, 'exactly the four sections that need no conversation');

// what needs a conversation, what is a start or a sign-in, and what is not ours stays as it was: the conversations screen
for (const screen of ['main', 'chat', 'memory', 'conversation-dynamics', 'welcome', 'login', 'register', 'reset-password', 'terms', 'privacy']) {
  assert(restorableBootState(state(screen)) === null, `${screen} is not put back`);
}
assert(restorableBootState(null) === null, 'no state, nothing to put back');
assert(restorableBootState({ screen: 'tariffs' }) === null, 'a state that is not the app\'s own is never used');
assert(restorableBootState('tariffs') === null, 'a string is not a state');

// a conversation never rides along, and a state from an older build with fields missing is filled with the usual returns
const odd = restorableBootState({ app: APP_HISTORY_TAG, screen: 'tariffs', conversationId: 'c-1' });
assert(odd !== null && odd.conversationId === null, 'no conversation is carried into a section that needs none');
assert(odd.memoryReturnScreen === 'chat' && odd.notesReturnScreen === 'chat' && odd.dynamicsReturnScreen === 'chat' && odd.legalReturnScreen === 'profile', 'missing returns get their usual values');
const kept = restorableBootState(state('profile', { legalReturnScreen: 'terms' }));
assert(kept !== null && kept.legalReturnScreen === 'terms', 'a return that was stored is kept');

console.log('All bootScreen cases passed.');
