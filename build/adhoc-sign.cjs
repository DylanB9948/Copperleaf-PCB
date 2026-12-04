// electron-builder afterPack hook: give the macOS app a valid ad-hoc signature.
//
// Apple Silicon (arm64) Macs refuse to run code whose signature is missing or
// broken ("app is damaged and can't be opened"). Packaging edits files inside
// Electron's pre-signed bundle, so we re-sign the whole app here. Ad-hoc
// signing is free and needs no Apple account. To ship without any first-launch
// warning, replace this with a Developer ID certificate + notarisation.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  // For Universal builds, electron-builder packs x64 and arm64 separately and then
  // merges them; only the merged app (in a folder without the -temp suffix) is shipped.
  if (/-temp$/.test(context.appOutDir)) return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  // Finder/iCloud metadata on the files makes codesign fail, so remove it first.
  execFileSync('xattr', ['-cr', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  console.log(`  • ad-hoc signed  ${path.basename(app)}`);
};
