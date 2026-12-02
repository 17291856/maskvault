// Zip the contents of a folder (files at the zip root, "/" separators).
// Windows PowerShell 5.1's Compress-Archive writes "icons\16.png" entries, which
// extension stores can reject, so use tar (built into Windows 10+) or zip instead.
import { execFileSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

export async function zipDir(dir, zipPath) {
  const entries = await readdir(dir);
  if (process.platform === 'win32') {
    // Windows' own bsdtar; a GNU tar from Git Bash earlier on PATH cannot write zip files.
    const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
    execFileSync(tar, ['-a', '-c', '-f', zipPath, ...entries], { cwd: dir, stdio: 'inherit' });
  } else {
    execFileSync('zip', ['-r', '-q', zipPath, ...entries], { cwd: dir, stdio: 'inherit' });
  }
}
