import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashUsagePerson, hllPosition, estimateUsers, mergeSketches, parseUsageBatch, handleUsage } from './productUsage.ts';
test('a valid mixed public batch keeps the screen view and current public controls, but never a private control',async()=>{
 const events=[{screen:'welcome',action:'screen.view',outcome:'view'},{screen:'welcome',action:'InterfaceSizePicker.button.1',outcome:'click'},{screen:'register',action:'MarketingConsentControl.input.1',outcome:'click'},{screen:'register',action:'SmartCaptcha.button.1',outcome:'click'},{screen:'login',action:'AndroidAppDownload.button.1',outcome:'click'}];
 let stored=0;const deps={enabled:true,secret:'x'.repeat(40),address:'192.0.2.1',authenticate:async()=>null,store:async()=>{stored++;return true;}};
 const req=(xs:unknown[])=>new Request('https://example.invalid',{method:'POST',body:JSON.stringify({batch_id:'11111111-1111-4111-8111-111111111111',device:'computer',events:xs})});
 assert.equal((await handleUsage(req(events),deps)).status,204);assert.equal(stored,1);
 assert.equal((await handleUsage(req([...events,{screen:'chat',action:'MobileChatActions.button.1',outcome:'click'}]),deps)).status,400);assert.equal(stored,1);
});

test('HLL registers use all leading bits, merge with max and correct small populations', () => {
  assert.deepEqual(hllPosition(new Uint8Array(32)), { index: 0, rank: 53 });
  const bytes = new Uint8Array(32); bytes[0] = 0xab; bytes[1] = 0xc8;
  assert.deepEqual(hllPosition(bytes), { index: 2748, rank: 1 });
  assert.equal(estimateUsers({}), 0);
  assert.equal(Math.round(estimateUsers({ 1: 5 })), 1);
  assert.deepEqual(mergeSketches([{ 1: 5, 2: 2 }, { 1: 3, 3: 7 }]), { 1: 5, 2: 2, 3: 7 });
});
test('keyed hashes are deterministic, domain separated and not stored identities', async () => {
  const key = 'x'.repeat(40);
  assert.deepEqual(await hashUsagePerson('person', key), await hashUsagePerson('person', key));
  assert.notDeepEqual(await hashUsagePerson('person', key), await hashUsagePerson('person', 'y'.repeat(40)));
  const positions = await Promise.all(Array.from({ length: 8000 }, (_, i) => hashUsagePerson(String(i), key)));
  const sketch = mergeSketches(positions.map(p => ({ [p.index]: p.rank })));
  assert.ok(Math.abs(estimateUsers(sketch) - 8000) < 500);
});
const batch = { batch_id: '11111111-1111-4111-8111-111111111111', device: 'phone', events: [{ screen: 'main', action: 'screen.view', outcome: 'view' }] };

test('compact theme controls are accepted publicly but cannot claim a private screen', async () => {
  const deps = { enabled: true, secret: 'x'.repeat(40), authenticate: async () => null, store: async () => true, address: '127.0.0.1' };
  for (const [screen, status] of [['welcome', 204], ['profile', 400]] as const) {
    const body = { ...batch, events: [{ screen, action: 'ThemePicker.button.1.light', outcome: 'click' }] };
    assert.equal((await handleUsage(new Request('https://local', { method: 'POST', body: JSON.stringify(body) }), deps)).status, status);
  }
});
test('batch whitelist rejects identities, unknown fields, unbounded arrays and client business successes', () => {
  assert.deepEqual(parseUsageBatch(batch), batch);
  for (const input of [{ ...batch, user_id: 'x' }, { ...batch, events: Array(21).fill(batch.events[0]) }, { ...batch, device: 'private phone model' },
    { ...batch, events: [{ screen: 'tariffs', action: 'server.payment', outcome: 'success' }] }]) assert.equal(parseUsageBatch(input), null);
});
test('collector refuses invalid auth instead of attributing it as a visitor; strips identity before storage', async () => {
  const rows: unknown[] = [];
  const deps = { enabled: true, secret: 'x'.repeat(40), authenticate: async (token: string) => token === 'valid' ? { id: 'person', tier: 'basic', technical: true } : null,
    store: async (value: unknown) => { rows.push(value); return true; }, address: '127.0.0.1' };
  const request = (token?: string) => new Request('https://local', { method: 'POST', body: JSON.stringify(batch), headers: token ? { Authorization: `Bearer ${token}` } : {} });
  assert.equal((await handleUsage(request('bad'), deps)).status, 401);
  assert.equal(rows.length, 0);
  assert.equal((await handleUsage(request('valid'), deps)).status, 204);
  const data = JSON.stringify(rows);
  assert.ok(!data.includes('person') && !data.includes('127.0.0.1') && !data.includes('valid'));
  assert.ok(data.includes('basic') && data.includes('technical'));
});
test('public events cannot claim authenticated screens; storage/network failures stay generic', async () => {
  const deps = { enabled: true, secret: 'x'.repeat(40), authenticate: async () => null,
    store: async () => { throw new Error('private database URL'); }, address: '127.0.0.1' };
  assert.equal((await handleUsage(new Request('https://local', { method: 'POST', body: JSON.stringify(batch) }), deps)).status, 400);
  const publicBatch = { ...batch, events: [{ screen: 'welcome', action: 'screen.view', outcome: 'view' }] };
  const r = await handleUsage(new Request('https://local', { method: 'POST', body: JSON.stringify(publicBatch) }), deps);
  assert.equal(r.status, 503); assert.ok(!(await r.text()).includes('private'));
});
