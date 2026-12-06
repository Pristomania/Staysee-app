import {
  TOUR_MAX_STEPS,
  TOUR_TEXT_MAX_CHARS,
  canBeginPart,
  journeyFor,
  markTourClosed,
  markTourPartDone,
  partToStart,
  pickTourElement,
  placeCard,
  readTourState,
  spotlightBox,
  tourStorageKey,
  tourText,
  walkLeftBehind,
  withMenuStep,
  MENU_TARGETS,
  type TourAccess,
  type TourStore,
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
const PLANS = [FREE, BASIC, PREMIUM];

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

const targets = (part: 'list' | 'chat' | 'cabinet', access: TourAccess) => journeyFor(part, access).map((stop) => stop.target);

await runCase('the list part goes theme, size, «Начать беседу», then only lights the cabinet button, on every plan', () => {
  for (const access of PLANS) {
    assertList(targets('list', access), ['theme', 'size', 'start', 'cabinet']);
    assertList(journeyFor('list', access).map((stop) => stop.screen), ['main', 'main', 'main', 'main']);
    assert(journeyFor('list', access).every((stop) => !stop.go && !stop.back), 'the list walk never leads away by itself');
  }
});

await runCase('the cabinet part lights the sections and the way back to the conversations, on every plan', () => {
  for (const access of PLANS) {
    assertList(targets('cabinet', access), ['cabinet-sections', 'cabinet-back']);
    assertList(journeyFor('cabinet', access).map((stop) => stop.screen), ['profile', 'profile']);
  }
});

await runCase('the words of the new steps are the ones the owner approved', () => {
  const texts = new Map(journeyFor('list', PREMIUM).concat(journeyFor('cabinet', PREMIUM)).map((stop) => [stop.target, stop.text]));
  assertEqual(texts.get('start'), 'Начните здесь: нажмите «Начать беседу»');
  assertEqual(texts.get('cabinet'), 'Личный кабинет: тариф, записки, память, документы');
  assertEqual(texts.get('cabinet-sections'), 'Здесь всё, что может понадобиться');
  assertEqual(texts.get('cabinet-back'), 'Отсюда можно вернуться к беседам');
});

await runCase('a walk is over when the person goes to a screen none of its steps is on, and not in the moment after «back»', () => {
  const list = journeyFor('list', BASIC);
  assertEqual(walkLeftBehind(list, 'main'), false);
  assertEqual(walkLeftBehind(list, 'chat'), true, 'pressing «Начать беседу» ends the list walk');
  assertEqual(walkLeftBehind(list, 'profile'), true, 'going to the cabinet ends the list walk (its own part begins there)');
  const chat = journeyFor('chat', PREMIUM);
  assertEqual(walkLeftBehind(chat, 'chat'), false);
  assertEqual(walkLeftBehind(chat, 'conversation-notes'), false, 'the screen is still the notes for a frame after «back»');
  assertEqual(walkLeftBehind(chat, 'conversation-dynamics'), false);
  assertEqual(walkLeftBehind(chat, 'main'), true);
  assertEqual(walkLeftBehind(chat, 'profile'), true);
  const cabinet = journeyFor('cabinet', BASIC);
  assertEqual(walkLeftBehind(cabinet, 'profile'), false);
  assertEqual(walkLeftBehind(cabinet, 'conversation-notes'), true);
  assertEqual(walkLeftBehind(cabinet, 'main'), true);
});

await runCase('the conversation part follows the plan: free sees only the notes', () => {
  assertList(targets('chat', FREE), ['notes', 'notes-add']);
});

await runCase('the conversation part follows the plan: basic adds the voice input and the dynamics', () => {
  assertList(targets('chat', BASIC), ['dictation', 'notes', 'notes-add', 'dynamics', 'dynamics-create']);
});

await runCase('the conversation part follows the plan: premium adds «Слушать» and the choice of the voice', () => {
  assertList(
    targets('chat', PREMIUM),
    ['dictation', 'listen', 'voice-choice', 'notes', 'notes-add', 'dynamics', 'dynamics-create'],
  );
});

await runCase('the stops that stay in the conversation come first, the ones that lead away come after', () => {
  const stops = journeyFor('chat', PREMIUM);
  const firstAway = stops.findIndex((stop) => stop.go);
  assert(firstAway > 0);
  assert(stops.slice(0, firstAway).every((stop) => stop.screen === 'chat' && !stop.go), 'a stay-in stop after the first leaving one');
});

await runCase('a button that leads away is followed by a stop on the screen it leads to, and a stop with «back» brings the person home', () => {
  for (const access of PLANS) {
    for (const part of ['list', 'chat', 'cabinet'] as const) {
      const stops = journeyFor(part, access);
      stops.forEach((stop, index) => {
        if (stop.go) {
          const after = stops[index + 1];
          assert(after && after.screen !== stop.screen, `${part}: nothing to lead into after ${stop.target}`);
        }
        if (stop.back) {
          const leaving = stops.slice(0, index).reverse().find((candidate) => candidate.go);
          assert(leaving, `${part}: «back» without a stop that led away`);
          const next = stops[index + 1];
          if (next) assertEqual(next.screen, leaving.screen, `${part}: after «back» the next stop must be on the screen the person left`);
        }
      });
    }
  }
});

await runCase('the dynamics step says weekly on basic and weekly with the month on premium', () => {
  const basic = journeyFor('chat', BASIC).find((stop) => stop.target === 'dynamics');
  const premium = journeyFor('chat', PREMIUM).find((stop) => stop.target === 'dynamics');
  assert(basic && premium, 'both plans have the dynamics step');
  assert(/недел/i.test(basic.text) && !/месяц/i.test(basic.text), `basic: ${basic.text}`);
  assert(/недел/i.test(premium.text) && /месяц/i.test(premium.text), `premium: ${premium.text}`);
});

await runCase('the send button is never explained', () => {
  for (const part of ['list', 'chat', 'cabinet'] as const) {
    for (const access of PLANS) {
      for (const stop of journeyFor(part, access)) {
        assert(!/send/i.test(stop.target), `target ${stop.target}`);
        assert(!/отправит/i.test(stop.text), `text ${stop.text}`);
      }
    }
  }
});

await runCase('the tour is short: few steps and short words', () => {
  for (const part of ['list', 'chat', 'cabinet'] as const) {
    for (const access of PLANS) {
      const stops = journeyFor(part, access);
      assert(stops.length >= 1 && stops.length <= TOUR_MAX_STEPS, `${part}: ${stops.length} steps`);
      for (const stop of stops) assert(stop.text.length <= TOUR_TEXT_MAX_CHARS, `too long (${stop.text.length}): ${stop.text}`);
    }
  }
});

await runCase('each part starts on its own screen, once, and never while the other one is not seen yet on a wrong screen', () => {
  const none = { list: false, chat: false, cabinet: false };
  assertEqual(partToStart('main', none), 'list');
  assertEqual(partToStart('chat', none), 'chat');
  assertEqual(partToStart('profile', none), 'cabinet');
  assertEqual(partToStart('tariffs', none), null);
  assertEqual(partToStart('main', { ...none, list: true }), null);
  assertEqual(partToStart('chat', { ...none, list: true }), 'chat');
  assertEqual(partToStart('chat', { ...none, chat: true }), null);
  assertEqual(partToStart('profile', { ...none, cabinet: true }), null);
  assertEqual(partToStart('main', { list: true, chat: true, cabinet: true }), null);
});

await runCase('a person who has not seen the tour sees both parts', () => {
  const state = readTourState(memoryStore(), 'user-1');
  assertEqual(state.list, false);
  assertEqual(state.chat, false);
  assertEqual(state.cabinet, false);
});

await runCase('an account that finished the older two parts sees the cabinet part once', () => {
  const key = tourStorageKey('user-1');
  const store = memoryStore({ [key]: JSON.stringify({ list: true, chat: true }) });
  const state = readTourState(store, 'user-1');
  assertEqual(state.list, true);
  assertEqual(state.chat, true);
  assertEqual(state.cabinet, false, 'the stored state of the earlier version has no cabinet key');
  assertEqual(partToStart('profile', state), 'cabinet');
  markTourPartDone(store, 'user-1', 'cabinet');
  assertEqual(readTourState(store, 'user-1').cabinet, true);
  assertEqual(readTourState(store, 'user-1').list, true, 'finishing the cabinet part keeps the others');
  assertEqual(partToStart('profile', readTourState(store, 'user-1')), null, 'and it is not shown again');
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
  assertEqual(state.cabinet, true);
});

await runCase('a closed or broken memory of the device means «do not show», never «show again every time»', () => {
  const closed = readTourState(brokenStore, 'user-1');
  assertEqual(closed.list, true);
  assertEqual(closed.chat, true);
  assertEqual(closed.cabinet, true);
  const garbage = readTourState(memoryStore({ [tourStorageKey('user-1')]: '{not json' }), 'user-1');
  assertEqual(garbage.list, true);
  assertEqual(garbage.chat, true);
  assertEqual(garbage.cabinet, true);
  markTourPartDone(brokenStore, 'user-1', 'list'); // must not throw
  markTourClosed(brokenStore, 'user-1');
});

await runCase('the same part is not written twice', () => {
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

await runCase('the card does not cover the open menu the lit row belongs to', () => {
  const row = { top: 90, left: 200, width: 180, height: 44 };
  const menu = { top: 50, left: 150, width: 240, height: 200 };
  const place = placeCard(row, { width: 280, height: 120 }, { width: 390, height: 800 }, menu);
  assert(place.top >= menu.top + menu.height, `the card (${place.top}) starts above the end of the menu (${menu.top + menu.height})`);
});

await runCase('the light around the button is a little wider than the button', () => {
  const box = spotlightBox({ top: 100, left: 50, width: 40, height: 30 });
  assertEqual(box.top, 94);
  assertEqual(box.left, 44);
  assertEqual(box.width, 52);
  assertEqual(box.height, 42);
});

await runCase('of two buttons for one step the menu row wins over the «⋯» button that holds it', () => {
  const picked = pickTourElement([
    { element: 'menu-button', shown: true, menu: true, inView: true },
    { element: 'menu-row', shown: true, menu: false, inView: true },
  ]);
  assertEqual(picked?.element, 'menu-row');
  assertEqual(picked?.viaMenu, false);
});

await runCase('with the menu closed the «⋯» button is the one to light', () => {
  const picked = pickTourElement([
    { element: 'menu-button', shown: true, menu: true, inView: true },
    { element: 'hidden-wide-button', shown: false, menu: false, inView: false },
  ]);
  assertEqual(picked?.element, 'menu-button');
  assertEqual(picked?.viaMenu, true);
});

await runCase('a button that is not on the screen is not picked, and a button in view wins over one out of view', () => {
  assertEqual(pickTourElement([{ element: 'gone', shown: false, menu: false, inView: false }]), null);
  assertEqual(pickTourElement([]), null);
  const picked = pickTourElement([
    { element: 'old-answer', shown: true, menu: false, inView: false },
    { element: 'latest-answer', shown: true, menu: false, inView: true },
  ]);
  assertEqual(picked?.element, 'latest-answer');
  const lastInView = pickTourElement([
    { element: 'a', shown: true, menu: false, inView: true },
    { element: 'b', shown: true, menu: false, inView: true },
  ]);
  assertEqual(lastInView?.element, 'b', 'among buttons in view the last (the latest answer) is lit');
});

await runCase('a page nobody looks at does not begin a part (the other tab of the same browser must not use up the walk)', () => {
  const none = { list: false, chat: false, cabinet: false };
  assertEqual(canBeginPart('main', none, false), null, 'a hidden page');
  assertEqual(canBeginPart('main', none, true), 'list');
  assertEqual(canBeginPart('chat', none, false), null);
  assertEqual(canBeginPart('chat', none, true), 'chat');
  assertEqual(canBeginPart('profile', none, false), null);
  assertEqual(canBeginPart('main', { ...none, list: true }, true), null, 'a part that is seen stays seen');
});

await runCase('on a narrow screen the walk lights the «⋯» button first, right before the first row of its menu', () => {
  for (const access of PLANS) {
    const wide = journeyFor('chat', access);
    assertList(withMenuStep(wide, false).map((stop) => stop.target), wide.map((stop) => stop.target), 'a wide screen has no «⋯» button to light');
    const narrow = withMenuStep(wide, true);
    const at = narrow.findIndex((stop) => stop.target === 'chat-menu');
    assert(at >= 0, 'the «⋯» step is there');
    assert(MENU_TARGETS.has(narrow[at + 1].target), 'it comes right before the first row of the menu');
    assert(narrow.slice(0, at).every((stop) => !MENU_TARGETS.has(stop.target)), 'and after nothing that sits in the menu');
    assertList(narrow.filter((stop) => stop.target !== 'chat-menu').map((stop) => stop.target), wide.map((stop) => stop.target), 'no other step changes');
    assert(narrow.length <= TOUR_MAX_STEPS, `${narrow.length} steps`);
    const menu = narrow[at];
    assert(menu.text.includes('⋯') && menu.text.length <= TOUR_TEXT_MAX_CHARS, `the words of the «⋯» step: ${menu.text}`);
    assert(!menu.go && !menu.back, 'it only shows the button; «Далее» opens the menu by itself at the next step');
  }
  assertList(withMenuStep([], true), [], 'a walk with nothing in the menu gets no «⋯» step');
});

await runCase('on a narrow screen the steps of the «⋯» menu say that the row is in the menu', () => {
  const inMenu = new Set(['notes', 'dynamics', 'voice-choice']);
  for (const access of PLANS) {
    for (const stop of journeyFor('chat', access)) {
      assertEqual(tourText(stop, false), stop.text, 'the wide screen keeps the plain words');
      if (inMenu.has(stop.target)) {
        assert(stop.menuText && stop.menuText.includes('⋯'), `${stop.target}: the words for the menu must name the «⋯» button`);
        assert(stop.menuText.length <= TOUR_TEXT_MAX_CHARS, `too long (${stop.menuText.length}): ${stop.menuText}`);
        assertEqual(tourText(stop, true), stop.menuText);
      } else {
        assertEqual(tourText(stop, true), stop.text, `${stop.target} is not in the menu: same words`);
      }
    }
  }
});
