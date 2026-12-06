// Keeps the first-visit tour tied to the real buttons: every lit button of the tour has its mark in the real component,
// the tour is mounted once for the whole application, and the narrow-screen menu is marked so that the walk can open it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const read = (path) => readFileSync(fileURLToPath(new URL(`../src/${path}`, import.meta.url)), 'utf8');

// Where the mark of each target must stand. A target of the conversation header is also a row of the «⋯» menu of a narrow screen.
const MARKS = {
  theme: ['components/ThemePicker.tsx'],
  size: ['components/InterfaceSizePicker.tsx'],
  start: ['components/screens/MainScreen.tsx'],
  cabinet: ['components/screens/MainScreen.tsx'],
  'cabinet-sections': ['components/screens/ProfileScreen.tsx'],
  'cabinet-back': ['components/screens/ProfileScreen.tsx'],
  dictation: ['components/screens/ChatScreen.tsx'],
  listen: ['components/chat/ListenButton.tsx'],
  // The «⋯» button itself: lit first on a narrow screen, before the rows of its menu.
  'chat-menu': ['components/chat/MobileChatActions.tsx'],
  'voice-choice': ['components/screens/ChatScreen.tsx', 'components/chat/MobileChatActions.tsx'],
  notes: ['components/screens/ChatScreen.tsx', 'components/chat/MobileChatActions.tsx'],
  'notes-add': ['components/screens/ConversationNotesScreen.tsx'],
  dynamics: ['components/screens/ChatScreen.tsx', 'components/chat/MobileChatActions.tsx'],
  'dynamics-create': ['components/screens/ConversationDynamicsScreen.tsx'],
};

// A mark is a `data-tour` on the element itself, or `backTour` handed to the back arrow of a screen header (it writes the `data-tour`).
const hasMark = (source, target) => new RegExp(`(?:data-tour|backTour)="([^"]* )?${target}( [^"]*)?"`).test(source);
const hasOwnMark = (source, target) => source.includes(`data-tour="${target}"`);

test('the list of tour targets in the code and in this test are the same', () => {
  const source = read('lib/firstVisitTour.ts');
  const block = source.match(/TOUR_TARGETS = \[([^\]]*)\]/);
  assert.ok(block, 'TOUR_TARGETS is not found');
  const targets = [...block[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.deepEqual([...targets].sort(), Object.keys(MARKS).sort());
});

for (const [target, files] of Object.entries(MARKS)) {
  test(`the button «${target}» carries its mark`, () => {
    for (const file of files) assert.ok(hasMark(read(file), target), `${file} has no data-tour="${target}"`);
  });
}

test('the «⋯» button of a narrow screen carries the actions folded into it and is marked as a menu, with its panel', () => {
  const source = read('components/chat/MobileChatActions.tsx');
  assert.ok(source.includes('data-tour="chat-menu dynamics notes voice-choice"') && /data-tour-menu/.test(source), 'the «⋯» button');
  assert.match(source, /data-tour-panel/, 'the panel of the menu');
});

test('each row of the narrow-screen menu that the walk lights has its own mark', () => {
  const source = read('components/chat/MobileChatActions.tsx');
  for (const target of ['dynamics', 'notes', 'voice-choice']) assert.ok(hasOwnMark(source, target), `the row ${target}`);
});

test('pressing the card of the walk does not close the menu the walk has opened', () => {
  assert.match(read('components/chat/MobileChatActions.tsx'), /data-first-visit-tour/);
});

test('the tour is mounted once, for the whole application, not on a screen', () => {
  assert.match(read('App.tsx'), /<FirstVisitTour\b/);
  for (const screen of ['MainScreen', 'ChatScreen', 'ProfileScreen']) {
    assert.doesNotMatch(read(`components/screens/${screen}.tsx`), /<FirstVisitTour\b/, screen);
  }
});

test('the send button is not marked for the tour', () => {
  assert.doesNotMatch(read('components/screens/ChatScreen.tsx'), /data-tour="[^"]*send/i);
});

test('«Начать беседу» is lit on both buttons that start a conversation (the empty list and the end of the list)', () => {
  const marks = read('components/screens/MainScreen.tsx').match(/data-tour="start"/g) ?? [];
  assert.ok(marks.length >= 2, `found ${marks.length}`);
});

test('the back arrow of the cabinet carries its words and its mark; the header writes both', () => {
  const profile = read('components/screens/ProfileScreen.tsx');
  assert.match(profile, /backTour="cabinet-back"/);
  assert.match(profile, /backText=/);
  const header = read('components/layout/screenUi.tsx');
  assert.match(header, /data-tour=\{backTour\}/);
  assert.match(header, /\{backText &&/);
});

test('the walk ends when the person goes to a screen none of its steps is on', () => {
  const source = read('components/FirstVisitTour.tsx');
  assert.match(source, /walkLeftBehind\(run\.stops, screen\)/);
});

test('a part begins only while the page is looked at, and the state is read again at the moment of beginning', () => {
  const source = read('components/FirstVisitTour.tsx');
  assert.match(source, /canBeginPart\(screen, readTourState\(store, userId\), document\.visibilityState === 'visible'\)/);
  assert.match(source, /addEventListener\('visibilitychange'/);
  assert.match(source, /removeEventListener\('visibilitychange'/);
});

test('the words of a step name the «⋯» menu when its real button is in the menu', () => {
  const source = read('components/FirstVisitTour.tsx');
  assert.match(source, /tourText\(stop, view\.inMenu\)/);
  assert.match(source, /inMenu: hit\.viaMenu \|\| !!panel/);
});
