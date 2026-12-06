import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';

// The four ticks of the registration form on a phone-size screen (owner, 06.12.2026: «галочку политики несколько раз не нажать,
// поля для галочек побольше»). A finger lands about a thumb-width off: the tick has to answer there too, and each tick answers only
// for its own row. Uses the browser tooling already on the machine (STAYSEE_PLAYWRIGHT_MODULE, STAYSEE_BROWSER_PATH).
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.STAYSEE_PLAYWRIGHT_MODULE || 'playwright');
process.env.VITE_SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.VITE_SUPABASE_ANON_KEY ||= 'fixture-key-not-used';
const PORT = 5212;
const OUT = 'output/register-ticks';
const server = await createServer({ server: { host: '127.0.0.1', port: PORT, strictPort: true }, logLevel: 'error' });
await server.listen();
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.STAYSEE_BROWSER_PATH ? { executablePath: process.env.STAYSEE_BROWSER_PATH } : {}) });
// How far from the middle of the tick a finger may land and still set it (pixels): sideways the touch area is 40 wide; up and down
// it is shared with the row above and below, which are 34 pixels apart on one-line rows.
const REACH = 14;
const REACH_Y = 12;
try {
  const context = await browser.newContext({ viewport: { width: 360, height: 1000 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  // The captcha refuses any address that is not ours (a test server is one); that is not what is checked here.
  page.on('pageerror', (e) => { if (!/SmartCaptcha\] Widget with this key cannot be used in the host/.test(e.message)) errors.push(e.message); });
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/register-ticks.html`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-usage-id="WelcomeScreen.button.2"]').waitFor({ timeout: 20000 });
  await page.getByText('Создать комнату', { exact: true }).first().click();
  await page.waitForSelector('[data-usage-id="RegisterScreen.input.5"]');
  await page.waitForTimeout(800);
  const ids = ['RegisterScreen.input.5', 'RegisterScreen.input.6', 'RegisterScreen.input.7', 'MarketingConsentControl.input.1'];
  const centre = (id) => page.evaluate((usage) => {
    const input = document.querySelector(`[data-usage-id="${usage}"]`);
    const b = input.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height };
  }, id);
  const owner = (id, dx, dy) => page.evaluate(([usage, ox, oy]) => {
    const input = document.querySelector(`[data-usage-id="${usage}"]`);
    const b = input.getBoundingClientRect();
    const e = document.elementFromPoint(b.x + b.width / 2 + ox, b.y + b.height / 2 + oy);
    return e === input || input.closest('label')?.contains(e) === true && e.closest('a, summary') === null;
  }, [id, dx, dy]);
  const states = () => page.evaluate((all) => all.map((id) => document.querySelector(`[data-usage-id="${id}"]`).checked), ids);

  // 1. The tick itself is big enough to see and aim at.
  for (const id of ids) {
    const c = await centre(id);
    assert.ok(c.w >= 20 && c.h >= 20, `${id}: the tick is ${c.w}x${c.h}, a finger needs at least 20x20`);
  }
  // 2. A finger a little off in any direction still belongs to this tick's own label.
  for (const id of ids) {
    for (const [dx, dy] of [[0, 0], [-REACH, 0], [REACH, 0], [0, -REACH_Y], [0, REACH_Y], [-REACH, -REACH_Y], [REACH, REACH_Y]]) {
      assert.equal(await owner(id, dx, dy), true, `${id}: a finger ${dx}px/${dy}px from the middle of the tick lands on nothing`);
    }
  }
  console.log('PASS ticks are at least 20px, and the touch area reaches', REACH, 'px sideways and', REACH_Y, 'up and down');
  // 3. Real taps off the middle set the right tick and only that one.
  for (let i = 0; i < ids.length; i += 1) {
    const c = await centre(ids[i]);
    const before = await states();
    await page.touchscreen.tap(c.x - REACH + 2, c.y + (i % 2 ? REACH_Y - 2 : -(REACH_Y - 2)));
    await page.waitForTimeout(250);
    const after = await states();
    const expected = before.map((v, j) => (j === i ? !v : v));
    assert.deepEqual(after, expected, `a tap beside tick ${ids[i]} must set that tick and no other`);
    // Reset, so the next one starts from the same place.
    if (after[i]) await page.touchscreen.tap(c.x, c.y);
    await page.waitForTimeout(150);
  }
  console.log('PASS taps beside each tick set that tick only');
  // 4. Nothing moved the neighbours: the rows are still in order, and no tick covers the next one.
  const boxes = await Promise.all(ids.map(async (id) => page.evaluate((usage) => { const r = document.querySelector(`[data-usage-id="${usage}"]`).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }, id)));
  for (let i = 1; i < boxes.length; i += 1) assert.ok(boxes[i].top > boxes[i - 1].bottom, `tick ${ids[i]} does not overlap the one above it`);
  await page.screenshot({ path: `${OUT}/register-form.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log('PASS the rows stay in order');

  // 5. The captcha is not on the page while the agreements are ticked (owner, 06.12.2026, twice: a tap on the second tick set the captcha, and
  // for a few seconds no tick answered). It is put there when the three required ticks are set, and stays.
  const captchaThere = () => page.evaluate(() => !!document.querySelector('iframe[src*="smartcaptcha"], .smart-captcha, .SmartCaptcha-Overlay') || /Загружаем проверку/.test(document.body.innerText));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-usage-id="WelcomeScreen.button.2"]').waitFor({ timeout: 20000 });
  await page.getByText('Создать комнату', { exact: true }).first().click();
  await page.waitForSelector('[data-usage-id="RegisterScreen.input.5"]');
  await page.waitForTimeout(6000);
  assert.equal(await captchaThere(), false, 'no captcha on the form while nothing is ticked');
  for (const id of ['RegisterScreen.input.5', 'RegisterScreen.input.6']) {
    const c = await centre(id);
    await page.touchscreen.tap(c.x, c.y);
    await page.waitForTimeout(400);
    assert.equal(await captchaThere(), false, `no captcha after ${id}: two of the three are not enough`);
  }
  assert.deepEqual((await states()).slice(0, 2), [true, true]);
  const third = await centre('RegisterScreen.input.7');
  await page.touchscreen.tap(third.x, third.y);
  await page.waitForFunction(() => !!document.querySelector('iframe[src*="smartcaptcha"], .smart-captcha, .SmartCaptcha-Overlay') || /Загружаем проверку/.test(document.body.innerText), null, { timeout: 15000 });
  const fourth = await centre('MarketingConsentControl.input.1');
  await page.touchscreen.tap(fourth.x, fourth.y);
  await page.waitForTimeout(500);
  assert.deepEqual(await states(), [true, true, true, true], 'all four ticks are set, the captcha did not take a tap');
  const first = await centre('RegisterScreen.input.5');
  await page.touchscreen.tap(first.x, first.y);
  await page.waitForTimeout(300);
  assert.equal(await captchaThere(), true, 'the captcha stays once it is there, even if a tick is taken back');
  console.log('PASS the captcha comes only after the three required ticks, and stays'); 
} finally {
  await browser.close();
  await server.close();
}
