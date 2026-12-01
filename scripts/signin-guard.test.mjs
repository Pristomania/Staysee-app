// Run: node --test scripts/signin-guard.test.mjs
// The guard of password guessing (02.12.2026, the owner's rule): after 3 wrong passwords for one e-mail the next try needs the
// "I am not a robot" check; after 5 wrong passwords the e-mail is closed for 15 minutes. Signing in right opens it again.
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';

import { createAttemptGuard, createGateway } from '../deploy/smartcaptcha/gateway.mjs';

const MINUTE = 60_000;

test('the guard counts wrong passwords per e-mail: open, then the check, then closed, and forgets after 15 quiet minutes', () => {
  let now = 1_000_000;
  const guard = createAttemptGuard({ now: () => now });
  assert.equal(guard.check('a@x.test').state, 'open');
  guard.failure('a@x.test');
  guard.failure('a@x.test');
  assert.equal(guard.check('a@x.test').state, 'open', 'two wrong passwords: nothing asked yet');
  guard.failure('a@x.test');
  assert.equal(guard.check('a@x.test').state, 'captcha', 'after 3 wrong passwords the check is asked');
  guard.failure('a@x.test');
  assert.equal(guard.check('a@x.test').state, 'captcha', '4 wrong passwords: still the check');
  guard.failure('a@x.test');
  const closed = guard.check('a@x.test');
  assert.equal(closed.state, 'blocked', '5 wrong passwords: closed');
  assert.equal(closed.retryAfterSec, 900);
  assert.equal(guard.check('other@x.test').state, 'open', 'another e-mail is not affected');
  now += 14 * MINUTE;
  assert.equal(guard.check('a@x.test').state, 'blocked', 'still closed after 14 minutes');
  assert.ok(guard.check('a@x.test').retryAfterSec <= 60);
  now += 61_000;
  assert.equal(guard.check('a@x.test').state, 'open', 'forgotten after 15 quiet minutes');
});

test('signing in right forgets the wrong passwords; the e-mail is compared without case and spaces', () => {
  const guard = createAttemptGuard({ now: () => 5_000_000 });
  guard.failure('Anna@X.test'); guard.failure(' anna@x.test'); guard.failure('ANNA@x.test');
  assert.equal(guard.check('anna@x.test').state, 'captcha');
  guard.success('anna@x.TEST');
  assert.equal(guard.check('anna@x.test').state, 'open');
});

test('the memory of the guard is bounded', () => {
  const guard = createAttemptGuard({ now: () => 9_000_000, max: 50 });
  for (let i = 0; i < 500; i += 1) guard.failure(`person${i}@x.test`);
  assert.ok(guard.size() <= 50);
});

/** A gateway in front of a stand-in for the sign-in service: the password "right" opens, anything else is 400, as GoTrue answers. */
async function start(t, { now = () => Date.now(), acceptAnyProof = false } = {}) {
  const received = [];
  const upstream = http.createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    received.push({ url: req.url, body });
    res.setHeader('content-type', 'application/json');
    let parsed = {}; try { parsed = JSON.parse(body); } catch { /* not json */ }
    if (req.url.startsWith('/token') && req.url.includes('grant_type=password')) {
      if (parsed.password === 'right') { res.statusCode = 200; res.end('{"access_token":"t"}'); return; }
      res.statusCode = 400; res.end('{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}'); return;
    }
    res.end('{"ok":true}');
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const used = new Set();
  const gate = createGateway({
    upstream: `http://127.0.0.1:${upstream.address().port}`, secret: 'test-secret', now,
    validate: async ({ token }) => {
      if (token === 'outage') throw new Error('network');
      if (acceptAnyProof) return { status: 'ok', host: 'staysee.ru' };
      if (token !== 'valid' || used.has(token)) return { status: 'failed' };
      used.add(token); return { status: 'ok', host: 'staysee.ru' };
    },
  });
  await new Promise(r => gate.listen(0, '127.0.0.1', r));
  t.after(() => { gate.closeAllConnections(); gate.close(); upstream.closeAllConnections(); upstream.close(); });
  const base = `http://127.0.0.1:${gate.address().port}`;
  const signIn = (email, password, token) => fetch(`${base}/token?grant_type=password`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, ...(token ? { gotrue_meta_security: { captcha_token: token } } : {}) }),
  });
  return { received, signIn, base };
}

test('three wrong passwords pass through; the fourth try needs the check before it reaches the service', async (t) => {
  const { received, signIn } = await start(t);
  for (let i = 0; i < 3; i += 1) assert.equal((await signIn('a@x.test', 'wrong')).status, 400);
  assert.equal(received.length, 3);

  const asked = await signIn('a@x.test', 'wrong');
  assert.equal(asked.status, 400);
  assert.equal((await asked.json()).error_code, 'captcha_required');
  assert.equal(received.length, 3, 'a try without the check does not reach the service');

  const bad = await signIn('a@x.test', 'wrong', 'forged');
  assert.equal((await bad.json()).error_code, 'captcha_failed');
  assert.equal(received.length, 3, 'a check that does not pass does not reach the service and is not counted as a wrong password');

  const fourth = await signIn('a@x.test', 'wrong', 'valid');
  assert.equal(fourth.status, 400);
  assert.equal((await fourth.json()).error_code, 'invalid_credentials', 'with a good check the try goes to the service');
  assert.equal(received.length, 4);
  assert.equal(JSON.parse(received[3].body).gotrue_meta_security, undefined, 'the proof of the check is not passed on');

  const outage = await signIn('a@x.test', 'wrong', 'outage');
  assert.equal(outage.status, 503, 'when Yandex cannot be reached the person is told it is unavailable');
  assert.equal(received.length, 4);
});

test('the fifth wrong password closes the e-mail for 15 minutes, even for the right password; then it opens again', async (t) => {
  let now = 10_000_000;
  const { received, signIn } = await start(t, { now: () => now, acceptAnyProof: true });
  for (let i = 0; i < 3; i += 1) assert.equal((await signIn('c@x.test', 'wrong')).status, 400);
  assert.equal((await signIn('c@x.test', 'wrong', 'p')).status, 400, 'fourth wrong password');
  assert.equal((await signIn('c@x.test', 'wrong', 'p')).status, 400, 'fifth wrong password');
  assert.equal(received.length, 5);

  const closed = await signIn('c@x.test', 'right', 'p');
  assert.equal(closed.status, 429);
  assert.equal((await closed.json()).error_code, 'too_many_attempts');
  assert.equal(closed.headers.get('retry-after'), '900');
  assert.equal(received.length, 5, 'a closed e-mail does not reach the service');
  assert.equal((await signIn('other@x.test', 'right')).status, 200, 'another e-mail signs in as usual');

  now += 16 * MINUTE;
  assert.equal((await signIn('c@x.test', 'right')).status, 200, 'after 15 quiet minutes the right password opens it');
});

test('a right password forgets the wrong ones; refreshing a sign-in and every other path are not touched', async (t) => {
  const { received, signIn, base } = await start(t);
  await signIn('d@x.test', 'wrong'); await signIn('d@x.test', 'wrong');
  assert.equal((await signIn('d@x.test', 'right')).status, 200);
  for (let i = 0; i < 3; i += 1) assert.equal((await signIn('d@x.test', 'wrong')).status, 400, 'counting started again from zero');
  assert.equal((await (await signIn('d@x.test', 'wrong')).json()).error_code, 'captcha_required', 'the check after the third new wrong password');
  for (let i = 0; i < 8; i += 1) {
    const response = await fetch(`${base}/token?grant_type=refresh_token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: 'r', email: 'd@x.test' }) });
    assert.equal(response.status, 200, 'refreshing a sign-in is not a guess');
  }
  assert.equal((await fetch(`${base}/user`, { headers: { authorization: 'Bearer x' } })).status, 200);
  assert.ok(received.length > 8);
});

test('a request with no e-mail passes without being counted; the e-mail is not told apart by case', async (t) => {
  const { signIn, base } = await start(t);
  for (let i = 0; i < 10; i += 1) {
    const response = await fetch(`${base}/token?grant_type=password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"wrong"}' });
    assert.equal(response.status, 400, 'the service answers; the gateway does not ask the check for a request with no e-mail');
  }
  await signIn('Mix@x.test', 'wrong'); await signIn('mix@X.test', 'wrong'); await signIn(' MIX@x.test ', 'wrong');
  assert.equal((await (await signIn('mix@x.test', 'wrong')).json()).error_code, 'captcha_required');
});
