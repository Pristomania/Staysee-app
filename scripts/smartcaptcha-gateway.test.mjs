import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createGateway } from '../deploy/smartcaptcha/gateway.mjs';
import {signupConsentData} from './lib/signup-consent-fixture.mjs';

test('Auth gateway fails closed and preserves ordinary authentication', async (t) => {
  const received = [];
  const upstream = http.createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    received.push({ url: req.url, body, auth: req.headers.authorization });
    res.setHeader('content-type', 'application/json'); res.end('{"ok":true}');
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const used = new Set();
  const gate = createGateway({ upstream: `http://127.0.0.1:${upstream.address().port}`, secret: 'test-secret', signupMode: 'open',
    validate: async ({ token }) => {
      if (token === 'outage') throw new Error('network');
      if (token === 'wrong-host') return { status: 'ok', host: 'attacker.example' };
      if (token !== 'valid' || used.has(token)) return { status: 'failed' };
      used.add(token); return { status: 'ok', host: 'staysee.ru' };
    } });
  await new Promise(r => gate.listen(0, '127.0.0.1', r));
  t.after(() => { gate.closeAllConnections(); gate.close(); upstream.closeAllConnections(); upstream.close(); });
  const base = `http://127.0.0.1:${gate.address().port}`;
  const post = (path, body = {}, headers = {}) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  for (const path of ['/signup', '/recover', '/resend', '/otp', '/magiclink', '/signup/', '/%73ignup', '//signup', '/signup%2f']) {
    assert.equal((await post(path)).status, 400, path);
  }
  for (const token of ['invalid', 'wrong-host']) assert.equal((await post('/signup', { data:signupConsentData(),gotrue_meta_security: { captcha_token: token } })).status, 400);
  assert.equal((await post('/signup', { data:signupConsentData(),gotrue_meta_security: { captcha_token: 'outage' } })).status, 503);
  assert.equal(received.length, 0, 'rejected requests never reach Auth');
  const body = { email: 'test@example.invalid', password: 'not-a-real-password', data:signupConsentData(),gotrue_meta_security: { captcha_token: 'valid' } };
  assert.equal((await post('/signup?redirect_to=https%3A%2F%2Fstaysee.ru', body)).status, 200);
  assert.equal(JSON.parse(received[0].body).email, body.email);
  assert.equal(JSON.parse(received[0].body).gotrue_meta_security, undefined, 'token not forwarded/logged by Auth');
  assert.equal((await post('/signup', body)).status, 400, 'replay rejected');
  assert.equal((await post('/token?grant_type=password', { email: 'x', password: 'y' }, { authorization: 'Bearer test' })).status, 200);
  assert.equal(received.at(-1).auth, 'Bearer test');
  assert.equal((await fetch(base + '/health')).status, 200);
  assert.equal((await fetch(base + '/verify?token=example')).status, 200);
  assert.equal((await fetch(base + '/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })).status, 400);
  assert.equal((await post('/signup', { text: 'x'.repeat(70000) })).status, 413);
});
