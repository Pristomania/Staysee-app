import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';

// Uses the browser tooling that is already on the machine (STAYSEE_PLAYWRIGHT_MODULE, STAYSEE_BROWSER_PATH), never installs one.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.STAYSEE_PLAYWRIGHT_MODULE || 'playwright');
process.env.VITE_SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.VITE_SUPABASE_ANON_KEY ||= 'fixture-key-not-used';
const PORT = 5203;
const OUT = 'output/referral-checkout';
const server = await createServer({ server: { host: '127.0.0.1', port: PORT, strictPort: true }, logLevel: 'error' });
await server.listen();
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.STAYSEE_BROWSER_PATH ? { executablePath: process.env.STAYSEE_BROWSER_PATH } : {}) });
const open = async (balance) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 700 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/referral-checkout.html?balance=${balance}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type="checkbox"]');
  await page.waitForFunction(() => !document.querySelector('[role="status"]'), null, { timeout: 8000 });
  return { page, errors };
};
try {
  {
    const { page, errors } = await open(0);
    const box = page.locator('input[type="checkbox"]');
    assert.equal(await box.isDisabled(), true, 'no points: the box is inactive');
    assert.equal(await box.isChecked(), false);
    assert.equal(await page.getByRole('button', { name: 'Обновить расчёт' }).isVisible(), true, 'the refresh says what it refreshes');
    assert.match(await page.locator('body').innerText(), /Обновить расчёт/);
    await page.screenshot({ path: `${OUT}/zero-balance.png` });
    assert.deepEqual(errors, []);
    console.log('PASS balance 0: the box «Применить баллы» is inactive, the refresh has words');
  }
  {
    const { page, errors } = await open(60000);
    const box = page.locator('input[type="checkbox"]');
    assert.equal(await box.isDisabled(), false, 'with points the box works');
    await box.check();
    await page.waitForFunction(() => !document.querySelector('[role="status"]'), null, { timeout: 8000 });
    assert.equal(await box.isChecked(), true);
    await page.screenshot({ path: `${OUT}/with-points.png` });
    assert.deepEqual(errors, []);
    console.log('PASS balance 600: the box works');
  }
} finally {
  await browser.close();
  await server.close();
}
