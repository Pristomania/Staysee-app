/**
 * Run: npx tsx src/lib/bootScreen.cases.test.ts
 * When the page is loaded anew (a reload for a new version, a swipe back from the payment page, the phone dropping the page while the app was
 * folded) the person stays in the section they had open instead of landing on the conversations (owner's wish of 05.12.2026).
 * Only the sections that need no conversation can be put back at once: the list of conversations is not known yet when the page starts.
 */
import {
  RESTORABLE_SCREENS,
  RESTORE_WINDOW_MS,
  bootStateToShow,
  noteLeft,
  noteLeftForPayment,
  readBootMarks,
  restorableBootState,
  type MarkStore,
} from './bootScreen.ts';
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

// ── The time window and the payment mark (owner, 06.12.2026): after a long absence the app opens on the conversations;
//    after leaving for the payment page the person comes back to «Тарифы» whenever they return ──
const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
const MIN = 60 * 1000;
const noMarks = { leftAt: null, leftForPayment: false };
assert(RESTORE_WINDOW_MS === 30 * MIN, 'the window is 30 minutes');

const fresh = bootStateToShow(state('profile'), { leftAt: NOW - 5 * MIN, leftForPayment: false }, NOW);
assert(fresh !== null && fresh.screen === 'profile', 'the cabinet is put back 5 minutes after it was left');
assert(bootStateToShow(state('profile'), { leftAt: NOW - RESTORE_WINDOW_MS, leftForPayment: false }, NOW) !== null, 'exactly at the limit still counts');
assert(bootStateToShow(state('profile'), { leftAt: NOW - 35 * MIN, leftForPayment: false }, NOW) === null, 'after 35 minutes the conversations open');
assert(bootStateToShow(state('profile'), noMarks, NOW) === null, 'no time known: the conversations');
assert(bootStateToShow(state('profile'), { leftAt: NOW + 5 * MIN, leftForPayment: false }, NOW) === null, 'a time in the future (a clock that moved) is not trusted');
assert(bootStateToShow(state('tariffs'), { leftAt: NOW - 3 * 24 * 60 * MIN, leftForPayment: true }, NOW)?.screen === 'tariffs', 'Tariffs after leaving for payment, days later');
assert(bootStateToShow(state('tariffs'), { leftAt: null, leftForPayment: true }, NOW)?.screen === 'tariffs', 'Tariffs after leaving for payment, no time needed');
assert(bootStateToShow(state('tariffs'), { leftAt: NOW - 35 * MIN, leftForPayment: false }, NOW) === null, 'Tariffs only looked at, 35 minutes ago: the conversations');
assert(bootStateToShow(state('profile'), { leftAt: NOW - 3 * 24 * 60 * MIN, leftForPayment: true }, NOW) === null, 'the payment mark opens Tariffs only, not the cabinet');
assert(bootStateToShow(state('chat'), { leftAt: NOW - MIN, leftForPayment: true }, NOW) === null, 'a screen that needs a conversation is never put back');
assert(bootStateToShow(null, { leftAt: NOW - MIN, leftForPayment: true }, NOW) === null, 'no state, nothing to put back');

function memory(): MarkStore & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = value; },
    removeItem: (key) => { delete data[key]; },
  };
}
const closed: MarkStore = {
  getItem: () => { throw new Error('storage is closed'); },
  setItem: () => { throw new Error('storage is closed'); },
  removeItem: () => { throw new Error('storage is closed'); },
};

const store = memory();
let marks = readBootMarks(store);
assert(marks.leftAt === null && marks.leftForPayment === false, 'a fresh store has no marks');
noteLeft(store, NOW - 4 * MIN);
noteLeftForPayment(store);
marks = readBootMarks(store);
assert(marks.leftAt === NOW - 4 * MIN && marks.leftForPayment === true, 'the marks come back as written');

const spoiled = memory();
spoiled.data['staysee-left-at'] = 'abc';
assert(readBootMarks(spoiled).leftAt === null, 'a spoiled time is no time');
let threw = false;
try {
  const broken = readBootMarks(closed);
  assert(broken.leftAt === null && broken.leftForPayment === false, 'a closed store gives no marks');
  noteLeft(closed, NOW);
  noteLeftForPayment(closed);
} catch {
  threw = true;
}
assert(!threw, 'a closed store never breaks the start');

console.log('All bootScreen cases passed.');
