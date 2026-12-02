// Prepare extension/ for "Load unpacked": copy the shared masking engine and draw the icons.
//   node scripts/build-extension.mjs
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../server/t3.mjs';
import { drawIcon } from './icon.mjs';

const EXT = path.join(ROOT, 'extension');
await copyFile(path.join(ROOT, 'src', 'mask.js'), path.join(EXT, 'mask.js'));

await mkdir(path.join(EXT, 'icons'), { recursive: true });
for (const size of [16, 48, 128]) {
  await writeFile(path.join(EXT, 'icons', `${size}.png`), drawIcon(size));
}
console.log('extension/ ready: mask.js copied, icons drawn. Load it via chrome://extensions → Load unpacked.');
