// Prepare extension/ for "Load unpacked": copy the shared masking engine and draw the icons.
//   node scripts/build-extension.mjs
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { ROOT } from '../server/t3.mjs';

const EXT = path.join(ROOT, 'extension');
await copyFile(path.join(ROOT, 'src', 'mask.js'), path.join(EXT, 'mask.js'));

// --- tiny PNG encoder ---
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) raw.set(pixel(x, y), y * (size * 4 + 1) + 1 + x * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Rounded teal tile with two white "masked" blocks (same as favicon.svg).
const inRoundRect = (x, y, x0, y0, w, h, r) => {
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r);
  const cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r && x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h;
};
await mkdir(path.join(EXT, 'icons'), { recursive: true });
for (const size of [16, 48, 128]) {
  const s = size / 32;
  const buf = png(size, (px, py) => {
    const x = (px + 0.5) / s;
    const y = (py + 0.5) / s;
    if (inRoundRect(x, y, 7, 13, 7, 6, 2)) return [255, 255, 255, 255];
    if (inRoundRect(x, y, 17, 13, 8, 6, 2)) return [190, 235, 228, 255];
    if (inRoundRect(x, y, 1, 4, 30, 24, 7)) return [15, 118, 110, 255];
    return [0, 0, 0, 0];
  });
  await writeFile(path.join(EXT, 'icons', `${size}.png`), buf);
}
console.log('extension/ ready: mask.js copied, icons drawn. Load it via chrome://extensions → Load unpacked.');
