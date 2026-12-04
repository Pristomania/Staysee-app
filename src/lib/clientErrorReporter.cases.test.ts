/**
 * The app tells the server when it breaks on the person's phone or computer (02.12.2026).
 * Run: npx tsx src/lib/clientErrorReporter.cases.test.ts
 */
import {
  STARTUP_LATE_MS,
  STARTUP_SLOW_MS,
  createClientErrorReporter,
  describeResourceTarget,
  sanitizeText,
  wrapFetchForReports,
  type ReporterContext,
} from './clientErrorReporter';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const UUID = '3f2b8c1e-5a47-4e0a-9d11-7c6a0b9e2f41';

// ── What is cleaned out ──
{
  const clean = sanitizeText(
    `failed anna@example.com eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123 ${UUID} 0123456789abcdef0123456789abcdef 79991234567 ` +
      'https://app.stayseeai.online/supabase/rest/v1/messages?select=content&id=eq.5#x',
    400,
  );
  for (const secret of ['anna@example.com', 'eyJhbGci', UUID, '0123456789abcdef0123456789abcdef', '79991234567', 'select=content']) {
    assert(!clean.includes(secret), `${secret} must be gone: ${clean}`);
  }
  assert(sanitizeText('x'.repeat(500), 100).length === 100, 'cut to the length');
  assert(sanitizeText({ a: 1 }, 10) === '', 'an object is nothing');
  assert(describeResourceTarget('SCRIPT', 'https://app.stayseeai.online/assets/index-AbC123.js?v=2') === 'script /assets/index-AbC123.js', 'a file is told by its path only');
  assert(describeResourceTarget('IMG', 'not a url') === 'img', 'no address, no path');
}

// ── A reporter with fake time and a fake wire ──
function setup(overrides: Partial<ReporterContext> = {}) {
  const sent: Array<Record<string, unknown>> = [];
  const timers: Array<{ id: number; at: number; fn: () => void; live: boolean }> = [];
  let clock = 0;
  const context: ReporterContext = {
    route: 'chat', build: 'index-AbC123', signedIn: true, online: true, effectiveType: '4g', viewport: '412x915', installId: UUID, ...overrides,
  };
  const reporter = createClientErrorReporter({
    send: (body) => { sent.push(body); },
    now: () => clock,
    context: () => context,
    setTimer: (fn, ms) => { const timer = { id: timers.length + 1, at: clock + ms, fn, live: true }; timers.push(timer); return timer.id; },
    clearTimer: (id) => { const timer = timers.find((t) => t.id === id); if (timer) timer.live = false; },
  });
  const advance = (ms: number) => {
    clock += ms;
    for (const timer of timers) if (timer.live && timer.at <= clock) { timer.live = false; timer.fn(); }
  };
  return { reporter, sent, advance, setClock: (ms: number) => { clock = ms; } };
}

// ── A report is a cleaned technical picture ──
{
  const { reporter, sent } = setup();
  reporter.report('js_error', new Error('boom for anna@example.com'), { ms: 12, nested: { a: 1 } as unknown as number });
  assert(sent.length === 1, 'one report is sent');
  const body = sent[0];
  assert(body.kind === 'js_error' && body.message === 'boom for <email>', `cleaned message: ${String(body.message)}`);
  assert(body.route === 'chat' && body.build === 'index-AbC123' && body.signedIn === true && body.installId === UUID, 'the context is part of it');
  assert(body.viewport === '412x915' && body.effectiveType === '4g' && body.online === true, 'the connection and the screen are part of it');
  assert(typeof body.stack === 'string', 'a stack is sent (cleaned)');
  const details = body.details as Record<string, unknown>;
  assert(details.ms === 12 && !('nested' in details), 'details keep only numbers, flags and short text');
}

// ── The same error is not sent again and again; the session has a cap ──
{
  const { reporter, sent } = setup();
  for (let i = 0; i < 5; i += 1) reporter.report('js_error', new Error('same'));
  assert(sent.length === 1, 'the same error is sent once per page');
  const { reporter: busy, sent: busySent } = setup();
  for (let i = 0; i < 20; i += 1) busy.report('js_error', new Error(`different ${i}`));
  assert(busySent.length === 8, `a page sends at most 8 reports, sent ${busySent.length}`);
}

// ── The first screen: late, or not at all ──
{
  const { reporter, sent, advance } = setup();
  advance(STARTUP_SLOW_MS + 1);
  assert(sent.length === 1 && sent[0].kind === 'startup_slow', 'no first screen in time is reported');
  assert(String(sent[0].message).includes(String(STARTUP_SLOW_MS / 1000)), 'it says how long the person waited');
  reporter.markReady();
  advance(60_000);
  assert(sent.length === 1, 'one startup report per page, even if the screen comes later');
}
{
  const { reporter, sent, advance } = setup();
  advance(2_000);
  reporter.markReady();
  advance(60_000);
  assert(sent.length === 0, 'a quick first screen says nothing');
}
{
  const { reporter, sent, setClock } = setup();
  setClock(STARTUP_LATE_MS + 500);
  reporter.markReady();
  assert(sent.length === 1 && sent[0].kind === 'startup_slow', 'a late first screen is reported once it appears');
  assert((sent[0].details as Record<string, unknown>).readyMs === STARTUP_LATE_MS + 500, 'with the time it took');
}

// ── Requests to our server: only trouble is reported, and the answer is never changed ──
{
  const { reporter, sent } = setup();
  const calls: string[] = [];
  const responses: Record<string, () => Promise<Response>> = {
    '/supabase/rest/v1/ok': async () => new Response('{}', { status: 200 }),
    '/supabase/rest/v1/boom': async () => new Response('x', { status: 503 }),
    '/supabase/auth/v1/token': async () => new Response('x', { status: 401 }),
    '/supabase/functions/v1/limited': async () => new Response('x', { status: 429 }),
    '/supabase/functions/v1/gone': async () => { throw new TypeError('Failed to fetch'); },
    '/supabase/functions/v1/aborted': async () => { throw Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' }); },
    '/other/api': async () => new Response('x', { status: 500 }),
    '/supabase/functions/v1/client-error-report': async () => new Response('x', { status: 503 }),
  };
  const original = (async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'https://app.stayseeai.online').pathname;
    calls.push(path);
    return responses[path]();
  }) as typeof fetch;
  const wrapped = wrapFetchForReports(original, reporter, { isOnline: () => true, isLeaving: () => false, reportPath: '/supabase/functions/v1/client-error-report', ownPrefix: '/supabase/', now: () => 0 });
  const get = (path: string) => wrapped(`https://app.stayseeai.online${path}`, { method: 'POST' });

  assert((await get('/supabase/rest/v1/ok')).status === 200, 'a good answer passes unchanged');
  assert((await get('/supabase/rest/v1/boom')).status === 503, 'a server error is passed on unchanged');
  await get('/supabase/auth/v1/token');
  await get('/supabase/functions/v1/limited');
  let threw = false;
  try { await get('/supabase/functions/v1/gone'); } catch (error) { threw = (error as Error).message === 'Failed to fetch'; }
  assert(threw, 'a network failure is thrown again as it was');
  try { await get('/supabase/functions/v1/aborted'); } catch { /* expected */ }
  await get('/other/api');
  await get('/supabase/functions/v1/client-error-report');

  const kinds = sent.map((s) => `${s.kind}:${JSON.stringify((s.details as Record<string, unknown>).status ?? (s.details as Record<string, unknown>).outcome)}`);
  assert(sent.length === 2, `only the 503 and the lost connection are reported, got ${JSON.stringify(kinds)}`);
  assert(sent.every((s) => s.kind === 'request_failed'), 'as request_failed');
  assert(JSON.stringify(sent[0].details).includes('/supabase/rest/v1/boom') && !JSON.stringify(sent[0].details).includes('?'), 'with the path and no query');
  assert(calls.length === 8, 'every call reached the real fetch');
}
{
  const { reporter, sent } = setup();
  const wrapped = wrapFetchForReports((async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch, reporter, {
    isOnline: () => false, isLeaving: () => false, reportPath: '/r', ownPrefix: '/supabase/', now: () => 0,
  });
  try { await wrapped('https://app.stayseeai.online/supabase/rest/v1/x'); } catch { /* expected */ }
  assert(sent.length === 0, 'with no connection at all a failed request is not news');
}
{
  // 04.12.2026: after a new version of the site each phone reloads the page once; the requests in flight are cut off by the browser
  // ("Failed to fetch"), three phones in ten minutes sent the owner an alarm about a server that was fine.
  const { reporter, sent } = setup();
  let leaving = false;
  const wrapped = wrapFetchForReports((async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch, reporter, {
    isOnline: () => true, isLeaving: () => leaving, reportPath: '/r', ownPrefix: '/supabase/', now: () => 0,
  });
  leaving = true;
  try { await wrapped('https://app.stayseeai.online/supabase/rest/v1/x'); } catch { /* expected */ }
  assert(sent.length === 0, 'a request cut off because the page is being reloaded or closed is not a trouble of the server');
  leaving = false;
  try { await wrapped('https://app.stayseeai.online/supabase/rest/v1/x'); } catch { /* expected */ }
  assert(sent.length === 1, 'the same failure on a page that stays is still reported');
}

console.log('clientErrorReporter.cases.test.ts — all passed');
