import http from 'node:http';
import { pathToFileURL } from 'node:url';

const HOSTS = new Set(['staysee.ru', 'www.staysee.ru', 'app.stayseeai.online']);
const GUARDED = new Set(['/signup', '/recover', '/resend', '/otp', '/magiclink']);
const MAX_BODY = 64 * 1024;

async function validateWithYandex({ secret, token, ip }) {
  const response = await fetch('https://smartcaptcha.cloud.yandex.ru/validate', {
    method: 'POST', body: new URLSearchParams({ secret, token, ...(ip ? { ip } : {}) }),
    signal: AbortSignal.timeout(6000), redirect: 'error',
  });
  if (!response.ok) throw new Error('captcha_unavailable');
  return response.json();
}

export function createGateway({ upstream = 'http://auth:9999', secret, validate = validateWithYandex } = {}) {
  const target = new URL(upstream);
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
    if (req.method === 'POST' && GUARDED.has(path)) {
      if (!secret) { reject(503, 'captcha_unavailable'); return; }
      try {
        const chunks = []; let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > MAX_BODY) { reject(413, 'request_too_large'); return; }
          chunks.push(chunk);
        }
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
      } catch { reject(400, 'invalid_json'); return; }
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
      delete body.gotrue_meta_security;
      body = Buffer.from(JSON.stringify(body));
    }
    const headers = { ...req.headers, host: target.host };
    delete headers.connection;
    if (body) {
      delete headers['transfer-encoding'];
      headers['content-length'] = String(body.length);
    }
    const proxy = http.request({ hostname: target.hostname, port: target.port, method: req.method,
      path: req.url, headers, agent }, upstreamResponse => {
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
  createGateway({ secret: process.env.SMARTCAPTCHA_SERVER_KEY }).listen(9998, '0.0.0.0');
}
