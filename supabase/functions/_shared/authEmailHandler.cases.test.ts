import assert from 'node:assert/strict';
import { createAuthEmailHandler, type AuthEmailDependencies } from './authEmailHandler.ts';
const event = { user: { id: '2073ab60-2556-48f3-bfa2-830f2434f482', email: 'owner@example.invalid' }, email_data: { email_action_type: 'recovery', token_hash: 'SECRET_TOKEN' } };
let reads = 0;
let sent: string[] = [];
const dependencies: AuthEmailDependencies = {
  verify: () => event,
  lookupProfile: async (id) => {
    assert.equal(id, event.user.id);
    reads++;
    return { room_deletion_requested_at: '2026-11-03', room_purge_after: '2027-02-04' };
  },
  send: async mail => { sent.push(JSON.stringify(mail)); },
  authUrl: 'https://project.supabase.co', siteUrl: 'https://staysee.ru',
};
const request = () => new Request('https://hook.invalid', { method: 'POST', body: '{}' });
assert.equal((await createAuthEmailHandler(dependencies)(request())).status, 200);
assert.equal(reads, 1);
assert.equal(sent.length, 1);
assert.ok(!sent[0].includes('SECRET_TOKEN'));

reads = 0; sent = [];
const badSignature = createAuthEmailHandler({ ...dependencies, verify: () => { throw new Error('signature SECRET_TOKEN'); } });
const denied = await badSignature(request());
assert.equal(denied.status, 401);
assert.ok(!(await denied.text()).includes('SECRET_TOKEN'));
assert.equal(reads, 0); assert.equal(sent.length, 0);

const dbFailure = createAuthEmailHandler({ ...dependencies, lookupProfile: async () => { throw new Error('db owner@example.invalid'); } });
const failure = await dbFailure(request());
assert.equal(failure.status, 503);
assert.ok(!(await failure.text()).includes('owner@'));
assert.equal(sent.length, 0);
assert.equal((await createAuthEmailHandler({ ...dependencies, send: async () => { throw new Error('SMTP secret'); } })(request())).status, 503);
assert.equal((await createAuthEmailHandler({ ...dependencies, verify: () => ({ ...event, user: { id: '../../other' } }) })(request())).status, 400);
assert.equal((await createAuthEmailHandler(dependencies)(new Request('https://hook.invalid'))).status, 405);
assert.equal((await createAuthEmailHandler(dependencies)(new Request('https://hook.invalid', { method: 'POST', body: 'x'.repeat(65537) }))).status, 413);
let abortedLookup = false;
const slowLookup = createAuthEmailHandler({ ...dependencies, lookupProfile: async (_id, signal) => new Promise((_resolve, reject) => {
  signal.addEventListener('abort', () => { abortedLookup = true; reject(new Error('aborted')); }, { once: true });
}) }, 20);
assert.equal((await slowLookup(request())).status, 503);
assert.equal(abortedLookup, true);
let started = 0;
let releaseFirst: (() => void) | undefined;
const pair = createAuthEmailHandler({ ...dependencies,
  verify: () => ({ ...event, user: { ...event.user, new_email: 'new@example.invalid' }, email_data: { email_action_type: 'email_change', token_hash: 'new', token_hash_new: 'old' } }),
  lookupProfile: async () => null,
  send: async () => {
    started++;
    if (started === 1) await new Promise<void>(resolve => { releaseFirst = resolve; });
    else releaseFirst?.();
  },
}, 40);
assert.equal((await pair(request())).status, 200);
assert.equal(started, 2);
let siblingCancelled = false;
const partial = createAuthEmailHandler({ ...dependencies,
  verify: () => ({ ...event, user: { ...event.user, new_email: 'new@example.invalid' }, email_data: { email_action_type: 'email_change', token_hash: 'new', token_hash_new: 'old' } }),
  lookupProfile: async () => null,
  send: async (mail, signal) => {
    if (mail.to === event.user.email) throw new Error('SMTP refused');
    await new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => { siblingCancelled = true; reject(new Error('cancelled')); }, { once: true }));
  },
});
assert.equal((await partial(request())).status, 503);
assert.equal(siblingCancelled, true);
const slowSmtp = createAuthEmailHandler({ ...dependencies, send: async (_mail, signal) => new Promise((_resolve, reject) => {
  signal.addEventListener('abort', () => reject(new Error('aborted send')), { once: true });
}) }, 20);
assert.equal((await slowSmtp(request())).status, 503);

// ── Over the limit: the letter waits in the queue instead of failing (migration 175) ──
const pairEvent = { ...event, user: { ...event.user, new_email: 'new@example.invalid' }, email_data: { email_action_type: 'email_change', token_hash: 'new', token_hash_new: 'old' } };
{
  let direct = 0; const queued: string[] = []; let admitted = 0;
  const kinds: string[] = [];
  const base = { ...dependencies, send: async () => { direct++; }, enqueue: async (mail: { to: string }, kind: string) => { queued.push(mail.to); kinds.push(kind); } };
  // No slot: nothing is sent, the letter is queued, the answer is a success so the person is not shown an error.
  assert.equal((await createAuthEmailHandler({ ...base, admit: async (count) => { admitted = count; return false; } })(request())).status, 200);
  assert.equal(direct, 0); assert.deepEqual(queued, [event.user.email]); assert.equal(admitted, 1);
  assert.deepEqual(kinds, ['room_deleted'], 'a letter for a room that is being deleted is not a sign-in letter: no notice is owed for it');
  // The kind of the request goes with the letter, because the notice must say which letter did not go.
  const kindOf = async (verifyEvent: unknown, profile: Parameters<typeof createAuthEmailHandler>[0]['lookupProfile'] = async () => null) => {
    kinds.length = 0; queued.length = 0;
    const result = await createAuthEmailHandler({ ...base, verify: () => verifyEvent, lookupProfile: profile, admit: async () => false })(request());
    assert.equal(result.status, 200);
    return kinds.slice();
  };
  assert.deepEqual(await kindOf(event), ['recovery']);
  assert.deepEqual(await kindOf({ ...event, email_data: { ...event.email_data, email_action_type: 'signup' } }), ['signup']);
  assert.deepEqual(await kindOf({ ...event, email_data: { ...event.email_data, email_action_type: 'magiclink' } }), ['magiclink']);
  assert.deepEqual(await kindOf({ ...event, email_data: { ...event.email_data, email_action_type: 'reauthentication', token: '123456' } }), ['reauthentication']);
  assert.deepEqual(await kindOf(pairEvent), ['email_change', 'email_change']);
  assert.deepEqual(await kindOf({ ...event, email_data: { ...event.email_data, email_action_type: 'password_changed_notification' } }), ['security']);
  assert.deepEqual(await kindOf({ ...event, email_data: { ...event.email_data, email_action_type: 'password_changed_notification' } }, async () => ({ room_deletion_requested_at: '2026-11-03', room_purge_after: '2027-02-04' })), ['security'], 'a security notice is a security notice even for a room that is being deleted');
  assert.deepEqual(await kindOf(event, async () => ({ room_deletion_requested_at: '2026-11-03', room_purge_after: '2027-02-04' })), ['room_deleted']);
  kinds.length = 0; queued.length = 0;
  // A slot: sent at once, nothing queued.
  direct = 0; queued.length = 0;
  assert.equal((await createAuthEmailHandler({ ...base, admit: async () => true })(request())).status, 200);
  assert.equal(direct, 1); assert.equal(queued.length, 0);
  // A pair of letters asks for two slots and waits as a whole.
  admitted = 0; direct = 0; queued.length = 0;
  const pairQueued = createAuthEmailHandler({ ...base, verify: () => pairEvent, lookupProfile: async () => null, admit: async (count) => { admitted = count; return false; } });
  assert.equal((await pairQueued(request())).status, 200);
  assert.equal(admitted, 2); assert.equal(queued.length, 2); assert.equal(direct, 0);
  // A broken counter must not stop sign-in letters: they go out directly, as before the queue existed.
  direct = 0; queued.length = 0;
  assert.equal((await createAuthEmailHandler({ ...base, admit: async () => { throw new Error('rpc down'); } })(request())).status, 200);
  assert.equal(direct, 1); assert.equal(queued.length, 0);
  // The provider refuses a letter that had a slot (daily limit): it is queued, the person still gets a success answer.
  direct = 0; queued.length = 0;
  assert.equal((await createAuthEmailHandler({ ...base, admit: async () => true, send: async () => { throw new Error('554 limit'); } })(request())).status, 200);
  assert.deepEqual(queued, [event.user.email]);
  // Of a pair only the refused letter is queued; the one that went out is not sent twice.
  queued.length = 0; const sentPair: string[] = [];
  const half = createAuthEmailHandler({ ...base, verify: () => pairEvent, lookupProfile: async () => null, admit: async () => true,
    send: async (mail) => { if (mail.to === event.user.email) throw new Error('refused'); sentPair.push(mail.to); } });
  assert.equal((await half(request())).status, 200);
  assert.deepEqual(queued, [event.user.email]); assert.deepEqual(sentPair, ['new@example.invalid']);
  // A full queue is a real failure (the old behaviour), and so is a limit with no queue at all.
  assert.equal((await createAuthEmailHandler({ ...base, admit: async () => false, enqueue: async () => { throw new Error('auth_email_queue_full'); } })(request())).status, 503);
  assert.equal((await createAuthEmailHandler({ ...dependencies, admit: async () => false })(request())).status, 503);
  // A timeout is still a failure and is not queued: the letter may already be on its way.
  queued.length = 0;
  const hung = createAuthEmailHandler({ ...base, admit: async () => true, send: async (_mail, signal) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted send')), { once: true });
  }) }, 20);
  assert.equal((await hung(request())).status, 503);
  assert.equal(queued.length, 0);
  // Letters never carry secrets into the answer.
  const answer = await createAuthEmailHandler({ ...base, admit: async () => false })(request());
  assert.ok(!(await answer.text()).includes('SECRET_TOKEN'));
}
console.log('authEmailHandler cases passed');
