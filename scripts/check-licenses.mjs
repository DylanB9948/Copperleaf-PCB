// Lists the licence of every installed npm package and fails if any
// copyleft or unknown licence is found. Run with: npm run licenses
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const PERMISSIVE = /^(\(?)(MIT|ISC|BSD-2-Clause|BSD-3-Clause|0BSD|Apache-2\.0|BlueOak-1\.0\.0|CC0-1\.0|CC-BY-4\.0|Unlicense|Python-2\.0|WTFPL|Zlib|MIT-0)(\)?)$/i;

function licenceOf(pkg) {
  let l = pkg.license ?? pkg.licenses;
  if (Array.isArray(l)) l = l.map((x) => x.type ?? x).join(' OR ');
  if (l && typeof l === 'object') l = l.type;
  return l ? String(l) : 'UNKNOWN';
}

function ok(l) {
  // "A OR B" is fine if any option is permissive; "A AND B" needs all.
  const s = l.replace(/[()]/g, '');
  if (/ OR /i.test(s)) return s.split(/ OR /i).some((x) => PERMISSIVE.test(x.trim()));
  return s.split(/ AND /i).every((x) => PERMISSIVE.test(x.trim()));
}

// Build-time-only tools that are never shipped inside the app. MPL-2.0 is a
// file-level licence: using the tool imposes nothing on this project's code.
const DEV_ONLY_EXCEPTIONS = { lightningcss: 'MPL-2.0 CSS minifier used by Vite at build time only' };

const seen = new Map();
function walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const p = join(dir, name);
    if (name.startsWith('@')) {
      walk(p);
      continue;
    }
    const pj = join(p, 'package.json');
    if (existsSync(pj)) {
      try {
        const pkg = JSON.parse(readFileSync(pj, 'utf8'));
        if (pkg.name && pkg.version) seen.set(`${pkg.name}@${pkg.version}`, licenceOf(pkg));
      } catch {
        /* ignore */
      }
    }
    walk(join(p, 'node_modules'));
  }
}
walk('node_modules');

const counts = new Map();
const bad = [];
const notes = [];
for (const [name, l] of seen) {
  counts.set(l, (counts.get(l) ?? 0) + 1);
  const base = name.replace(/@[^@]+$/, '').replace(/-(darwin|linux|win32|freebsd|android).*$/, '');
  if (!ok(l)) (DEV_ONLY_EXCEPTIONS[base] ? notes : bad).push(`${name}: ${l}${DEV_ONLY_EXCEPTIONS[base] ? ' — ' + DEV_ONLY_EXCEPTIONS[base] : ''}`);
}
console.log(`Checked ${seen.size} packages:`);
for (const [l, n] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${l}`);
const runtime = JSON.parse(readFileSync('package.json', 'utf8')).dependencies ?? {};
console.log(`\nShipped runtime dependencies: ${Object.keys(runtime).map((n) => `${n} (${[...seen].find(([k]) => k.startsWith(n + '@'))?.[1]})`).join(', ') || 'none'}`);
if (notes.length) console.log('\nDev-only exceptions (not shipped):\n' + notes.map((n) => '  ' + n).join('\n'));
if (bad.length) {
  console.log('\nPackages needing review (not on the permissive allow-list):');
  for (const b of bad) console.log('  ' + b);
  process.exitCode = 1;
} else console.log('\nAll licences are permissive.');
