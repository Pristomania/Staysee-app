import { composerMaxHeight, resizeChatComposer } from './chatComposerLayout';

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  if (!Object.is(actual, expected)) {
    throw new Error(`${message}: ${String(actual)} !== ${String(expected)}`);
  }
}

// The box grows with the text up to two fifths of what is visible, never less than the old four lines
// (owner's request of 29.11.2026: a long dictated text could not be corrected in a small window).
assertEqual(composerMaxHeight(800), 320, 'a phone without the keyboard');
assertEqual(composerMaxHeight(420), 168, 'the keyboard is open: less is visible');
assertEqual(composerMaxHeight(250), 120, 'never smaller than before');
assertEqual(composerMaxHeight(0), 120, 'an unknown size');

const textarea = {
  scrollHeight: 84,
  style: { height: '24px' },
};

resizeChatComposer(textarea);
assertEqual(textarea.style.height, '84px', 'programmatic transcript expands the composer');

textarea.scrollHeight = 28;
resizeChatComposer(textarea);
assertEqual(textarea.style.height, '28px', 'shorter draft shrinks the composer again');

const view = globalThis as unknown as { visualViewport?: { height: number } | null; innerHeight?: number };
view.visualViewport = { height: 800 };
const long = { scrollHeight: 900, style: { height: '24px' } };
resizeChatComposer(long);
assertEqual(long.style.height, '320px', 'a long text takes up to two fifths of the visible height');
view.visualViewport = { height: 420 };
resizeChatComposer(long);
assertEqual(long.style.height, '168px', 'smaller again while the keyboard is open');
view.visualViewport = null;
view.innerHeight = 700;
resizeChatComposer(long);
assertEqual(long.style.height, '280px', 'a browser without the visible-area size uses the window');
view.innerHeight = undefined;

const scrollingTextarea = {
  scrollHeight: 400,
  scrollTop: 0,
  style: { height: '24px' },
};
resizeChatComposer(scrollingTextarea, 120, true);
assertEqual(
  scrollingTextarea.scrollTop,
  400,
  'live dictation that overflows the cap keeps the newest text in view',
);

// Measuring shrinks the box for a moment, and a real box forgets where it was scrolled to.
let height = '24px';
const editedTextarea = {
  scrollHeight: 900,
  scrollTop: 260,
  style: {
    get height() { return height; },
    set height(value: string) {
      height = value;
      if (value === 'auto') editedTextarea.scrollTop = 0;
    },
  },
};
resizeChatComposer(editedTextarea, 320);
assertEqual(
  editedTextarea.scrollTop,
  260,
  'a person correcting the middle of a long text stays where they are; forcing another position would fight them',
);

console.log('chatComposerLayout.cases.test.ts — all passed');
