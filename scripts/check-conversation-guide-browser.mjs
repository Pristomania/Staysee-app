import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';

// Uses the desktop's bundled browser tooling, never installs a new dependency.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.STAYSEE_PLAYWRIGHT_MODULE || 'playwright');
const server = await createServer({ server: { host: '127.0.0.1', port: 5199, strictPort: true } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, ...(process.env.STAYSEE_BROWSER_PATH ? { executablePath: process.env.STAYSEE_BROWSER_PATH } : {}) });
  await mkdir('output/conversation-guide', { recursive: true });
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:5199/tests/browser/conversation-guide.html');
    await page.getByRole('button', { name: 'Проверить раздел', exact: true }).click();
    await page.getByLabel('Результат проверки').filter({ hasText: /PASS|FAIL/ }).waitFor();
    const result = await page.getByLabel('Результат проверки').textContent();
    assert.ok(result.startsWith('PASS'), result);
    assert.deepEqual(errors, []);
    await page.reload();
    await page.getByRole('button', { name: 'light', exact: true }).click();
    await page.screenshot({ path: `output/conversation-guide/topics-${viewport.width}.png` });
    await page.locator('[data-guide-topic="everyday"] button').first().click();
    await page.getByRole('button', { name: 'Получилось то, что раньше было трудно', exact: true }).click();
    await page.screenshot({ path: `output/conversation-guide/example-${viewport.width}.png` });
    console.log(`${viewport.width}x${viewport.height}: ${result}`);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
