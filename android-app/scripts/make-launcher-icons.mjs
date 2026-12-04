// Makes the launcher icons and the start picture of the Android app from the mark of the site (the same source as scripts/make-app-icons.mjs).
// Run from the repository root, once, when the mark changes:  node android-app/scripts/make-launcher-icons.mjs
// The results are committed: the build in GitHub does not need an image library.
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { biggestPngInIco } from '../../scripts/make-app-icons.mjs';

const require = createRequire(import.meta.url);
const { createCanvas, loadImage } = require('../../node_modules/@napi-rs/canvas');
const RES = 'android-app/android/app/src/main/res';

const source = existsSync('public/staysee-mark-source.png') ? readFileSync('public/staysee-mark-source.png') : biggestPngInIco(readFileSync('public/favicon.ico'));
const mark = await loadImage(source);
const probe = createCanvas(1, 1);
const probeContext = probe.getContext('2d');
probeContext.drawImage(mark, 0, 0, 1, 1, 0, 0, 1, 1);
const [r, g, b, a] = probeContext.getImageData(0, 0, 1, 1).data;
const ground = a < 255 ? [255, 255, 255] : [r, g, b];
const groundCss = `rgb(${ground.join(',')})`;
const groundHex = `#${ground.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

function canvasWith(width, height, draw) {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  draw(context, width, height);
  return canvas.toBuffer('image/png');
}

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [name, scale] of Object.entries(DENSITIES)) {
  const legacy = Math.round(48 * scale);
  const adaptive = Math.round(108 * scale);
  const dir = join(RES, `mipmap-${name}`);
  // The old square icon, and the round one.
  writeFileSync(join(dir, 'ic_launcher.png'), canvasWith(legacy, legacy, (c, w, h) => { c.fillStyle = groundCss; c.fillRect(0, 0, w, h); c.drawImage(mark, 0, 0, w, h); }));
  writeFileSync(join(dir, 'ic_launcher_round.png'), canvasWith(legacy, legacy, (c, w, h) => {
    c.beginPath(); c.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2); c.closePath(); c.clip();
    c.fillStyle = groundCss; c.fillRect(0, 0, w, h); c.drawImage(mark, 0, 0, w, h);
  }));
  // The adaptive icon: the mark inside the safe 66 of 108 dp, on a layer of the same ground.
  writeFileSync(join(dir, 'ic_launcher_foreground.png'), canvasWith(adaptive, adaptive, (c, w, h) => {
    const inner = Math.round(w * 0.56);
    c.drawImage(mark, Math.round((w - inner) / 2), Math.round((h - inner) / 2), inner, inner);
  }));
}
writeFileSync(join(RES, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${groundHex}</color>\n</resources>\n`);

// The picture shown while the app starts: the dark ground of the app (#0a0e1a, the same as its window), the mark in the middle. The size of every file of the template is kept.
for (const entry of readdirSync(RES)) {
  const file = join(RES, entry, 'splash.png');
  if (!entry.startsWith('drawable') || !existsSync(file) || !statSync(file).isFile()) continue;
  const old = await loadImage(readFileSync(file));
  writeFileSync(file, canvasWith(old.width, old.height, (c, w, h) => {
    c.fillStyle = '#0a0e1a'; c.fillRect(0, 0, w, h);
    const inner = Math.round(Math.min(w, h) * 0.3);
    c.drawImage(mark, Math.round((w - inner) / 2), Math.round((h - inner) / 2), inner, inner);
  }));
}
console.log(`launcher icons and start pictures written (ground ${groundHex}, source ${mark.width}×${mark.height})`);
