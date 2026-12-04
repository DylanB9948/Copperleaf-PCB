// Builds installers in a temporary folder, then copies the finished files into release/.
// Packaging outside the project avoids problems when the project lives in a synced
// folder (iCloud Drive, OneDrive, Dropbox): sync tools add file metadata that breaks
// macOS code signing. Usage: node scripts/dist.mjs [--mac] [--win] [--linux]
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = mkdtempSync(join(tmpdir(), 'copperleaf-release-'));
const args = process.argv.slice(2);
const bin = process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder';
try {
  execFileSync(join('node_modules', '.bin', bin), [...args, `--config.directories.output=${out}`], { stdio: 'inherit', shell: process.platform === 'win32' });
  mkdirSync('release', { recursive: true });
  const keep = /\.(dmg|exe|AppImage|deb|zip|blockmap|yml)$/;
  for (const f of readdirSync(out)) {
    if (!keep.test(f) || f === 'builder-debug.yml') continue;
    cpSync(join(out, f), join('release', f));
    console.log(`  → release/${f}`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
