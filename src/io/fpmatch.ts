// Match a footprint name from another EDA tool (KiCad, Eagle, EasyEDA/LCSC)
// to the closest footprint in our own library.
//
// Both the foreign name and every library name are reduced to a small set of
// "features" (package family, pin count, chip size code, pitch, ...) with the
// same regular expressions, so the matcher keeps working as footprints are
// added to the library, as long as their names follow the usual conventions
// ("R 0805", "SOIC-8", "Header 2x5", "Electrolytic 5mm (2mm)", ...).
import { LIBRARY } from '../model/footprints';

export interface FpLibEntry {
  name: string;
  pads: { num: string }[];
}

interface Feat {
  fam?: string;
  n?: number; // pin count stated in the name
  size?: string; // imperial chip code, e.g. '0805'
  cls?: string; // chip class: R C L D LED F
  pitch?: number; // mm
  rows?: number;
  cols?: number;
  dia?: number; // body diameter, mm
  body?: string; // e.g. '5x5'
  wide?: boolean;
  m?: number; // mounting hole screw size (M3 -> 3)
  plated?: boolean;
  orient?: 'v' | 'h';
}

// Metric chip codes (KiCad "2012Metric") -> imperial codes.
const METRIC: Record<string, string> = {
  '0402': '01005',
  '0603': '0201',
  '1005': '0402',
  '1608': '0603',
  '2012': '0805',
  '2520': '1008',
  '3216': '1206',
  '3225': '1210',
  '4516': '1806',
  '4532': '1812',
  '5025': '2010',
  '5750': '2220',
  '6332': '2512',
  '7451': '2920',
};
const IMPERIAL = new Set(['01005', '0201', '0402', '0603', '0805', '1008', '1206', '1210', '1806', '1812', '2010', '2220', '2512', '2920']);

const f = (s: string | undefined) => (s === undefined ? undefined : parseFloat(s.replace(',', '.')));

/** Pitch written as P2.54mm / -P1.27 (KiCad, EasyEDA). */
function pitchP(s: string): number | undefined {
  return f(/(?:^| |-)p(\d+(?:[.,]\d+)?)/.exec(s)?.[1]);
}

/** Reduce a footprint name to comparable features. Exported for tests. */
export function footprintFeatures(name: string): Feat {
  // Strip KiCad library nickname ("Resistor_SMD:R_0805...") and normalise separators.
  const raw = name.slice(name.lastIndexOf(':') + 1).toLowerCase();
  const s = raw.replace(/[_\s]+/g, ' ').trim();
  let m: RegExpExecArray | null;

  // ---- mechanical
  if (/mounting ?hole|^mh[ -]?m?\d|^hole\b|^mount-?hole/.test(s)) {
    let size = f(/(?:^| |-)m(\d+(?:\.\d+)?)(?: |$|\)|-)/.exec(s)?.[1]);
    if (size === undefined) {
      const d = f(/(\d+(?:\.\d+)?) ?mm/.exec(s)?.[1]);
      if (d !== undefined) size = d < 2.5 ? 2 : d < 3 ? 2.5 : d < 4 ? 3 : d < 5 ? 4 : d < 6 ? 5 : 6;
    }
    return { fam: 'mhole', m: size, plated: /(?:^| )pad(?: |$)|plated|via/.test(s) && !/non.?plated|npth/.test(s) };
  }
  if (/test ?point|^tp[ -]?\d/.test(s)) return { fam: 'testpoint' };

  // ---- connectors
  if (/terminal ?block|screw ?terminal|bornier|mkds|^akl/.test(s)) {
    const n = +((m = /(?:^| )1x(\d+)/.exec(s)) ? m[1] : (m = /(\d+)p(?: |$)/.exec(s)) ? m[1] : (m = /bornier-?(\d+)/.exec(s)) ? m[1] : (m = /-(\d+)(?: |$)/.exec(s)) ? m[1] : 0) || undefined;
    const pitch = pitchP(s) ?? f(/(\d+(?:\.\d+)?) ?mm/.exec(s)?.[1]);
    return { fam: 'terminal', n, pitch };
  }
  if ((m = /(?:pin ?header|pin ?socket|^header|pinhd)[ -]?(\d+)x(\d+)/.exec(s)) || (m = /^(\d)x(\d+)(?: |$|-|\/)/.exec(s))) {
    if (/smd/.test(s)) return { fam: 'header-smd' };
    const rows = +m[1];
    const cols = +m[2];
    const pitch = pitchP(s) ?? f(/(\d+(?:\.\d+)?) ?mm/.exec(s)?.[1]) ?? 2.54;
    return { fam: 'header', rows, cols, n: rows * cols, pitch, orient: /right ?angle|horizontal|\/90/.test(s) ? 'h' : undefined };
  }

  // ---- ICs
  if ((m = /(?:^| |-)(?:p?dip|dil)[ -]?(\d+)/.exec(s))) {
    return { fam: 'dip', n: +m[1], wide: /w15\.24|600 ?mil|w600|wide/.test(s) };
  }
  if ((m = /(?:^| |-)(soic|so|sop|tssop|ssop|msop|vssop|tsop)[ -]?(\d+)(w?)/.exec(s))) {
    const fam = m[1] === 'so' || m[1] === 'sop' ? 'soic' : m[1] === 'vssop' ? 'msop' : m[1];
    return { fam, n: +m[2], wide: fam === 'soic' && (m[3] === 'w' || /7\.5x|w7\.5|wide/.test(s)), pitch: pitchP(s) };
  }
  if ((m = /(?:^| |-)(v|w|u)?(qfn|dfn|lqfp|tqfp|qfp)[ -]?(\d+)/.exec(s))) {
    const fam = m[2] === 'qfn' ? 'qfn' : m[2] === 'dfn' ? 'dfn' : 'qfp';
    const b = /(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)/.exec(s);
    const pitch = pitchP(s) ?? f(/, ?(\d+(?:\.\d+)?) ?mm\)/.exec(s)?.[1]);
    return { fam, n: +m[3], body: b ? `${+b[1]}x${+b[2]}` : undefined, pitch };
  }

  // ---- discrete packages
  if (/sot-?223/.test(s)) return { fam: 'sot223' };
  if (/sot-?89/.test(s)) return { fam: 'sot89' };
  if ((m = /sot-?23(?:-(\d))?(?![0-9])/.exec(s))) return { fam: 'sot23', n: m[1] ? +m[1] : 3 };
  if (/sot-?323|sc-?70/.test(s)) return { fam: 'sot323' };
  if (/sod-?123/.test(s)) return { fam: 'sod123' };
  if (/sod-?323/.test(s)) return { fam: 'sod323' };
  if (!/coax|amphenol|molex|jack|connector|conn/.test(s)) {
    if (/(?:^| |-)sma(?: |$|-)|do-?214ac/.test(s)) return { fam: 'sma' };
    if (/(?:^| |-)smb(?: |$|-)|do-?214aa/.test(s)) return { fam: 'smb' };
    if (/(?:^| |-)smc(?: |$|-)|do-?214ab/.test(s)) return { fam: 'smc' };
  }
  if (/to-?92/.test(s)) return { fam: 'to92', wide: /wide|5\.08/.test(s) };
  if (/to-?220/.test(s)) return { fam: 'to220', orient: /horizontal|lying|tab ?down|tab ?up/.test(s) ? 'h' : /vertical/.test(s) ? 'v' : undefined };
  if (/to-?263|d2pak/.test(s)) return { fam: 'to263' };
  if (/to-?252|dpak/.test(s)) return { fam: 'to252' };
  if (/to-?247/.test(s)) return { fam: 'to247' };
  if (/do-?35|sod-?27(?![0-9])/.test(s)) return { fam: 'do35', pitch: pitchP(s) };
  if (/do-?41|sod-?81/.test(s)) return { fam: 'do41', pitch: pitchP(s) };
  if (/do-?15(?![0-9])/.test(s)) return { fam: 'do15', pitch: pitchP(s) };
  if (/do-?201/.test(s)) return { fam: 'do201', pitch: pitchP(s) };

  // ---- through-hole passives
  if ((m = /(?:^| )led[ -]?d?(\d+(?:\.\d+)?) ?mm/.exec(s))) return { fam: 'ledtht', dia: +m[1] };
  if (/cp?[ -]?radial|electrolytic|cap-th bd|(?:^| )cpe?[ -]?th/.test(s)) {
    const dia = f(/(?:^| )b?d(\d+(?:\.\d+)?)/.exec(s)?.[1] ?? /electrolytic (\d+(?:\.\d+)?) ?mm/.exec(s)?.[1]);
    const pitch = pitchP(s) ?? f(/\((\d+(?:\.\d+)?) ?mm\)/.exec(s)?.[1]) ?? f(/-p(\d+(?:\.\d+)?)/.exec(s)?.[1]);
    return { fam: 'cpradial', dia, pitch };
  }
  if ((m = /^e(\d+(?:[.,]\d+)?)-(\d+(?:[.,]\d+)?)/.exec(s))) return { fam: 'cpradial', pitch: f(m[1]), dia: f(m[2]) }; // Eagle rcl "E2,5-6"
  if (/c[ -]?disc|c[ -]?rect|ceramic cap|(?:^| )c[ -]?th(?: |$)/.test(s)) {
    return { fam: 'cdisc', pitch: pitchP(s) ?? f(/cap (\d+(?:\.\d+)?) ?mm/.exec(s)?.[1]) };
  }
  if ((m = /^c(\d)(\d\d)-\d/.exec(s))) return { fam: 'cdisc', pitch: +`${m[1]}.${m[2]}` }; // Eagle rcl "C050-025X075"
  if (/r[ -]?axial|resistor \d+ ?mil|din0207|din0204|^0207\/|^0204\//.test(s)) {
    let pitch = pitchP(s);
    if ((m = /resistor (\d+) ?mil/.exec(s))) pitch = (+m[1] * 25.4) / 1000;
    else if ((m = /^020[47]\/(\d+)/.exec(s))) pitch = Math.round(+m[1] / 2.54) * 2.54;
    return { fam: 'raxial', pitch };
  }
  if (/hc-?49|hc49/.test(s)) return { fam: /smd|-sd(?: |$)| sd(?: |$)/.test(s) ? 'hc49smd' : 'hc49' };
  if (/(sw[ -]?push|tact(?:ile)?|ts-?665).*6 ?(?:mm|x6)/.test(s)) return { fam: 'tact6' };
  if (/3386/.test(s)) return { fam: 'pot3386' };

  // ---- chip components (checked last; 4-digit codes appear in other names)
  let size: string | undefined;
  if ((m = /(\d{4})metric/.exec(s)) && METRIC[m[1]]) size = METRIC[m[1]];
  else if ((m = /(?:^|[a-z ]|-)(01005|\d{4})(?![0-9])/.exec(s)) && IMPERIAL.has(m[1])) size = m[1];
  if (size) {
    const lead = /^([a-z]+)/.exec(s)?.[1] ?? '';
    const tail = /\d{4}[ -]?(r|c|l|d|led)(?: |$|-)/.exec(s)?.[1] ?? ''; // EasyEDA "0603_R"
    const k = lead || tail;
    const cls = /^(r|res|resistor)$/.test(k) ? 'R' : /^(c|cap|capacitor)$/.test(k) ? 'C' : /^(l|ind|inductor|fb)$/.test(k) ? 'L' : /^(d|diode)$/.test(k) ? 'D' : /^led/.test(k) ? 'LED' : /^(f|fuse)$/.test(k) ? 'F' : undefined;
    return { fam: 'chip', size, cls };
  }
  return {};
}

function padsCompatible(fp: FpLibEntry, pinCount: number): boolean {
  if (pinCount <= 0) return true;
  const nums = new Set(fp.pads.map((p) => p.num));
  for (let i = 1; i <= pinCount; i++) if (!nums.has(String(i))) return false;
  return true;
}

const norm = (s: string) => s.slice(s.lastIndexOf(':') + 1).toLowerCase().replace(/[\s_-]+/g, '');

/** Score how well library features `g` fit foreign features `a`; -Infinity = incompatible. */
function score(a: Feat, g: Feat, pinCount: number): number {
  if (!a.fam || a.fam !== g.fam) return -Infinity;
  let sc = 10;
  const tol = a.fam === 'raxial' ? 0.35 : 0.12;
  if (a.n !== undefined && g.n !== undefined && a.n !== g.n) return -Infinity;
  if (a.n === undefined && g.n !== undefined && pinCount > 0 && g.n !== pinCount) sc -= 1;
  if (a.size !== g.size) return -Infinity;
  if (a.rows !== g.rows || a.cols !== g.cols) return -Infinity;
  if ((a.wide ?? false) !== (g.wide ?? false)) return -Infinity;
  if (a.body !== undefined && g.body !== undefined && a.body !== g.body) return -Infinity;
  if (a.pitch !== undefined && g.pitch !== undefined) {
    if (Math.abs(a.pitch - g.pitch) > tol) return -Infinity;
  } else if (a.pitch !== undefined || g.pitch !== undefined) sc -= 0.5;
  if (a.dia !== undefined && g.dia !== undefined) {
    if (Math.abs(a.dia - g.dia) > 0.35) return -Infinity;
  } else if (a.dia !== undefined || g.dia !== undefined) sc -= 0.5;
  if (a.m !== undefined && g.m !== undefined && a.m !== g.m) return -Infinity;
  if ((a.plated ?? false) !== (g.plated ?? false)) sc -= 2;
  if (a.orient && g.orient && a.orient !== g.orient) sc -= 1;
  if (a.fam === 'chip') {
    if (a.cls && g.cls && a.cls === g.cls) sc += 3;
    else if ((a.cls === 'D' && g.cls === 'LED') || (a.cls === 'LED' && g.cls === 'D')) sc += 2;
    else if (!a.cls || !g.cls) sc += 1;
    else if (a.cls === 'L' || a.cls === 'F') sc += g.cls === 'R' ? 0.5 : 0; // same land pattern as a resistor
  }
  return sc;
}

/**
 * Best matching built-in footprint name for a footprint name from another
 * tool, or '' if there is no confident match. `pinCount` (> 0) requires the
 * library footprint to have a pad for every pin number 1..pinCount.
 */
export function matchFootprint(foreignName: string, pinCount: number, library: readonly FpLibEntry[] = LIBRARY): string {
  if (!foreignName) return '';
  // Exact (normalised) name match first, e.g. a footprint the user imported earlier.
  const key = norm(foreignName);
  const exact = library.find((fp) => norm(fp.name) === key && padsCompatible(fp, pinCount));
  if (exact) return exact.name;
  const a = footprintFeatures(foreignName);
  if (!a.fam) return '';
  let best = '';
  let bestScore = -Infinity;
  for (const fp of library) {
    const s = score(a, footprintFeatures(fp.name), pinCount);
    if (s > bestScore && padsCompatible(fp, pinCount)) {
      best = fp.name;
      bestScore = s;
    }
  }
  return bestScore > -Infinity ? best : '';
}
