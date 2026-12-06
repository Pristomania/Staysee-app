import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

// The watch for a blank screen (src/lib/resumeGuard.ts) and the windows that a program drives (owner, 06.12.2026: three alerts «белый экран
// у людей» came from the test windows of the checks, which have content but never draw a frame). A window driven by a program says so
// (navigator.webdriver); a person's window does not, and keeps being watched. Uses the browser tooling already on the machine.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.STAYSEE_PLAYWRIGHT_MODULE || 'playwright');
process.env.VITE_SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.VITE_SUPABASE_ANON_KEY ||= 'fixture-key-not-used';
const PORT = 5213;
const server = await createServer({ server: { host: '127.0.0.1', port: PORT, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ headless: true, ...(process.env.STAYSEE_BROWSER_PATH ? { executablePath: process.env.STAYSEE_BROWSER_PATH } : {}) });

/** Opens the real app in a window that never draws a frame; returns what the page told the server about its health. */
async function watch({ driven }) {
  const context = await browser.newContext({ viewport: { width: 454, height: 603 } });
  const page = await context.newPage();
  const sent = [];
  await context.route('**/functions/v1/client-error-report', async (route) => {
    try { sent.push(JSON.parse(route.request().postData() ?? '{}')); } catch { sent.push({ unreadable: true }); }
    await route.fulfill({ status: 204, body: '' });
  });
  await context.route('**/functions/v1/product-usage', (route) => route.fulfill({ status: 204, body: '' }));
  await page.addInitScript((isDriven) => {
    // A window that is open but not shown: the page has content, the browser never asks it for a frame.
    window.requestAnimationFrame = () => 0;
    Object.defineProperty(navigator, 'webdriver', { get: () => isDriven });
  }, driven);
  let navigations = 0; // whole page loads; the app changing its own address inside the page is not one
  page.on('load', () => { navigations += 1; });
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(13000);
  const health = sent.flatMap((body) => (Array.isArray(body.reports) ? body.reports : [body])).filter((r) => /page (looked blank|still blank|recovered)/.test(JSON.stringify(r)));
  await context.close();
  return { health, navigations, all: sent.length };
}

try {
  const driven = await watch({ driven: true });
  assert.deepEqual(driven.health, [], 'a window driven by a program must not report a blank screen');
  assert.equal(driven.navigations, 1, 'and must not be reloaded by the guard');
  console.log('PASS a window driven by a program is not reported as a blank screen and is not reloaded');
  const person = await watch({ driven: false });
  assert.ok(person.health.length >= 1, `a person's window that never draws is still reported (got ${person.all} reports in all)`);
  console.log('PASS a person\'s window that never draws is still reported:', person.health.length, 'report(s)');
} finally {
  await browser.close();
  await server.close();
}
