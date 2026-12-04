// Keeps the first-visit tour tied to the real buttons: every lit button of the tour has its mark in the real component,
// the tour is mounted on both screens, and the narrow-screen menu is marked as a menu.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const read = (path) => readFileSync(fileURLToPath(new URL(`../src/${path}`, import.meta.url)), 'utf8');

// Where the mark of each target must stand. A target on the chat screen is also behind the «⋯» button of a narrow screen.
const MARKS = {
  theme: ['components/ThemePicker.tsx'],
  size: ['components/InterfaceSizePicker.tsx'],
  cabinet: ['components/screens/MainScreen.tsx'],
  'new-chat': ['components/screens/MainScreen.tsx'],
  notes: ['components/screens/ChatScreen.tsx', 'components/chat/MobileChatActions.tsx'],
  dynamics: ['components/screens/ChatScreen.tsx', 'components/chat/MobileChatActions.tsx'],
  'voice-choice': ['components/screens/ChatScreen.tsx', 'components/chat/MobileChatActions.tsx'],
  dictation: ['components/screens/ChatScreen.tsx'],
  listen: ['components/chat/ListenButton.tsx'],
};

const hasMark = (source, target) => new RegExp(`data-tour="([^"]* )?${target}( [^"]*)?"`).test(source);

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

test('the «⋯» button of a narrow screen is marked as a menu and carries the actions folded into it', () => {
  const source = read('components/chat/MobileChatActions.tsx');
  assert.match(source, /data-tour-menu/);
  assert.ok(hasMark(source, 'notes') && hasMark(source, 'dynamics') && hasMark(source, 'voice-choice'));
});

test('the tour is mounted on the list and on the conversation, each with its part', () => {
  assert.match(read('components/screens/MainScreen.tsx'), /<FirstVisitTour[^>]*part="list"/);
  assert.match(read('components/screens/ChatScreen.tsx'), /<FirstVisitTour[^>]*part="chat"/);
});

test('the send button is not marked for the tour', () => {
  assert.doesNotMatch(read('components/screens/ChatScreen.tsx'), /data-tour="[^"]*send/i);
});
