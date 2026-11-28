import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { isShortWarningMuted, messageCharacters, muteShortWarning, warnsAboutShortMessage } from '../src/lib/shortMessage';

const limited = { unlimited: false, available: 100 };
const warns = (text: string, extra: Partial<Parameters<typeof warnsAboutShortMessage>[0]> = {}) =>
  warnsAboutShortMessage({ text, pictures: 0, counter: limited, ...extra });

describe('the question before a very short message', () => {
  it('counts what a person sees as one sign', () => {
    assert.equal(messageCharacters('  ага  '), 3);
    assert.equal(messageCharacters('👍🏽❤️'), 2);
    assert.equal(messageCharacters('   '), 0);
  });

  it('asks for up to four signs, whatever they say', () => {
    for (const text of ['ага', 'угу', 'да', 'окей', 'zzzz', '?', ' нет ']) assert.equal(warns(text), true, text);
    for (const text of ['ладно', 'не знаю', '', '   ']) assert.equal(warns(text), false, text);
  });

  it('does not ask when there is a picture, nothing left, or an unknown counter', () => {
    assert.equal(warns('да', { pictures: 1 }), false);
    assert.equal(warns('да', { counter: { unlimited: false, available: 0 } }), false);
    assert.equal(warns('да', { counter: null }), false);
  });

  it('asks on an account without a limit too, whatever its own count says', () => {
    assert.equal(warns('да', { counter: { unlimited: true, available: 0 } }), true);
  });

  it('stands between the send button and the sending in the chat', () => {
    const chat = readFileSync(new URL('../src/components/screens/ChatScreen.tsx', import.meta.url), 'utf8');
    const send = chat.slice(chat.indexOf('async function handleSend('), chat.indexOf('const turnId = resolveTurnId('));
    assert.match(send, /if \(shortGate\.holds\(confirmedShort\)\) return;/);
    assert.match(chat, /onClick=\{\(\) => void handleSend\(\)\}/);
    assert.match(chat, /onSend=\{\(forGood\) => \{ shortGate\.close\(forGood\); void handleSend\(true\); \}\}/);
  });

  it('remembers «Больше не напоминать» for that person, also when the browser refuses to store', () => {
    const kept = new Map<string, string>();
    const store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
    assert.equal(isShortWarningMuted('person-1', store), false);
    muteShortWarning('person-1', store);
    assert.equal(isShortWarningMuted('person-1', store), true);
    assert.equal(isShortWarningMuted('person-2', store), false);
    assert.deepEqual([...kept.values()], ['yes']);
    const refusing = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    assert.equal(isShortWarningMuted('person-3', refusing), false);
    muteShortWarning('person-3', refusing);
    assert.equal(isShortWarningMuted('person-3', refusing), true);
  });
});
