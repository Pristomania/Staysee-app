import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';

// Uses the browser tooling that is already on the machine (STAYSEE_PLAYWRIGHT_MODULE, STAYSEE_BROWSER_PATH), never installs one.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.STAYSEE_PLAYWRIGHT_MODULE || 'playwright');
// The page imports the shared database module, which wants an address and a key. The page never calls it: the list comes from a fake client.
process.env.VITE_SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.VITE_SUPABASE_ANON_KEY ||= 'fixture-key-not-used';

const PORT = 5201;
const BASE = `http://127.0.0.1:${PORT}/tests/browser/first-visit-tour.html`;
const OUT = 'output/first-visit-tour';
const KEY = 'staysee-tour-v1:11111111-1111-4111-8111-111111111111';
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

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
const frame = (page) => tour(page).locator('div[aria-hidden]');
const card = (page) => tour(page).locator('div.pointer-events-auto');
const counterText = (page) => page.evaluate(() => document.querySelector('[data-first-visit-tour] p')?.textContent?.trim() ?? '');
const captionText = (page) => page.evaluate(() => document.querySelector('[data-first-visit-tour] [aria-live]')?.textContent?.trim() ?? '');
const box = (locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width, height: r.height }; });
const waitStep = (page, counter) => page.waitForFunction((text) => document.querySelector('[data-first-visit-tour] p')?.textContent?.trim() === text, counter, { timeout: 8000 });
const next = (page) => card(page).locator('button').last().click();
const settle = (page) => page.waitForTimeout(120);

/** The real button for a target, as the walk picks it: a row of an open menu before the «⋯» button, the last one on the screen. */
const realRect = (page, target) => page.evaluate((name) => {
  const all = [...document.querySelectorAll(`[data-tour~="${name}"]`)].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  const own = all.filter((el) => !el.hasAttribute('data-tour-menu'));
  const el = (own.length ? own : all).at(-1);
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}, target);

/** The lit frame sits around the real button (a little wider), and the card is wholly on the screen. */
async function assertLit(page, target, label) {
  await settle(page);
  const lit = await box(frame(page));
  const real = await realRect(page, target);
  for (const key of ['top', 'left']) assert.ok(Math.abs(lit[key] - (real[key] - 6)) <= 2, `${label}: frame ${key} ${lit[key]} vs button ${real[key] - 6}`);
  for (const key of ['width', 'height']) assert.ok(Math.abs(lit[key] - (real[key] + 12)) <= 2, `${label}: frame ${key} ${lit[key]} vs ${real[key] + 12}`);
  const c = await box(card(page));
  const view = page.viewportSize();
  assert.ok(c.left >= 0 && c.top >= 0 && c.left + c.width <= view.width && c.top + c.height <= view.height, `${label}: card leaves the screen ${JSON.stringify(c)}`);
}

const state = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);
const snap = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });

try {
  await server.listen();
  await mkdir(OUT, { recursive: true });
  browser = await chromium.launch({ headless: true, ...(process.env.STAYSEE_BROWSER_PATH ? { executablePath: process.env.STAYSEE_BROWSER_PATH } : {}) });

  // ── The list on a computer: theme, size, «Начать беседу», «Личный кабинет»; it never takes the person anywhere. The cabinet has a part of its own.
  {
    const { page, errors, context } = await open(DESKTOP, 'plan=premium');
    await waitStep(page, '1 из 4');
    await assertLit(page, 'theme', 'theme');
    await snap(page, 'list-1-theme');
    await next(page);
    await waitStep(page, '2 из 4');
    await assertLit(page, 'size', 'size');
    // The size of the interface moves the whole page; the frame must stay on the button at every size, up and down.
    for (const press of ['Увеличить интерфейс', 'Увеличить интерфейс', 'Уменьшить интерфейс', 'Уменьшить интерфейс']) {
      await page.locator(`[data-tour="size"] button[aria-label="${press}"]`).click();
      await assertLit(page, 'size', `size after «${press}»`);
    }
    await next(page);
    await waitStep(page, '3 из 4');
    await assertLit(page, 'start', 'start');
    assert.match(await captionText(page), /Начать беседу/);
    await next(page);
    await waitStep(page, '4 из 4');
    await assertLit(page, 'cabinet', 'cabinet button');
    assert.match(await captionText(page), /Личный кабинет/);
    assert.equal(await card(page).locator('button').last().textContent(), 'Готово');
    await snap(page, 'list-4-cabinet');
    await next(page);
    await tour(page).waitFor({ state: 'detached', timeout: 3000 });
    assert.equal(await page.locator('[data-tour="cabinet-sections"]').count(), 0, 'the list part did not take the person into the cabinet');
    assert.deepEqual(await state(page), { list: true, chat: false, cabinet: false });
    // The person goes to the cabinet by themselves: only then the part of the cabinet begins.
    await page.locator('[data-tour="cabinet"]').click();
    await waitStep(page, '1 из 2');
    await assertLit(page, 'cabinet-sections', 'cabinet sections');
    assert.match(await captionText(page), /Здесь всё, что может понадобиться/);
    await snap(page, 'cabinet-1-sections');
    await next(page);
    await waitStep(page, '2 из 2');
    await assertLit(page, 'cabinet-back', 'cabinet back arrow');
    assert.match(await captionText(page), /вернуться к беседам/);
    assert.equal(await card(page).locator('button').last().textContent(), 'Готово');
    await next(page);
    await tour(page).waitFor({ state: 'detached', timeout: 3000 });
    assert.deepEqual(await state(page), { list: true, chat: false, cabinet: true });
    assert.deepEqual(errors, []);
    await context.close();
    ok('list: theme, size (the frame follows at every size), «Начать беседу», the cabinet button — and no walk into the cabinet until the person goes there');
  }

  // ── The same on a phone, free plan; the part is not shown a second time.
  {
    const { page, context } = await open(PHONE, 'plan=free&empty=1');
    await waitStep(page, '1 из 4');
    await next(page);
    await waitStep(page, '2 из 4');
    await next(page);
    await waitStep(page, '3 из 4');
    await assertLit(page, 'start', 'start on a phone');
    await next(page);
    await waitStep(page, '4 из 4');
    await assertLit(page, 'cabinet', 'cabinet button on a phone');
    await next(page);
    await tour(page).waitFor({ state: 'detached', timeout: 3000 });
    await page.reload();
    await page.waitForTimeout(2200);
    assert.equal(await tour(page).count(), 0, 'the list tour came back after a reload');
    await context.close();
    ok('list on a phone: four steps, once only');
  }

  // ── A page nobody looks at begins nothing (the tab that stays behind when the link of the e-mail opens in another tab).
  {
    const context = await browser.newContext({ viewport: PHONE });
    await context.addInitScript(() => {
      window.__hidden = true;
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (window.__hidden ? 'hidden' : 'visible') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden });
    });
    const page = await context.newPage();
    await page.goto(`${BASE}?plan=free&empty=1`);
    await page.waitForTimeout(6500);
    assert.equal(await tour(page).count(), 0, 'a hidden page began the walk');
    assert.equal(await state(page), null, 'a hidden page used the part up');
    await page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
    await waitStep(page, '1 из 4');
    assert.deepEqual(await state(page), { list: true, chat: false, cabinet: false });
    await context.close();
    ok('a hidden page does not use up the walk; it begins when the page is shown');
  }

  // ── The conversation on a computer, premium: every step, the walk goes into the notes and the dynamics and comes back.
  {
    const { page, errors, context } = await open(DESKTOP, 'start=chat&plan=premium');
    await waitStep(page, '1 из 7');
    await assertLit(page, 'dictation', 'dictation');
    await snap(page, 'chat-desktop-1-dictation');
    await next(page);
    await waitStep(page, '2 из 7');
    await assertLit(page, 'listen', 'listen');
    await next(page);
    await waitStep(page, '3 из 7');
    await assertLit(page, 'voice-choice', 'voice choice');
    await next(page);
    await waitStep(page, '4 из 7');
    await assertLit(page, 'notes', 'notes');
    // A press of the size button while another step is lit: the frame stays on its button (it once slid onto the neighbour).
    await page.locator('[data-tour="size"] button[aria-label="Увеличить интерфейс"]:visible').click();
    await assertLit(page, 'notes', 'notes after the size press');
    await page.locator('[data-tour="notes"]').click(); // the real button
    await waitStep(page, '5 из 7');
    await assertLit(page, 'notes-add', 'notes-add');
    await snap(page, 'chat-desktop-5-notes-add');
    await next(page); // «Далее» takes the person back to the conversation
    await waitStep(page, '6 из 7');
    await assertLit(page, 'dynamics', 'dynamics');
    assert.match(await captionText(page), /за неделю и за месяц/);
    await next(page); // «Далее» presses the real button
    await waitStep(page, '7 из 7');
    await assertLit(page, 'dynamics-create', 'dynamics-create');
    assert.equal(await card(page).locator('button').last().textContent(), 'Готово');
    await next(page);
    await tour(page).waitFor({ state: 'detached', timeout: 3000 });
    assert.deepEqual(errors, []);
    await context.close();
    ok('conversation on a computer, premium: seven steps, into the notes and the dynamics and home again, the frame stays on its button');
  }

  // ── The conversation on a phone, premium: the «⋯» button is lit first (the menu still closed), then the walk opens the menu itself and
  // lights the rows; the menu stays open and clear.
  {
    const { page, errors, context } = await open(PHONE, 'start=chat&plan=premium');
    await waitStep(page, '1 из 8');
    await assertLit(page, 'dictation', 'dictation on a phone');
    await next(page);
    await waitStep(page, '2 из 8');
    await next(page);
    await waitStep(page, '3 из 8');
    await assertLit(page, 'chat-menu', 'the «⋯» button on a phone');
    assert.match(await captionText(page), /в меню «⋯», нужные разделы беседы/, 'the step says that the sections are in the «⋯» menu');
    assert.equal(await page.locator('[data-tour-panel]').count(), 0, 'the menu is still closed while its button is lit');
    await snap(page, 'chat-phone-3-menu-button');
    await next(page);
    await waitStep(page, '4 из 8');
    await page.locator('[data-tour-panel]').waitFor({ state: 'visible', timeout: 4000 }); // opened by the walk
    await assertLit(page, 'voice-choice', 'voice choice row');
    assert.match(await captionText(page), /В меню «⋯»/, 'the step names the menu');
    const panel = await box(page.locator('[data-tour-panel]'));
    const c = await box(card(page));
    assert.ok(c.top >= panel.top + panel.height - 1 || c.top + c.height <= panel.top + 1, `the card covers the menu: card ${JSON.stringify(c)} menu ${JSON.stringify(panel)}`);
    await snap(page, 'chat-phone-4-voice-row');
    await next(page);
    await waitStep(page, '5 из 8');
    assert.equal(await page.locator('[data-tour-panel]').isVisible(), true, 'pressing «Далее» closed the menu');
    await assertLit(page, 'notes', 'notes row');
    assert.match(await captionText(page), /В меню «⋯»: записки/, 'the step says that the notes are in the menu');
    await page.locator('[data-tour-panel] [data-tour="notes"]').click(); // the real row
    await waitStep(page, '6 из 8');
    await assertLit(page, 'notes-add', 'notes-add on a phone');
    await next(page);
    await waitStep(page, '7 из 8');
    await page.locator('[data-tour-panel]').waitFor({ state: 'visible', timeout: 4000 });
    await assertLit(page, 'dynamics', 'dynamics row');
    assert.match(await captionText(page), /В меню «⋯»: динамика/, 'the step says that the dynamics are in the menu');
    await next(page);
    await waitStep(page, '8 из 8');
    await assertLit(page, 'dynamics-create', 'dynamics-create on a phone');
    await next(page);
    await tour(page).waitFor({ state: 'detached', timeout: 3000 });
    assert.deepEqual(errors, []);
    await context.close();
    ok('conversation on a phone, premium: the «⋯» button is lit first, then the walk opens the menu, lights the rows, keeps the menu open and uncovered');
  }

  // ── The conversation on a phone, free plan (no voice, no dynamics): the «⋯» button first, then the notes in the menu.
  {
    const { page, errors, context } = await open(PHONE, 'start=chat&plan=free');
    await waitStep(page, '1 из 3');
    await assertLit(page, 'chat-menu', 'the «⋯» button on a free phone');
    assert.equal(await page.locator('[data-tour-panel]').count(), 0, 'the menu is closed while its button is lit');
    await snap(page, 'chat-phone-free-1-menu-button');
    await next(page);
    await waitStep(page, '2 из 3');
    assert.match(await captionText(page), /В меню «⋯»: записки/);
    assert.equal(await page.locator('[data-tour-panel]').isVisible(), true, 'the menu is open under the words');
    await assertLit(page, 'notes', 'notes row on a free phone');
    await snap(page, 'chat-phone-free-2-notes');
    await next(page);
    await waitStep(page, '3 из 3');
    await assertLit(page, 'notes-add', 'notes-add on a free phone');
    assert.deepEqual(errors, []);
    await context.close();
    ok('conversation on a phone, free plan: the «⋯» button is lit first, then the notes in the menu');
  }

  // ── The steps follow the plan.
  for (const [plan, viewport, count, name] of [
    ['basic', DESKTOP, 5, 'basic on a computer'],
    ['free', DESKTOP, 2, 'free on a computer'],
    ['basic', PHONE, 6, 'basic on a phone'],
    ['free', PHONE, 3, 'free on a phone'],
  ]) {
    const { page, errors, context } = await open(viewport, `start=chat&plan=${plan}`);
    await waitStep(page, `1 из ${count}`);
    for (let i = 1; i <= count; i += 1) {
      await waitStep(page, `${i} из ${count}`);
      assert.doesNotMatch(await captionText(page), /отправ|слушать|выбер.*голос/i, `${name}: a step of a higher plan or the send button`);
      await settle(page);
      await next(page);
      if (i < count) await waitStep(page, `${i + 1} из ${count}`);
    }
    await tour(page).waitFor({ state: 'detached', timeout: 3000 });
    assert.deepEqual(errors, [], name);
    await context.close();
    ok(`${name}: ${count} steps follow the plan`);
  }

  // ── Closing, Escape, the real buttons under the dim layer, a device that cannot remember.
  {
    const { page, context } = await open(DESKTOP, 'plan=premium');
    await waitStep(page, '1 из 4');
    const other = page.locator('[data-tour="theme"] button[aria-pressed="false"]').first();
    const name = await other.getAttribute('aria-label');
    await other.click({ timeout: 3000 });
    await page.locator(`[data-tour="theme"] button[aria-label="${name}"][aria-pressed="true"]`).waitFor({ timeout: 3000 });
    await assertLit(page, 'theme', 'theme after changing the theme');
    await card(page).getByRole('button', { name: 'Закрыть' }).click();
    await tour(page).waitFor({ state: 'detached', timeout: 3000 });
    assert.deepEqual(await state(page), { list: true, chat: true, cabinet: true });
    await context.close();
    ok('«Закрыть» ends both parts; real buttons work under the dim layer and the frame stays put');
  }
  {
    const { page, context } = await open(DESKTOP, 'start=chat&plan=basic');
    await waitStep(page, '1 из 5');
    await page.keyboard.press('Escape');
    await tour(page).waitFor({ state: 'detached', timeout: 3000 });
    await context.close();
    ok('Escape closes the tour');
  }
  {
    const { page, context } = await open(DESKTOP, 'plan=premium', { storage: false });
    await page.waitForTimeout(3000);
    assert.equal(await tour(page).count(), 0, 'the tour showed on a device with closed memory');
    await context.close();
    ok('closed device memory: no tour');
  }
} finally {
  await browser?.close();
  await server.close();
  console.log(results.join('\n'));
}
