/**
 * Run: npx tsx src/lib/conversationNaming.cases.test.ts
 * A conversation is named from the first words of the person. The saved introduction of the very first conversation of an account
 * (src/lib/firstContact.ts) is a message of Stacy, not of the person, so it must not make the conversation look "already begun".
 */

import { conversationAwaitsFirstWords } from './conversationNaming';

// This project has no @types/node, so `node:fs` has no type declarations under tsconfig.app.json even though it runs fine via tsx.
// A dynamic import keeps the specifier untyped (the same way conversationDynamicsView.cases.test.ts does it).
const nodeFs = (await import(/* @vite-ignore */ 'node:fs' as string)) as {
  readFileSync: (path: URL, encoding: string) => string;
};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

assert(conversationAwaitsFirstWords([]), 'an empty conversation awaits the first words');
assert(conversationAwaitsFirstWords([{ sender: 'ai' }]), 'only the saved introduction of Stacy: the person has not written yet');
assert(conversationAwaitsFirstWords([{ sender: 'ai' }, { sender: 'ai' }]), 'any number of messages of Stacy alone');
assert(!conversationAwaitsFirstWords([{ sender: 'user' }]), 'the person has written: the name is already given');
assert(!conversationAwaitsFirstWords([{ sender: 'ai' }, { sender: 'user' }, { sender: 'ai' }]), 'introduction, then the person, then the answer');

// The chat screen must use it when it opens a conversation that already holds messages (it once set «not new» there unconditionally).
const chatScreen = nodeFs.readFileSync(new URL('../components/screens/ChatScreen.tsx', import.meta.url), 'utf8');
assert(chatScreen.includes('setIsNewRoom(conversationAwaitsFirstWords(rows))'), 'the chat screen asks the helper whether the person has written');
assert(!/setIsNewRoom\(false\);\s*const suppressAiId/.test(chatScreen), 'and no longer says "not new" just because some message is saved');

console.log('conversationNaming: ok');
