/**
 * A message may wait in the queue for up to three minutes (owner's decision of 01.12.2026): the app says so, and when the
 * connection drops or the screen is opened again it waits for the reply the server saves.
 * Run: npx tsx scripts/chat-queue.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { QUEUE_NOTICE, standingOfTurn, waitForSavedTurn, WAITING, watchQueue, type TurnStanding } from '../src/lib/chatTurn';

const clock = () => {
  let at = 0;
  return { now: () => at, sleep: async (ms: number) => { at += ms; } };
};
const reply = { user: { content: 'я' }, ai: { content: 'ответ' } };
const nothing = { user: null, ai: null };
/** The server's answers in turn, the last one repeating; the reply is there from the given look on. */
function server(standings: Array<TurnStanding>, savedAtLook = Number.POSITIVE_INFINITY) {
  let looks = 0;
  const queued: boolean[] = [];
  return {
    queued,
    looks: () => looks,
    load: async () => { looks += 1; return looks >= savedAtLook ? reply : nothing; },
    pending: async () => (standings.length > 1 ? standings.shift()! : standings[0]),
    onQueued: (value: boolean) => { queued.push(value); },
  };
}

describe('waiting for a message the server still works on', () => {
  it('waits far longer than the usual looks, says that it is queued, and takes the reply when it comes', async () => {
    const s = server([{ queued: true }, { queued: true }, { queued: true }, { queued: true }, { queued: true }, { queued: false }], 30);
    const time = clock();
    const found = await waitForSavedTurn(s.load, { attempts: 1, pending: s.pending, onQueued: s.onQueued, ...time });
    assert.equal(found?.ai.content, 'ответ');
    assert.deepEqual(s.queued.slice(0, 6), [true, true, true, true, true, false]);
    assert.equal(time.now(), 29 * WAITING.lookEveryMs);
  });

  it('takes the reply saved just as the server stopped naming the message', async () => {
    let saved = false;
    const found = await waitForSavedTurn(async () => (saved ? reply : nothing), {
      attempts: 1, pending: async () => { saved = true; return null; }, ...clock(),
    });
    assert.equal(found?.ai.content, 'ответ');
  });

  it('a message the server does not know is looked for the usual few times', async () => {
    const s = server([null]);
    assert.equal(await waitForSavedTurn(s.load, { attempts: 5, pending: s.pending, ...clock() }), null);
    assert.equal(s.looks(), 5);
  });

  it('keeps waiting through a lost connection once the server has named the message', async () => {
    const s = server([{ queued: true }, undefined, undefined, undefined, undefined, undefined, undefined, { queued: false }], 10);
    assert.equal((await waitForSavedTurn(s.load, { attempts: 2, pending: s.pending, ...clock() }))?.ai.content, 'ответ');
  });

  it('gives up when there is no connection from the start, and after the longest wait', async () => {
    const offline = server([undefined]);
    assert.equal(await waitForSavedTurn(offline.load, { attempts: 5, pending: offline.pending, ...clock() }), null);
    assert.equal(offline.looks(), 5);
    const endless = server([{ queued: true }]);
    const time = clock();
    assert.equal(await waitForSavedTurn(endless.load, { attempts: 5, pending: endless.pending, onQueued: endless.onQueued, ...time }), null);
    assert.ok(time.now() >= WAITING.longestMs && time.now() < WAITING.longestMs + 2 * WAITING.lookEveryMs);
    assert.equal(endless.queued.at(-1), false, 'the notice is taken down');
    assert.ok(WAITING.longestMs > 4 * 60_000, 'longer than three minutes of queue and the reply');
  });

  it('only the message asked about counts', async () => {
    const ask = async () => ({ requestId: 'other', queued: true });
    assert.equal(await standingOfTurn(ask, 'mine')(), null);
    assert.deepEqual(await standingOfTurn(ask, 'other')(), { requestId: 'other', queued: true });
    assert.equal(await standingOfTurn(async () => undefined, 'mine')(), undefined);
  });
});

describe('while the sent message has no answer yet', () => {
  it('looks at the queue after a while, then every few seconds, and stops when told', async () => {
    const waits: number[] = [];
    const queued: boolean[] = [];
    const answers: TurnStanding[] = [{ queued: true }, undefined, null];
    let stop = () => {};
    await new Promise<void>((done) => {
      stop = watchQueue({
        pending: async () => answers.shift(),
        onQueued: (value) => { queued.push(value); },
        sleep: async (ms) => { waits.push(ms); if (waits.length === 4) { stop(); done(); } },
      });
    });
    assert.deepEqual(waits, [WAITING.firstLookMs, WAITING.lookEveryMs, WAITING.lookEveryMs, WAITING.lookEveryMs]);
    assert.deepEqual(queued, [true, false], 'a question that could not be asked changes nothing');
  });
});

describe('the chat screen', () => {
  const screen = readFileSync(new URL('../src/components/screens/ChatScreen.tsx', import.meta.url), 'utf8');

  it('shows the approved words while the message is queued', () => {
    assert.equal(QUEUE_NOTICE, 'Сейчас много людей. Твоё сообщение в очереди.');
    assert.match(screen, /isWaiting && queued[\s\S]{0,300}?\{QUEUE_NOTICE\}/);
  });

  it('watches the queue while sending and waits for the saved reply when nothing came', () => {
    assert.match(screen, /watchQueue\(\{[\s\S]{0,400}?await sendAiMessage\(/);
    assert.match(screen, /waitForSavedTurn\([\s\S]{0,300}?pending: standingOfTurn\(\(\) => fetchWaitingTurn\(convId\), turnId\)/);
  });

  it('goes on waiting when the conversation is opened again', () => {
    assert.match(screen, /const waiting = await fetchWaitingTurn\(convId\);/);
    assert.match(screen, /pendingTurnRef\.current = \{ turnId: waiting\.requestId, content: '' \};/);
  });
});
