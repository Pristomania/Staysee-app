// The file that lets a phone put the app on the home screen (03.12.2026): the page points to it, it names real icons of the right size.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
const page = readFileSync('index.html', 'utf8');

function pngSize(path) {
  const bytes = readFileSync(path);
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${path} is a PNG`);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

describe('the manifest of the app', () => {
  it('is linked from the page', () => {
    assert.ok(/<link rel="manifest" href="\/manifest\.webmanifest"\s*\/>/.test(page));
  });

  it('opens the app on its own, in the colours of the app', () => {
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.lang, 'ru');
    assert.equal(manifest.background_color, '#0a0e1a');
    assert.equal(manifest.theme_color, '#0a0e1a');
    assert.ok(manifest.name && manifest.short_name);
  });

  it('names icons that exist and are the size they say; a phone asks for 192 and 512, and for a maskable one', () => {
    const sizes = new Set();
    for (const icon of manifest.icons) {
      const path = `public${icon.src}`;
      assert.ok(existsSync(path), `${path} exists`);
      const [width, height] = pngSize(path);
      assert.equal(`${width}x${height}`, icon.sizes, `${icon.src} is ${icon.sizes}`);
      sizes.add(`${icon.sizes}:${icon.purpose}`);
    }
    assert.ok(sizes.has('192x192:any') && sizes.has('512x512:any') && sizes.has('512x512:maskable'));
  });
});
