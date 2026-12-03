// Makes the icons of the app (the home screen of a phone, the Android app) from the biggest picture of the mark we have:
// the 256 × 256 one inside public/favicon.ico. Run again when a bigger original of the mark appears (put it at public/staysee-mark-source.png).
//
//   node scripts/make-app-icons.mjs
//
// Writes public/icons/icon-192.png, icon-512.png (the mark on its own ground) and icon-maskable-512.png (the same with a wide margin, so that a
// round or rounded-square cut of the phone does not touch the mark).
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const OUT = 'public/icons';

/** The biggest PNG inside an .ico. */
export function biggestPngInIco(bytes) {
  const count = bytes.readUInt16LE(4);
  let best = null;
  for (let i = 0; i < count; i += 1) {
    const at = 6 + i * 16;
    const width = bytes[at] || 256;
    const size = bytes.readUInt32LE(at + 8);
    const offset = bytes.readUInt32LE(at + 12);
    const isPng = bytes.subarray(offset, offset + 8).toString('hex') === '89504e470d0a1a0a';
    if (isPng && (!best || width > best.width)) best = { width, data: bytes.subarray(offset, offset + size) };
  }
  if (!best) throw new Error('no PNG inside the .ico');
  return best.data;
}

async function main() {
  const source = existsSync('public/staysee-mark-source.png') ? readFileSync('public/staysee-mark-source.png') : biggestPngInIco(readFileSync('public/favicon.ico'));
  const mark = await loadImage(source);

  // The ground is the colour of the corner of the mark itself, so that no frame shows.
  const probe = createCanvas(1, 1);
  const probeContext = probe.getContext('2d');
  probeContext.drawImage(mark, 0, 0, 1, 1, 0, 0, 1, 1);
  const [r, g, b, a] = probeContext.getImageData(0, 0, 1, 1).data;
  const ground = a < 255 ? '#ffffff' : `rgb(${r},${g},${b})`;

  mkdirSync(OUT, { recursive: true });
  const draw = (size, share) => {
    const canvas = createCanvas(size, size);
    const context = canvas.getContext('2d');
    context.fillStyle = ground;
    context.fillRect(0, 0, size, size);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    const inner = Math.round(size * share);
    const margin = Math.round((size - inner) / 2);
    context.drawImage(mark, margin, margin, inner, inner);
    return canvas.toBuffer('image/png');
  };
  writeFileSync(`${OUT}/icon-192.png`, draw(192, 1));
  writeFileSync(`${OUT}/icon-512.png`, draw(512, 1));
  writeFileSync(`${OUT}/icon-maskable-512.png`, draw(512, 0.68));
  console.log(`icons written to ${OUT} (ground ${ground}, source ${mark.width}×${mark.height})`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
