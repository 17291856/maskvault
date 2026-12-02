// Build the store package (Microsoft Edge Add-ons, and any other Chromium store).
//   node scripts/package-store.mjs
//     -> release/maskvault-store.zip       upload this in Partner Center
//     -> release/store-assets/logo-300.png store logo
// Same code as extension/, but the manifest only reaches the public server:
// the localhost entries used for development are removed, which also hides
// the developer "Server" setting in the popup.
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../server/t3.mjs';
import { drawIcon } from './icon.mjs';
import { zipDir } from './zip.mjs';

execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-extension.mjs')], { stdio: 'inherit' });

const outDir = path.join(ROOT, 'release');
const stage = path.join(outDir, 'store-build');
const zip = path.join(outDir, 'maskvault-store.zip');
await rm(stage, { recursive: true, force: true });
await rm(zip, { force: true });
await mkdir(outDir, { recursive: true });
await cp(path.join(ROOT, 'extension'), stage, { recursive: true });

const manifestPath = path.join(stage, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const isLocal = (p) => /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(p);
manifest.host_permissions = manifest.host_permissions.filter((p) => !isLocal(p));
if (!manifest.host_permissions.length || manifest.host_permissions.some((p) => p.includes('*.'))) {
  throw new Error(`Unexpected store host_permissions: ${JSON.stringify(manifest.host_permissions)}`);
}
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

await zipDir(stage, zip);
await rm(stage, { recursive: true, force: true });

const assets = path.join(outDir, 'store-assets');
await mkdir(assets, { recursive: true });
await writeFile(path.join(assets, 'logo-300.png'), drawIcon(300));

console.log(`Packed MaskVault v${manifest.version} for stores -> ${path.relative(ROOT, zip)}`);
console.log(`  host_permissions: ${manifest.host_permissions.join(', ')}`);
console.log(`  store logo -> ${path.relative(ROOT, path.join(assets, 'logo-300.png'))}`);
