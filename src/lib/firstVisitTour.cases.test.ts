import {
  TOUR_MAX_STEPS,
  TOUR_TEXT_MAX_CHARS,
  markTourClosed,
  markTourPartDone,
  menuCaption,
  placeCard,
  readTourState,
  resolveTourStops,
  spotlightBox,
  tourStepsFor,
  tourStorageKey,
  type TourAccess,
  type TourStore,
  type TourTarget,
} from './firstVisitTour';

function assert(condition: unknown, message = 'assertion failed'): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message = 'values must be equal'): void {
  assert(Object.is(actual, expected), `${message}: ${String(actual)} !== ${String(expected)}`);
}

function assertList(actual: readonly unknown[], expected: readonly unknown[], message = 'lists must be equal'): void {
  assert(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
}

async function runCase(name: string, callback: () => void | Promise<void>): Promise<void> {
  await callback();
  console.log(`PASS: ${name}`);
}

const FREE: TourAccess = { dynamics: false, monthSummary: false, voiceInput: false, voiceChoice: false };
const BASIC: TourAccess = { dynamics: true, monthSummary: false, voiceInput: true, voiceChoice: false };
const PREMIUM: TourAccess = { dynamics: true, monthSummary: true, voiceInput: true, voiceChoice: true };

function memoryStore(initial: Record<string, string> = {}): TourStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = value; },
  };
}

const brokenStore: TourStore = {
  getItem: () => { throw new Error('storage is closed'); },
  setItem: () => { throw new Error('storage is closed'); },
};

await runCase('the list part shows the theme, the size, the cabinet and the new conversation on every plan', () => {
  for (const access of [FREE, BASIC, PREMIUM]) {
    assertList(tourStepsFor('list', access).map((step) => step.target), ['theme', 'size', 'cabinet', 'new-chat']);
  }
});

await runCase('the chat part follows the plan: free sees only the notes', () => {
  assertList(tourStepsFor('chat', FREE).map((step) => step.target), ['notes']);
});

await runCase('the chat part follows the plan: basic adds the dynamics and the voice input, not the voice of the answers', () => {
  assertList(tourStepsFor('chat', BASIC).map((step) => step.target), ['dynamics', 'notes', 'dictation']);
});

await runCase('the chat part follows the plan: premium adds the choice of the voice and «Слушать»', () => {
  assertList(
    tourStepsFor('chat', PREMIUM).map((step) => step.target),
    ['dynamics', 'notes', 'voice-choice', 'listen', 'dictation'],
  );
});

await runCase('the dynamics step says weekly on basic and weekly with the month on premium', () => {
  const basic = tourStepsFor('chat', BASIC).find((step) => step.target === 'dynamics');
  const premium = tourStepsFor('chat', PREMIUM).find((step) => step.target === 'dynamics');
  assert(basic && premium, 'both plans have the dynamics step');
  assert(/недел/i.test(basic.text) && !/месяц/i.test(basic.text), `basic: ${basic.text}`);
  assert(/недел/i.test(premium.text) && /месяц/i.test(premium.text), `premium: ${premium.text}`);
});

await runCase('the send button is never explained', () => {
  for (const part of ['list', 'chat'] as const) {
    for (const access of [FREE, BASIC, PREMIUM]) {
      for (const step of tourStepsFor(part, access)) {
        assert(!/send/i.test(step.target), `target ${step.target}`);
        assert(!/отправит/i.test(step.text), `text ${step.text}`);
      }
    }
  }
});

await runCase('the tour is short: few steps and short words, so it takes under a minute', () => {
  for (const part of ['list', 'chat'] as const) {
    for (const access of [FREE, BASIC, PREMIUM]) {
      const steps = tourStepsFor(part, access);
      assert(steps.length >= 1 && steps.length <= TOUR_MAX_STEPS, `${part}: ${steps.length} steps`);
      for (const step of steps) assert(step.text.length <= TOUR_TEXT_MAX_CHARS, `too long (${step.text.length}): ${step.text}`);
    }
  }
  const whole = tourStepsFor('list', PREMIUM).length + tourStepsFor('chat', PREMIUM).length;
  assert(whole * 6 <= 60, `${whole} steps at six seconds are more than a minute`);
});

await runCase('a person who has not seen the tour sees both parts', () => {
  const state = readTourState(memoryStore(), 'user-1');
  assertEqual(state.list, false);
  assertEqual(state.chat, false);
});

await runCase('a finished part is remembered for this account only', () => {
  const store = memoryStore();
  markTourPartDone(store, 'user-1', 'list');
  assertEqual(readTourState(store, 'user-1').list, true);
  assertEqual(readTourState(store, 'user-1').chat, false);
  assertEqual(readTourState(store, 'user-2').list, false, 'another account on the same device sees its own tour');
  markTourPartDone(store, 'user-1', 'chat');
  assertEqual(readTourState(store, 'user-1').chat, true);
  assertEqual(readTourState(store, 'user-1').list, true, 'finishing the second part keeps the first');
});

await runCase('«Закрыть» removes the whole tour, both parts', () => {
  const store = memoryStore();
  markTourClosed(store, 'user-1');
  const state = readTourState(store, 'user-1');
  assertEqual(state.list, true);
  assertEqual(state.chat, true);
});

await runCase('a closed or broken memory of the device means «do not show», never «show again every time»', () => {
  const closed = readTourState(brokenStore, 'user-1');
  assertEqual(closed.list, true);
  assertEqual(closed.chat, true);
  const garbage = readTourState(memoryStore({ [tourStorageKey('user-1')]: '{not json' }), 'user-1');
  assertEqual(garbage.list, true);
  assertEqual(garbage.chat, true);
  markTourPartDone(brokenStore, 'user-1', 'list'); // must not throw
  markTourClosed(brokenStore, 'user-1');
});

await runCase('the same part is not shown a second time', () => {
  const store = memoryStore();
  markTourPartDone(store, 'user-1', 'chat');
  markTourPartDone(store, 'user-1', 'chat');
  assertEqual(readTourState(store, 'user-1').chat, true);
  assertEqual(Object.keys(store.data).length, 1);
});

await runCase('the card sits below the button when there is room', () => {
  const place = placeCard({ top: 100, left: 300, width: 40, height: 40 }, { width: 280, height: 120 }, { width: 1000, height: 800 });
  assertEqual(place.top, 152);
  assertEqual(place.left, 180, 'centred under the button');
});

await runCase('the card goes above the button at the bottom of the screen', () => {
  const place = placeCard({ top: 740, left: 300, width: 40, height: 40 }, { width: 280, height: 120 }, { width: 1000, height: 800 });
  assertEqual(place.top, 740 - 12 - 120);
});

await runCase('the card stays inside the screen sideways', () => {
  const left = placeCard({ top: 100, left: 0, width: 40, height: 40 }, { width: 280, height: 120 }, { width: 390, height: 800 });
  assertEqual(left.left, 12);
  const right = placeCard({ top: 100, left: 350, width: 40, height: 40 }, { width: 280, height: 120 }, { width: 390, height: 800 });
  assertEqual(right.left, 390 - 280 - 12);
});

await runCase('a card that fits neither below nor above is kept on the screen', () => {
  const place = placeCard({ top: 20, left: 20, width: 340, height: 740 }, { width: 280, height: 120 }, { width: 390, height: 800 });
  assert(place.top >= 12 && place.top + 120 <= 800 - 12, `top ${place.top}`);
});

await runCase('the light around the button is a little wider than the button', () => {
  const box = spotlightBox({ top: 100, left: 50, width: 40, height: 30 });
  assertEqual(box.top, 94);
  assertEqual(box.left, 44);
  assertEqual(box.width, 52);
  assertEqual(box.height, 42);
});

await runCase('a step whose button is not on the screen is skipped', () => {
  const steps = tourStepsFor('chat', PREMIUM);
  const present: Partial<Record<TourTarget, string>> = { dynamics: 'dyn', notes: 'notes', dictation: 'mic' };
  const stops = resolveTourStops(steps, (target) => present[target] ?? null, () => false);
  assertList(stops.map((stop) => stop.target), ['dynamics', 'notes', 'dictation']);
});

await runCase('the actions folded into one menu button become one stop with one caption', () => {
  const steps = tourStepsFor('chat', PREMIUM);
  const menu = 'menu-button';
  const present: Partial<Record<TourTarget, string>> = { dynamics: menu, notes: menu, 'voice-choice': menu, dictation: 'mic' };
  const stops = resolveTourStops(steps, (target) => present[target] ?? null, (element) => element === menu);
  assertEqual(stops.length, 2);
  assertEqual(stops[0].element, menu);
  assertEqual(stops[0].text, menuCaption(['динамика', 'записки', 'выбор голоса']));
  assertEqual(stops[1].element, 'mic');
});

await runCase('the menu caption lists what is inside in plain Russian', () => {
  assertEqual(menuCaption(['записки']), 'В меню «⋯»: записки.');
  assertEqual(menuCaption(['динамика', 'записки']), 'В меню «⋯»: динамика и записки.');
  assertEqual(menuCaption(['динамика', 'записки', 'выбор голоса']), 'В меню «⋯»: динамика, записки и выбор голоса.');
});

await runCase('the tour never shows the same button twice outside a menu either', () => {
  const steps = tourStepsFor('list', BASIC);
  const stops = resolveTourStops(steps, () => 'same-button', () => false);
  assertEqual(stops.length, 1);
});
