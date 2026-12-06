import http from 'node:http';
import { pathToFileURL } from 'node:url';
import {loadSignupPolicy,validSignupPolicy} from './signupPolicy.mjs';

const HOSTS = new Set(['staysee.ru', 'www.staysee.ru', 'app.stayseeai.online']);
const GUARDED = new Set(['/signup', '/recover', '/resend', '/otp', '/magiclink']);
const CREATES_ACCOUNT = new Set(['/signup', '/otp', '/magiclink']);
const MAX_BODY = 64 * 1024;
const REQUIRED_CONSENTS = ['terms','pd_processing','age_18'];
function validSignupConsents(data, policy) {
  const proofs = data && typeof data === 'object' && !Array.isArray(data) ? data.consents : null;
  if (!proofs || typeof proofs !== 'object' || Array.isArray(proofs)) return false;
  return REQUIRED_CONSENTS.every(kind => {
    const proof = proofs[kind], expected = policy[kind];
    return expected && typeof expected.version === 'string' && /^[a-f0-9]{64}$/.test(expected.sha256)
      && proof && typeof proof === 'object' && !Array.isArray(proof)
      && Object.keys(proof).sort().join(',') === 'sha256,version'
      && proof.version === expected.version && proof.sha256 === expected.sha256;
  });
}

// Guessing passwords (02.12.2026, the owner's rule): after 3 wrong passwords for one e-mail the next try needs the check
// "I am not a robot"; after 5 the e-mail is closed for 15 minutes; a right password forgets the count. Kept in memory: a restart of the
// gateway forgets it, which is fine for a rule of fifteen minutes. nginx adds its own brake per address (ten tries a minute).
const CHECK_AFTER = 3;
const CLOSE_AFTER = 5;
const FORGET_AFTER_MS = 15 * 60_000;

export function createAttemptGuard({ now = () => Date.now(), max = 20000 } = {}) {
  const people = new Map();
  const keyOf = email => String(email).trim().toLowerCase();
  const fresh = (entry, at) => entry && at - entry.lastAt < FORGET_AFTER_MS;
  return {
    check(email) {
      const key = keyOf(email); const at = now(); const entry = people.get(key);
      if (!fresh(entry, at)) { people.delete(key); return { state: 'open' }; }
      if (entry.fails >= CLOSE_AFTER) return { state: 'blocked', retryAfterSec: Math.max(1, Math.ceil((entry.lastAt + FORGET_AFTER_MS - at) / 1000)) };
      if (entry.fails >= CHECK_AFTER) return { state: 'captcha' };
      return { state: 'open' };
    },
    failure(email) {
      const key = keyOf(email); const at = now(); const entry = people.get(key);
      const fails = (fresh(entry, at) ? entry.fails : 0) + 1;
      people.delete(key); // re-inserted last, so the oldest are the first to go when the memory is full
      people.set(key, { fails, lastAt: at });
      while (people.size > max) people.delete(people.keys().next().value);
    },
    success(email) { people.delete(keyOf(email)); },
    size: () => people.size,
  };
}

async function validateWithYandex({ secret, token, ip }) {
  const response = await fetch('https://smartcaptcha.cloud.yandex.ru/validate', {
    method: 'POST', body: new URLSearchParams({ secret, token, ...(ip ? { ip } : {}) }),
    signal: AbortSignal.timeout(6000), redirect: 'error',
  });
  if (!response.ok) throw new Error('captcha_unavailable');
  return response.json();
}

export function createGateway({ upstream = 'http://auth:9999', secret, validate = validateWithYandex, now = () => Date.now(), signupMode = 'closed', signupEmail = '', consentPolicy = loadSignupPolicy() } = {}) {
  const target = new URL(upstream);
  const attempts = createAttemptGuard({ now });
  const allowedEmail = typeof signupEmail === 'string' && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[A-Za-z]{2,24}$/.test(signupEmail.trim()) ? signupEmail.trim().toLowerCase() : '';
  if (target.protocol !== 'http:') throw new Error('Private HTTP upstream required');
  const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });
  const server = http.createServer(async (req, res) => {
    const reject = (status, message) => {
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ code: status, error_code: message, msg: message }));
    };
    const rawPath = (req.url || '/').split('?')[0];
    // Reject ambiguous paths before either proxy or Go's router can normalize them differently.
    if (!rawPath.startsWith('/') || /[%\\]/.test(rawPath) || rawPath.includes('//') || /\/(?:\.|\.\.)(?:\/|$)/.test(rawPath)) {
      reject(400, 'invalid_path'); return;
    }
    const path = rawPath.replace(/\/+$/, '') || '/';
    let body;
    // Signing in with a password: not every try, only the ones after wrong passwords (see createAttemptGuard).
    const passwordGrant = req.method === 'POST' && path === '/token' && new URL(req.url, 'http://gateway').searchParams.get('grant_type') === 'password';
    const guarded = req.method === 'POST' && GUARDED.has(path);
    let guessedEmail = null;
    let checkNeeded = guarded;
    if (guarded || passwordGrant) {
      if (guarded && !secret) { reject(503, 'captcha_unavailable'); return; }
      let json = true;
      try {
        const chunks = []; let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > MAX_BODY) { reject(413, 'request_too_large'); return; }
          chunks.push(chunk);
        }
        const raw = Buffer.concat(chunks);
        try {
          body = JSON.parse(raw.toString('utf8'));
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
        } catch {
          if (guarded) { reject(400, 'invalid_json'); return; }
          json = false; body = raw; // not a sign-in this gateway can read: the service answers it as before
        }
      } catch { reject(400, 'invalid_json'); return; }
      // Go's JSON struct binding also accepts case-insensitive field matches. Never forward aliases that could override the fields checked here.
      if (json && Object.keys(body).some(key => /[^\x20-\x7e]/.test(key) || (['email', 'phone', 'create_user'].includes(key.toLowerCase()) && key !== key.toLowerCase()))) {
        reject(400, 'invalid_json'); return;
      }
      // Only OTP's supported, explicit false is login-only. Do not trust legacy magiclink creation semantics.
      const loginOnly = path === '/otp' && Object.hasOwn(body, 'create_user') && body.create_user === false;
      const createsAccount = CREATES_ACCOUNT.has(path) && !loginOnly;
      if (createsAccount && Object.keys(body).some(key=>key.toLowerCase()==='data'&&key!=='data')) {
        reject(400, 'invalid_json'); return;
      }
      if (createsAccount && signupMode !== 'open' && !(signupMode === 'restricted' && allowedEmail && typeof body.email === 'string' && body.email.trim().toLowerCase() === allowedEmail)) {
        reject(403, 'signup_disabled'); return;
      }
      if (createsAccount && !validSignupPolicy(consentPolicy)) {
        reject(503, 'signup_consents_unavailable'); return;
      }
      if (createsAccount && !validSignupConsents(body.data, consentPolicy)) {
        reject(400, 'signup_consents_required'); return;
      }
      if (passwordGrant && json && typeof body.email === 'string' && body.email.trim()) {
        guessedEmail = body.email;
        const standing = attempts.check(guessedEmail);
        if (standing.state === 'blocked') {
          res.setHeader('retry-after', String(standing.retryAfterSec));
          reject(429, 'too_many_attempts'); return;
        }
        checkNeeded = standing.state === 'captcha';
        if (checkNeeded && !secret) { reject(503, 'captcha_unavailable'); return; }
      }
      if (checkNeeded) {
        const token = body.gotrue_meta_security?.captcha_token;
        if (typeof token !== 'string' || !token.trim() || token.length > 16000) {
          reject(400, 'captcha_required'); return;
        }
        try {
          // X-Real-IP is overwritten by nginx, not trusted from the public caller.
          const ip = typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'] : '';
          const result = await validate({ secret, token, ip });
          if (result?.status !== 'ok' || !HOSTS.has(result.host)) {
            reject(400, 'captcha_failed'); return;
          }
        } catch { reject(503, 'captcha_unavailable'); return; }
      }
      if (json) {
        delete body.gotrue_meta_security;
        body = Buffer.from(JSON.stringify(body));
      }
    }
    const headers = { ...req.headers, host: target.host };
    delete headers.connection;
    if (body) {
      delete headers['transfer-encoding'];
      headers['content-length'] = String(body.length);
    }
    const proxy = http.request({ hostname: target.hostname, port: target.port, method: req.method,
      path: req.url, headers, agent }, upstreamResponse => {
      // The answer of the service decides what counts: a wrong password (400) adds to the count, a right one (200) clears it.
      if (guessedEmail !== null) {
        if (upstreamResponse.statusCode === 400) attempts.failure(guessedEmail);
        else if (upstreamResponse.statusCode === 200) attempts.success(guessedEmail);
      }
      res.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
      upstreamResponse.pipe(res);
      upstreamResponse.on('error', () => res.destroy());
    });
    proxy.setTimeout(20000, () => proxy.destroy(new Error('upstream_timeout')));
    proxy.on('error', () => reject(502, 'auth_unavailable'));
    res.on('close', () => { if (!res.writableFinished) proxy.destroy(); });
    if (body) proxy.end(body); else req.pipe(proxy);
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.on('close', () => agent.destroy());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.SMARTCAPTCHA_SERVER_KEY) throw new Error('SMARTCAPTCHA_SERVER_KEY is required');
  createGateway({ secret: process.env.SMARTCAPTCHA_SERVER_KEY, signupMode: process.env.STAYSEE_SIGNUP_MODE, signupEmail: process.env.STAYSEE_SIGNUP_EMAIL }).listen(9998, '0.0.0.0');
}
