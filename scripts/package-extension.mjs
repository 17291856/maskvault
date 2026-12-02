// Build extension/ and zip it for a GitHub Release.
//   node scripts/package-extension.mjs  ->  release/maskvault-extension.zip
// The file name stays the same across versions so that
// https://github.com/17291856/maskvault/releases/latest/download/maskvault-extension.zip
// always points at the newest build.
import { execFileSync } from 'node:child_process';
import { mkdir, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../server/t3.mjs';

execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-extension.mjs')], { stdio: 'inherit' });

const { version } = JSON.parse(await readFile(path.join(ROOT, 'extension', 'manifest.json'), 'utf8'));
const outDir = path.join(ROOT, 'release');
const zip = path.join(outDir, 'maskvault-extension.zip');
await mkdir(outDir, { recursive: true });
await rm(zip, { force: true });

// Files sit at the zip root; Windows "Extract All" puts them in a maskvault-extension folder.
if (process.platform === 'win32') {
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `$ProgressPreference = 'SilentlyContinue'; Compress-Archive -Path '${path.join(ROOT, 'extension')}\\*' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' });
} else {
  execFileSync('zip', ['-r', '-q', zip, '.'], { cwd: path.join(ROOT, 'extension'), stdio: 'inherit' });
}
console.log(`Packed MaskVault extension v${version} -> ${path.relative(ROOT, zip)}`);
