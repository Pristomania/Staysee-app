import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UsageQueue, usageControlEvent } from '../src/lib/productUsage/client';
const event = { screen: 'conversation-guide', action: 'guide.copy', outcome: 'click' } as const;
test('a bounded queue never delays the action and a failed send is not retried forever', async () => {
  const sent: unknown[] = [];
  const q = new UsageQueue({ send: async b => { sent.push(b); throw Error('offline'); }, identity: async () => ({ owner: null, token: null }), device: () => 'phone', uuid: () => crypto.randomUUID() });
  for (let i = 0; i < 1000; i++) q.track(event);
  await q.flush(); await q.flush(); await q.flush();
  assert.ok(sent.length <= 5);
  for (const b of sent as Array<{ events: unknown[] }>) assert.ok(b.events.length <= 20);
});
test('changing identity discards pending events and races cannot cross accounts', async () => {
  const sent: unknown[] = []; let resolve!: (value: { owner: string; token: string }) => void;
  const q = new UsageQueue({ send: async b => { sent.push(b); }, identity: () => new Promise(r => { resolve = r; }), device: () => 'computer', uuid: () => crypto.randomUUID() });
  q.bind('first'); q.track(event); const flush = q.flush();
  q.bind('second'); resolve({ owner: 'first', token: 'private' }); await flush;
  assert.equal(sent.length, 0); await q.flush(); assert.equal(sent.length, 0);
});
test('a late async completion cannot be attributed to the next signed-in account', async () => {
  const sent: unknown[] = [];
  const q = new UsageQueue({ send: async b => { sent.push(b); }, identity: async () => ({ owner: 'second', token: 'token' }), device: () => 'computer', uuid: () => crypto.randomUUID() });
  q.bind('first'); const finish = q.scope(); q.bind('second');
  finish({ ...event, outcome: 'success' }); await q.flush();
  assert.equal(sent.length, 0);
});
test('capture reads only a known annotation and never a label, text or value', () => {
  assert.deepEqual(usageControlEvent('main', 'MainScreen.button.7', 'click'), { screen: 'main', action: 'MainScreen.button.7', outcome: 'click' });
  assert.equal(usageControlEvent('chat', 'user supplied title', 'click'), null);
  assert.equal(usageControlEvent('profile', 'CodePad.button.1', 'click'), null);
  assert.equal(usageControlEvent('conversation-dynamics', 'ConversationHubNav.button.1', 'click', 'memory')?.action, 'ConversationHubNav.button.1.memory');
  assert.equal(usageControlEvent('conversation-dynamics', 'ConversationHubNav.button.1', 'click', 'private title'), null);
});
