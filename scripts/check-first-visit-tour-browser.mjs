import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';

// Uses the browser tooling that is already on the machine (STAYSEE_PLAYWRIGHT_MODULE, STAYSEE_BROWSER_PATH), never installs one.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.STAYSEE_PLAYWRIGHT_MODULE || 'playwright');
const PORT = 5201;
const BASE = `http://127.0.0.1:${PORT}/tests/browser/first-visit-tour.html`;
const OUT = 'output/first-visit-tour';
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

// The page imports the shared database module, which wants an address and a key. The page never calls it: the list comes from a fake client.
process.env.VITE_SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.VITE_SUPABASE_ANON_KEY ||= 'fixture-key-not-used';

const server = await createServer({ server: { host: '127.0.0.1', port: PORT, strictPort: true } });
let browser;
const results = [];
const ok = (message) => { results.push(`PASS ${message}`); };

async function open(viewport, query, { storage = true } = {}) {
  const context = await browser.newContext({ viewport });
  if (!storage) await context.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('closed'); } }); });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${BASE}?${query}`);
  return { page, errors, context };
}

const tour = (page) => page.locator('[data-first-visit-tour]');
const waitTour = (page) => tour(page).waitFor({ state: 'visible', timeout: 6000 });
const counter = async (page) => (await tour(page).locator('p').first().textContent()).trim();
const caption = async (page) => (await tour(page).locator('[aria-live]').textContent()).trim();
const nextLabel = async (page) => (await tour(page).locator('button').last().textContent()).trim();
const box = (locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width, height: r.height }; });

/** The lit frame (the first child) sits around the real button, and the card is wholly on the screen. */
async function assertLit(page, target, label) {
  const lit = await box(tour(page).locator('div[aria-hidden]'));
  const real = await page.evaluate((name) => {
    const found = [...document.querySelectorAll(`[data-tour~="${name}"]`)].filter((el) => el.getBoundingClientRect().width > 0);
    const el = found[found.length - 1];
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  }, target);
  for (const key of ['top', 'left']) assert.ok(Math.abs(lit[key] - (real[key] - 6)) <= 2, `${label}: frame ${key} ${lit[key]} vs button ${real[key]}`);
  for (const key of ['width', 'height']) assert.ok(Math.abs(lit[key] - (real[key] + 12)) <= 2, `${label}: frame ${key}`);
  const card = await box(tour(page).locator('div.pointer-events-auto'));
  const view = page.viewportSize();
  assert.ok(card.left >= 0 && card.top >= 0 && card.left + card.width <= view.width && card.top + card.height <= view.height, `${label}: card leaves the screen ${JSON.stringify(card)}`);
}

async function walk(page, expected, label) {
  await waitTour(page);
  for (let i = 0; i < expected.length; i += 1) {
    assert.equal(await counter(page), `${i + 1} из ${expected.length}`, `${label}: counter at step ${i + 1}`);
    await assertLit(page, expected[i].target, `${label} step ${i + 1}`);
    if (expected[i].text) assert.match(await caption(page), expected[i].text, `${label}: caption at step ${i + 1}`);
    assert.equal(await nextLabel(page), i === expected.length - 1 ? 'Готово' : 'Далее');
    await page.screenshot({ path: `${OUT}/${label.replace(/\W+/g, '-')}-${i + 1}.png` });
    await tour(page).locator('button').last().click();
    await page.waitForTimeout(350);
  }
  await tour(page).waitFor({ state: 'detached', timeout: 3000 });
}

try {
  await server.listen();
  await mkdir(OUT, { recursive: true });
  browser = await chromium.launch({ headless: true, ...(process.env.STAYSEE_BROWSER_PATH ? { executablePath: process.env.STAYSEE_BROWSER_PATH } : {}) });

  // The list: four lit buttons on every plan; once; the other part is still waiting.
  {
    const { page, errors, context } = await open(DESKTOP, 'part=list&plan=premium');
    await walk(page, [{ target: 'theme' }, { target: 'size' }, { target: 'cabinet' }, { target: 'new-chat' }], 'list desktop');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('staysee-tour-v1:11111111-1111-4111-8111-111111111111'))), { list: true, chat: false });
    await page.reload();
    await page.waitForTimeout(2000);
    assert.equal(await tour(page).count(), 0, 'the list tour came back after a reload');
    assert.deepEqual(errors, []);
    await context.close();
    ok('list part: four lit buttons, the frame sits on the real button, the card is on the screen, shown once, the chat part still waits');
  }

  // The empty list on a phone: «Начать беседу» is lit.
  {
    const { page, errors, context } = await open(PHONE, 'part=list&plan=free&empty=1');
    await walk(page, [{ target: 'theme' }, { target: 'size' }, { target: 'cabinet' }, { target: 'new-chat' }], 'list phone empty');
    assert.deepEqual(errors, []);
    await context.close();
    ok('list part on a phone with an empty list');
  }

  // «Закрыть» ends both parts; Escape does the same; a press passes through the dim layer.
  {
    const { page, context } = await open(DESKTOP, 'part=list&plan=premium');
    await waitTour(page);
    const other = page.locator('[data-tour="theme"] button[aria-pressed="false"]').first();
    const name = await other.getAttribute('aria-label');
    await other.click({ timeout: 3000 });
    await page.locator(`[data-tour="theme"] button[aria-label="${name}"][aria-pressed="true"]`).waitFor({ timeout: 3000 });
    await tour(page).getByRole('button', { name: 'Закрыть' }).click();
    await tour(page).waitFor({ state: 'detached', timeout: 3000 });
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('staysee-tour-v1:11111111-1111-4111-8111-111111111111'))), { list: true, chat: true });
    await context.close();
    ok('«Закрыть» ends both parts; the real buttons keep working under the dim layer');
  }
  {
    const { page, context } = await open(DESKTOP, 'part=list&plan=basic');
    await waitTour(page);
    await page.keyboard.press('Escape');
    await tour(page).waitFor({ state: 'detached', timeout: 3000 });
    await context.close();
    ok('Escape closes the tour');
  }

  // A device that cannot remember: the tour stays quiet.
  {
    const { page, context } = await open(DESKTOP, 'part=list&plan=premium', { storage: false });
    await page.waitForTimeout(2500);
    assert.equal(await tour(page).count(), 0, 'the tour showed on a device with closed memory');
    await context.close();
    ok('closed device memory: no tour');
  }

  // The conversation: the steps follow the plan.
  const ENTRY = (target) => ({ target });
  for (const [plan, viewport, expected, name] of [
    ['premium', DESKTOP, [{ target: 'dynamics', text: /неделю и за месяц/ }, ENTRY('notes'), ENTRY('voice-choice'), ENTRY('listen'), ENTRY('dictation')], 'chat premium desktop'],
    ['basic', DESKTOP, [{ target: 'dynamics', text: /за неделю\./ }, ENTRY('notes'), ENTRY('dictation')], 'chat basic desktop'],
    ['free', DESKTOP, [ENTRY('notes')], 'chat free desktop'],
    ['premium', PHONE, [{ target: 'dynamics', text: /^В меню «⋯»: динамика, записки и выбор голоса\.$/ }, ENTRY('listen'), ENTRY('dictation')], 'chat premium phone'],
    ['basic', PHONE, [{ target: 'dynamics', text: /^В меню «⋯»: динамика и записки\.$/ }, ENTRY('dictation')], 'chat basic phone'],
    ['free', PHONE, [{ target: 'notes', text: /^В меню «⋯»: записки\.$/ }], 'chat free phone'],
  ]) {
    const { page, errors, context } = await open(viewport, `part=chat&plan=${plan}`);
    await walk(page, expected, name);
    assert.deepEqual(errors, [], name);
    await context.close();
    ok(`${name}: ${expected.length} step(s) follow the plan`);
  }

  // The send button is never lit.
  {
    const { page, context } = await open(DESKTOP, 'part=chat&plan=premium');
    await waitTour(page);
    for (let i = 0; i < 5; i += 1) {
      assert.doesNotMatch(await caption(page), /отправ/i);
      await tour(page).locator('button').last().click();
      await page.waitForTimeout(250);
    }
    await context.close();
    ok('«Отправить» is not explained');
  }
} finally {
  await browser?.close();
  await server.close();
  console.log(results.join('\n'));
}
