/**
 * Every opening of the app loads these: nothing is fetched from another company (a font from Google is slow or blocked on
 * some Russian networks and tells it who opened the app), and the mark is a small picture.
 * Run: npx tsx scripts/page-weight.test.ts
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('what each opening of the app loads', () => {
  it('no style sheet or font from another site', () => {
    for (const path of ['src/index.css', 'index.html']) assert.doesNotMatch(read(path), /fonts\.(googleapis|gstatic)\.com/, path);
    assert.match(read('src/index.css'), /@import '@fontsource-variable\/inter';/);
    assert.match(read('tailwind.config.js'), /'"Inter Variable"'/);
  });

  it('the mark is a small file on every screen that shows it', () => {
    const assets = readdirSync(new URL('../src/assets', import.meta.url)).filter((name) => name.startsWith('staysee-mark'));
    assert.deepEqual(assets, ['staysee-mark-muted.webp']);
    assert.ok(statSync(new URL('../src/assets/staysee-mark-muted.webp', import.meta.url)).size < 60_000);
    for (const screen of ['src/components/chat/TypingIndicator.tsx', 'src/components/screens/MainScreen.tsx', 'src/components/screens/WelcomeScreen.tsx']) {
      assert.match(read(screen), /staysee-mark-muted\.webp'/, screen);
      assert.match(read(screen), /width=\{461\} height=\{640\}/, screen);
    }
  });
});
