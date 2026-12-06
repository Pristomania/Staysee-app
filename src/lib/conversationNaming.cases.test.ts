/**
 * Run: npx tsx src/lib/conversationNaming.cases.test.ts
 * A conversation is named from the first WORDS of the person.
 *  - The saved introduction of the very first conversation (src/lib/firstContact.ts) is a message of Stacy, not of the person.
 *  - A picture without a word gives no name: the name waits for the first words (the rename once turned it into «Новая беседа» for good).
 *  - A conversation that already holds the person's words but has no name gets one when it is opened.
 */

import {
  conversationAwaitsFirstWords,
  titleFromWords,
  titleToGiveOnOpen,
} from './conversationNaming';

// This project has no @types/node, so `node:fs` has no type declarations under tsconfig.app.json even though it runs fine via tsx.
// A dynamic import keeps the specifier untyped (the same way conversationDynamicsView.cases.test.ts does it).
const nodeFs = (await import(/* @vite-ignore */ 'node:fs' as string)) as {
  readFileSync: (path: URL, encoding: string) => string;
};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function same(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const ai = (content: string) => ({ sender: 'ai', content });
const user = (content: string) => ({ sender: 'user', content });
const INTRO = 'Привет. Я Стэйси.';
const PICTURE = '[Фото 1: Закат над морем.]';

// ── Does the conversation still wait for the first words? ──
assert(conversationAwaitsFirstWords([]), 'an empty conversation awaits the first words');
assert(conversationAwaitsFirstWords([ai(INTRO)]), 'only the saved introduction of Stacy: the person has not written yet');
assert(conversationAwaitsFirstWords([ai(INTRO), ai('ещё')]), 'any number of messages of Stacy alone');
assert(!conversationAwaitsFirstWords([user('мне тяжело')]), 'the person has written');
assert(!conversationAwaitsFirstWords([ai(INTRO), user('привет'), ai('да')]), 'introduction, then the person, then the answer');
assert(conversationAwaitsFirstWords([user(PICTURE), ai('вижу закат')]), 'a picture alone is not words: the name still waits');
assert(conversationAwaitsFirstWords([user('  \n' + PICTURE)]), 'blank text plus a picture is not words either');
assert(!conversationAwaitsFirstWords([user(PICTURE), ai('вижу закат'), user('это море')]), 'the words may come in a later message');
assert(!conversationAwaitsFirstWords([user(`Посмотри\n\n${PICTURE}`)]), 'words with a picture are words');

// ── The name taken from the words ──
same(titleFromWords('мне тяжело'), 'мне тяжело', 'the first words are the name');
same(titleFromWords('мне очень тяжело сегодня на работе'), 'мне очень тяжело сегодня на', 'five words at most');
same(titleFromWords('Сегодня тревожно'), 'Про тревогу', 'the existing keyword names stay');
same(titleFromWords(''), null, 'no words, no name (the blank name used to be saved as «Новая беседа»)');
same(titleFromWords('   \n  '), null, 'blanks give no name');
same(titleFromWords(PICTURE), null, 'a picture alone gives no name');
same(titleFromWords(`Посмотри\n\n${PICTURE}`), 'Посмотри', 'the picture lines are not part of the name');

// ── What an unnamed conversation is called when it is opened ──
same(titleToGiveOnOpen('', [ai(INTRO), user('мне тяжело'), ai('я рядом')]), 'мне тяжело', 'empty name, the person has written');
same(titleToGiveOnOpen(null, [user('мне тяжело')]), 'мне тяжело', 'no name at all');
same(titleToGiveOnOpen(undefined, [user('мне тяжело')]), 'мне тяжело', 'name not loaded');
same(titleToGiveOnOpen('Новая беседа', [user('мне тяжело')]), 'мне тяжело', 'the placeholder «Новая беседа»');
same(titleToGiveOnOpen('Новый диалог', [user('мне тяжело')]), 'мне тяжело', 'the old placeholder «Новый диалог»');
same(titleToGiveOnOpen('  ', [user('мне тяжело')]), 'мне тяжело', 'a blank name');
same(titleToGiveOnOpen('Про тревогу', [user('мне тяжело')]), null, 'a conversation that has a name is left alone');
same(titleToGiveOnOpen('Мой разговор', [user('мне тяжело')]), null, 'a name the person chose is never replaced');
same(titleToGiveOnOpen('', [ai(INTRO)]), null, 'nothing written yet: no name to give');
same(titleToGiveOnOpen('', []), null, 'an empty conversation');
same(titleToGiveOnOpen('', [user(PICTURE), ai('вижу закат')]), null, 'picture only: no name to give');
same(titleToGiveOnOpen('', [user(PICTURE), ai('вижу закат'), user('это море')]), 'это море', 'the first words of the person, from the later message');

// ── The chat screen uses them ──
const chatScreen = nodeFs.readFileSync(new URL('../components/screens/ChatScreen.tsx', import.meta.url), 'utf8');
assert(chatScreen.includes('setIsNewRoom(conversationAwaitsFirstWords(rows))'), 'opening a conversation asks the helper whether the person has written');
assert(!/setIsNewRoom\(false\);\s*const suppressAiId/.test(chatScreen), 'and no longer says "not new" just because some message is saved');
assert(chatScreen.includes('titleFromWords(content)'), 'sending names the conversation only from real words');
assert(!chatScreen.includes('generateTitle(content)'), 'and never saves a blank name');
assert(chatScreen.includes('titleToGiveOnOpen('), 'an unnamed conversation is named when it is opened');

console.log('conversationNaming: ok');
