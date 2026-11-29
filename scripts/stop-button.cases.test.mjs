// «Стоп» (owner's decision of 29.11.2026): not on the free and basic plans; on premium it takes the message back. A
// reply that did not reach the app is looked for before anything is said to have failed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const chat = readFileSync(new URL('../src/components/screens/ChatScreen.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('the stop button', () => {
  it('is the premium plan\'s and that of an account without limits', () => {
    assert.match(chat, /const canStop = tier === 'premium' \|\| !!counter\?\.unlimited;/);
    assert.match(chat, /\) : sending && canStop \? \(\s*<button\s+type="button"\s+onClick=\{handleStop\}/);
  });

  it('is replaced by a quiet waiting sign for everybody else', () => {
    assert.match(chat, /\) : sending \? \(\s*<button\s+type="button"\s+disabled\s+aria-label="Стейси отвечает"\s+data-waiting/);
  });

  it('takes the turn back on the server, and shows the reply when the press came too late', () => {
    assert.match(chat, /if \(turn && stoppedIn\) void takeBack\(turn\.turnId, stoppedIn, draft\);/);
    assert.match(chat, /const state = await cancelAiTurn\(turnId, user\.id, conversationId\);/);
    assert.match(chat, /if \(state === 'too_late'\)/);
  });

  it('looks for a saved reply before saying that the message did not go', () => {
    assert.match(chat, /await waitForSavedTurn\(\(\) => fetchTurnMessages\(convId, turnId\)/);
  });
});
