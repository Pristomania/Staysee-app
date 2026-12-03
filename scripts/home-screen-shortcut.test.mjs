// «Добавить на главный экран» makes a shortcut of the page, never an app (owner's correction of 04.12.2026).
// What made her phone install an app was a manifest (Chrome then makes a WebAPK) and the page's own call of the install window.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

describe('the home screen shortcut', () => {
  it('has no manifest: the phone makes a shortcut, not an app', () => {
    assert.ok(!/rel="manifest"/.test(readFileSync('index.html', 'utf8')));
    assert.equal(existsSync('public/manifest.webmanifest'), false);
  });

  it('never calls the install window of the browser', () => {
    for (const file of ['src/lib/homeScreenInstall.ts', 'src/components/HomeScreenInstall.tsx', 'src/main.tsx']) {
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      assert.ok(!/beforeinstallprompt|\.prompt\(\)|captureInstallPrompt/.test(code), file);
    }
  });
});

describe('the mailings in the cabinet', () => {
  const profile = readFileSync('src/components/screens/ProfileScreen.tsx', 'utf8');

  it('stand right under the documents, before the code on the entrance', () => {
    const documents = profile.indexOf('title="Документы"');
    const mailings = profile.indexOf('<EmailMarketingPreferences');
    const lock = profile.indexOf('<AppLockSection');
    assert.ok(documents > 0 && mailings > documents && lock > mailings, 'documents, then mailings, then the code');
  });

  it('are in the cabinet once', () => {
    assert.equal(profile.split('<EmailMarketingPreferences').length - 1, 1);
  });
});
