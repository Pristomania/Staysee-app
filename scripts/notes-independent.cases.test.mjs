// «Записки» belong to the person and to nothing else (owner's decision of 29.11.2026): one list, not tied to a
// conversation, not behind a conversation's lock, not shown inside a conversation's dynamics.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const diary = read('src/lib/progressDiary.ts');
const screen = read('src/components/screens/ConversationNotesScreen.tsx');
const app = read('src/App.tsx');
const part = (source, from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

describe('notes are independent of conversations', () => {
  it('are read and written without a conversation', () => {
    const reading = part(diary, 'export async function fetchSelfNotes', 'export async function fetchWeeklyDynamics');
    assert.match(reading, /\.eq\('user_id', userId\)\s*\.in\('entry_type', NOTE_TYPES\)/);
    assert.doesNotMatch(reading, /conversationId|\.eq\('conversation_id'/);
    const writing = part(diary, 'export async function addSelfNote', 'export async function updateProgressEntry');
    assert.doesNotMatch(writing, /conversationId|conversation_id/);
  });

  it('have one screen with no choice of a conversation, behind no conversation lock', () => {
    assert.doesNotMatch(screen, /ConversationScopePicker|conversationClient|selectedConvId|Выберите беседу/);
    assert.match(screen, /fetchSelfNotes\(userId\)/);
    assert.match(screen, /addSelfNote\(user\.id, draft, noteKind\)/);
    assert.match(app, /return user \? <ConversationNotesScreen \/> : <WelcomeScreen \/>;/);
  });

  it('are named that way on the screens and appear in no dynamics', () => {
    assert.doesNotMatch(read('src/lib/reflectionCopy.ts'), /только эта беседа|Только эта беседа/);
    assert.match(read('src/components/screens/ProfileScreen.tsx'), /title="Записки"/);
    assert.doesNotMatch(read('src/lib/conversationDynamicsView.ts'), /tension/i);
    assert.doesNotMatch(read('src/components/screens/ConversationDynamicsScreen.tsx'), /fetchTensionsForConversation|fromNote/);
  });
});
