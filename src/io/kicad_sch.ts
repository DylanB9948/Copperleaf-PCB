// KiCad schematic-side import/export:
//  - .kicad_sym symbol libraries (KiCad 6+)
//  - .kicad_sch schematics (KiCad 6/7/8/9, single sheet)
//  - .net netlists (import and export, s-expression "version E")
//
// Coordinate notes: symbol-library coordinates are mm with Y up (same as ours);
// a pin's (at x y angle) is its connection point and the angle points from the
// connection point towards the body (same as our SymPin.dir). Schematic sheet
// coordinates are Y down, so world = (x, -y).
import { parseSExpr } from './kicad';
import { matchFootprint, type FpLibEntry } from './fpmatch';
import type { Pt } from '../model/types';
import type { Netlist, Schematic, SchItem, SchSymbol, SymbolDef, SymGraphic, SymPin } from '../sch/types';

type S = string | S[];

const head = (e: S) => (Array.isArray(e) ? e[0] : undefined);
const find = (e: S[] | undefined, key: string) => e?.find((x) => head(x) === key) as S[] | undefined;
const findAll = (e: S[] | undefined, key: string) => (e ?? []).filter((x): x is S[] => head(x) === key);
const num = (v: S | undefined, d = 0) => (typeof v === 'string' && v !== '' && !isNaN(+v) ? +v : d);
const str = (v: S | undefined) => (typeof v === 'string' ? v : '');
const r5 = (v: number) => Math.round(v * 1e5) / 1e5 + 0; // + 0 turns -0 into 0
const norm360 = (a: number) => ((Math.round(a) % 360) + 360) % 360;

/** KiCad's `(hide yes)` / bare `hide` flag. */
function hidden(e: S[] | undefined): boolean {
  if (!e) return false;
  if (e.includes('hide')) return true;
  const h = find(e, 'hide');
  if (h && h[1] !== 'no') return true;
  const eff = find(e, 'effects');
  return eff ? hidden(eff) : false;
}

/** KiCad escapes some characters in net/label names, e.g. {slash}. */
function unescape(s: string): string {
  const map: Record<string, string> = { slash: '/', backslash: '\\', lt: '<', gt: '>', colon: ':', dblquote: '"', quote: "'", tab: '\t', return: '\n', space: ' ', brace: '{', rbrace: '}', bar: '|' };
  return s.replace(/\{(slash|backslash|lt|gt|colon|dblquote|quote|tab|return|space|brace|rbrace|bar)\}/g, (_, k: string) => map[k]);
}

function props(e: S[]): Map<string, S[]> {
  const m = new Map<string, S[]>();
  for (const p of findAll(e, 'property')) m.set(str(p[1]), p);
  return m;
}

const xy = (e: S[] | undefined): Pt => ({ x: num(e?.[1]), y: num(e?.[2]) });

function strokeW(e: S[]): number | undefined {
  const w = num(find(find(e, 'stroke'), 'width')?.[1], 0);
  return w > 0 ? r5(w) : undefined;
}

function filled(e: S[]): boolean {
  const t = str(find(find(e, 'fill'), 'type')?.[1]);
  return t === 'outline' || t === 'color';
}

/** Circle through three points; a0 -> a1 is counter-clockwise (a0 < a1). */
export function arcThrough(a: Pt, m: Pt, b: Pt): { x: number; y: number; r: number; a0: number; a1: number } | null {
  const d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y));
  if (Math.abs(d) < 1e-12) return null;
  const ux = ((a.x ** 2 + a.y ** 2) * (m.y - b.y) + (m.x ** 2 + m.y ** 2) * (b.y - a.y) + (b.x ** 2 + b.y ** 2) * (a.y - m.y)) / d;
  const uy = ((a.x ** 2 + a.y ** 2) * (b.x - m.x) + (m.x ** 2 + m.y ** 2) * (a.x - b.x) + (b.x ** 2 + b.y ** 2) * (m.x - a.x)) / d;
  const ang = (p: Pt) => (Math.atan2(p.y - uy, p.x - ux) * 180) / Math.PI;
  const n = (v: number) => ((v % 360) + 360) % 360;
  const a0 = ang(a);
  const sm = n(ang(m) - a0);
  const sb = n(ang(b) - a0);
  // CCW from a to b passes through m: a0 .. a0+sb; otherwise the arc runs CW, i.e. CCW from b to a.
  const [s0, sweep] = sm <= sb ? [a0, sb] : [ang(b), 360 - sb];
  return { x: r5(ux), y: r5(uy), r: r5(Math.hypot(a.x - ux, a.y - uy)), a0: r5(s0), a1: r5(s0 + sweep) };
}

function graphic(e: S[]): SymGraphic | null {
  const k = head(e);
  const w = strokeW(e);
  const fill = filled(e);
  const g = <T extends SymGraphic>(x: T): T => {
    if (w !== undefined) (x as { w?: number }).w = w;
    if (fill && x.t !== 'arc' && x.t !== 'text') (x as { fill?: boolean }).fill = true;
    return x;
  };
  if (k === 'rectangle') {
    const a = xy(find(e, 'start'));
    const b = xy(find(e, 'end'));
    return g({ t: 'rect', x0: a.x, y0: a.y, x1: b.x, y1: b.y });
  }
  if (k === 'polyline' || k === 'bezier') {
    const pts = findAll(find(e, 'pts'), 'xy').map(xy);
    return pts.length >= 2 ? g({ t: 'line', pts }) : null;
  }
  if (k === 'circle') {
    const c = xy(find(e, 'center'));
    return g({ t: 'circle', x: c.x, y: c.y, r: num(find(e, 'radius')?.[1]) });
  }
  if (k === 'arc') {
    const mid = find(e, 'mid');
    if (mid) {
      const arc = arcThrough(xy(find(e, 'start')), xy(mid), xy(find(e, 'end')));
      return arc ? g({ t: 'arc', ...arc }) : null;
    }
    // Early KiCad 6 form: (arc (start) (end) (radius (at cx cy) (length r) (angles a0 a1)))
    const rad = find(e, 'radius');
    if (rad) {
      const c = xy(find(rad, 'at'));
      const an = find(rad, 'angles');
      let a0 = num(an?.[1]);
      let a1 = num(an?.[2]);
      if (a1 < a0) [a0, a1] = [a1, a0];
      if (a1 - a0 > 180) [a0, a1] = [a1, a0 + 360];
      return g({ t: 'arc', x: c.x, y: c.y, r: num(find(rad, 'length')?.[1]), a0, a1 });
    }
    return null;
  }
  if (k === 'text') {
    if (hidden(e)) return null;
    const at = xy(find(e, 'at'));
    const size = num(find(find(find(e, 'effects'), 'font'), 'size')?.[1], 1.27);
    return { t: 'text', x: at.x, y: at.y, text: unescape(str(e[1])), size };
  }
  return null;
}

interface RawPin {
  pin: SymPin;
  type: string;
}

function pinOf(e: S[]): RawPin {
  const at = find(e, 'at');
  const nm = str(find(e, 'name')?.[1]);
  return {
    type: str(e[1]),
    pin: {
      num: str(find(e, 'number')?.[1]),
      name: nm === '~' ? '' : unescape(nm),
      x: num(at?.[1]),
      y: num(at?.[2]),
      dir: norm360(num(at?.[3])),
      len: num(find(e, 'length')?.[1]),
      ...(hidden(e) ? { hidden: true } : {}),
    },
  };
}

/** A parsed library symbol: everything needed to make SymbolDefs and match footprints. */
interface LibSym {
  defs: SymbolDef[]; // one per unit
  foreignFp: string;
  pinCount: number;
  power: boolean; // a real power port (names a net)
  flag: boolean; // power-flag style symbol with no net meaning (PWR_FLAG)
}

const unitLetter = (u: number) => (u <= 26 ? String.fromCharCode(64 + u) : String(u));

function buildLibSym(name: string, sym: S[], all: Map<string, S[]>, fplib: readonly FpLibEntry[] | undefined, category: string): LibSym {
  // (extends "Base"): geometry from the base symbol, properties overridden by the child.
  let body = sym;
  const ext = find(sym, 'extends');
  if (ext) {
    const base = all.get(str(ext[1])) ?? all.get(`${name.includes(':') ? name.slice(0, name.indexOf(':') + 1) : ''}${str(ext[1])}`);
    if (base) body = base;
  }
  const p = props(body);
  for (const [k, v] of props(sym)) p.set(k, v);
  const pv = (k: string) => unescape(str(p.get(k)?.[2]));
  const isPowerSym = !!(find(sym, 'power') || find(body, 'power'));

  // Units: sub-symbols named "<name>_<unit>_<style>"; unit 0 is common to all, style 2 is De Morgan.
  const units = new Map<number, { g: SymGraphic[]; pins: RawPin[] }>();
  const unit = (u: number) => {
    if (!units.has(u)) units.set(u, { g: [], pins: [] });
    return units.get(u)!;
  };
  for (const sub of findAll(body, 'symbol')) {
    const m = /_(\d+)_(\d+)$/.exec(str(sub[1]));
    const u = m ? +m[1] : 0;
    const style = m ? +m[2] : 0;
    if (style > 1) continue;
    const tgt = unit(u);
    for (const e of sub.slice(2)) {
      if (!Array.isArray(e)) continue;
      if (e[0] === 'pin') tgt.pins.push(pinOf(e));
      else {
        const g = graphic(e);
        if (g) tgt.g.push(g);
      }
    }
  }
  const common = units.get(0) ?? { g: [], pins: [] };
  const unitNums = [...units.keys()].filter((u) => u > 0).sort((a, b) => a - b);
  if (!unitNums.length) unitNums.push(0);
  const multi = unitNums.length > 1;

  const allPins = [...units.values()].flatMap((u) => u.pins);
  const powerIn = allPins.some((rp) => rp.type === 'power_in');
  // Old-style power ports have no (power) flag: '#' reference and only hidden power-input pins.
  const legacyPower = !isPowerSym && pv('Reference').startsWith('#') && allPins.length > 0 && allPins.every((rp) => rp.type === 'power_in' && rp.pin.hidden);
  const power = (isPowerSym && powerIn) || legacyPower;
  const flag = isPowerSym && !powerIn && !legacyPower;
  const pinCount = new Set(allPins.map((rp) => rp.pin.num).filter((n) => n !== '')).size;
  const foreignFp = pv('Footprint');
  const footprint = foreignFp ? matchFootprint(foreignFp.slice(foreignFp.lastIndexOf(':') + 1), pinCount, fplib) : '';
  const shortName = name.slice(name.lastIndexOf(':') + 1);
  let prefix = pv('Reference').replace(/[?0-9]+$/, '') || 'U';
  if (power) prefix = '#PWR';
  const pinNames = find(body, 'pin_names');
  const pinNumbers = find(body, 'pin_numbers');
  const at = (k: string): Pt => {
    const a = find(p.get(k), 'at');
    return { x: num(a?.[1]), y: num(a?.[2]) };
  };

  const defs = unitNums.map((u): SymbolDef => {
    const parts = u === 0 ? [common] : [common, units.get(u)!];
    const pins = parts.flatMap((x) => x.pins).map((rp): SymPin => {
      const pin = { ...rp.pin };
      // Only hidden power-input pins connect implicitly (to the net named after the pin).
      if (pin.hidden && (power || rp.type !== 'power_in')) delete pin.hidden;
      return pin;
    });
    return {
      name: multi ? `${shortName} (${unitLetter(u)})` : shortName,
      category,
      prefix,
      value: pv('Value') || shortName,
      footprint,
      description: pv('Description') || pv('ki_description'),
      graphics: parts.flatMap((x) => x.g),
      pins,
      ...(power ? { power: true } : {}),
      showPinNames: !power && !hidden(pinNames),
      showPinNumbers: !power && !hidden(pinNumbers),
      refPos: at('Reference'),
      valuePos: at('Value'),
    };
  });
  return { defs, foreignFp, pinCount, power, flag };
}

/**
 * Import a KiCad 6+ symbol library (.kicad_sym). Multi-unit symbols give one
 * SymbolDef per unit ("Name (A)", "Name (B)", ...). Footprints are matched to
 * `library` (default: the built-in library); unmatched ones are left ''.
 */
export function importKicadSym(text: string, library?: readonly FpLibEntry[]): SymbolDef[] {
  const root = parseSExpr(text);
  if (!Array.isArray(root) || root[0] !== 'kicad_symbol_lib') throw new Error('Not a KiCad symbol library (.kicad_sym) file');
  const syms = findAll(root, 'symbol');
  const all = new Map(syms.map((s) => [str(s[1]), s] as const));
  return syms.flatMap((s) => buildLibSym(str(s[1]), s, all, library, 'Imported (KiCad)').defs);
}

/**
 * Map a KiCad instance orientation to our (rot, mirror). KiCad applies the
 * rotation first and then the mirror: world = M(R(r)·p). Our symToWorld is
 * R(rot)·mirrorH(p). With mirrorH·R(r) = R(-r)·mirrorH and mirrorV = R(180)·mirrorH:
 *   (mirror y) = horizontal flip -> rot = -r,      mirror = true
 *   (mirror x) = vertical flip   -> rot = 180 - r, mirror = true
 */
export function kicadOrientation(angle: number, mirror: '' | 'x' | 'y'): { rot: number; mirror: boolean } {
  if (mirror === 'y') return { rot: norm360(-angle), mirror: true };
  if (mirror === 'x') return { rot: norm360(180 - angle), mirror: true };
  return { rot: norm360(angle), mirror: false };
}

/** Import a KiCad 6+ schematic (.kicad_sch). Hierarchical sheets are not followed. */
export function importKicadSch(text: string, library: readonly FpLibEntry[]): { schematic: Schematic; warnings: string[] } {
  const root = parseSExpr(text);
  if (!Array.isArray(root) || root[0] !== 'kicad_sch') throw new Error('Not a KiCad schematic (.kicad_sch) file');
  const warnings: string[] = [];
  const warnOnce = new Set<string>();
  const warn = (w: string) => {
    if (!warnOnce.has(w)) warnings.push(w);
    warnOnce.add(w);
  };
  const libSyms = findAll(find(root, 'lib_symbols'), 'symbol');
  const all = new Map(libSyms.map((s) => [str(s[1]), s] as const));
  const cache = new Map<string, LibSym>();
  const lib = (id: string) => {
    if (!cache.has(id)) {
      const s = all.get(id);
      if (s) cache.set(id, buildLibSym(id, s, all, library, 'Imported (KiCad)'));
    }
    return cache.get(id);
  };
  // KiCad 6 keeps the annotation in a root-level (symbol_instances (path "/uuid" (reference "R1") (unit 1)))
  const instRefs = new Map<string, string>();
  for (const p of findAll(find(root, 'symbol_instances'), 'path')) instRefs.set(str(p[1]), str(find(p, 'reference')?.[1]));

  let n = 0;
  const id = () => `k${++n}`;
  const items: SchItem[] = [];
  const fpMatches = new Map<string, string>();
  const unmatched = new Map<string, string[]>();

  for (const e of root.slice(1)) {
    if (!Array.isArray(e)) continue;
    switch (e[0]) {
      case 'symbol': {
        const libId = str(find(e, 'lib_name')?.[1]) || str(find(e, 'lib_id')?.[1]);
        const ls = lib(libId) ?? lib(str(find(e, 'lib_id')?.[1]));
        if (!ls) {
          warn(`Symbol ${libId} is missing from the schematic's embedded library; skipped`);
          break;
        }
        if (ls.flag || ls.defs.every((d) => d.pins.length === 0)) break; // PWR_FLAG, logos, ...
        const p = props(e);
        const pv = (k: string) => unescape(str(p.get(k)?.[2]));
        const unitN = num(find(e, 'unit')?.[1], 1);
        const def = ls.defs.length > 1 ? (ls.defs[unitN - 1] ?? ls.defs[0]) : ls.defs[0];
        let ref = pv('Reference');
        if (!ref || ref.endsWith('?')) {
          const uuid = str(find(e, 'uuid')?.[1]);
          const k7 = find(find(find(e, 'instances'), 'project'), 'path');
          ref = str(find(k7, 'reference')?.[1]) || instRefs.get(`/${uuid}`) || ref || `${def.prefix}?`;
        }
        const at = find(e, 'at');
        const mir = str(find(e, 'mirror')?.[1]);
        const o = kicadOrientation(num(at?.[3]), mir === 'x' || mir === 'y' ? mir : '');
        let footprint = def.footprint;
        const fpStr = pv('Footprint');
        if (ls.power) footprint = '';
        else if (fpStr) {
          const key = `${fpStr}|${ls.pinCount}`;
          if (!fpMatches.has(key)) fpMatches.set(key, matchFootprint(fpStr.slice(fpStr.lastIndexOf(':') + 1), ls.pinCount, library));
          footprint = fpMatches.get(key)!;
          if (!footprint) unmatched.set(fpStr, [...(unmatched.get(fpStr) ?? []), ref]);
        }
        const sym: SchSymbol = {
          type: 'symbol',
          id: id(),
          def: { ...structuredClone(def), footprint },
          ref,
          value: pv('Value') || def.value,
          footprint,
          x: r5(num(at?.[1])),
          y: r5(-num(at?.[2])),
          rot: o.rot,
          mirror: o.mirror,
        };
        items.push(sym);
        break;
      }
      case 'wire': {
        const pts = findAll(find(e, 'pts'), 'xy').map((q) => ({ x: r5(num(q[1])), y: r5(-num(q[2])) }));
        if (pts.length >= 2) items.push({ type: 'wire', id: id(), pts });
        break;
      }
      case 'label':
      case 'global_label':
      case 'hierarchical_label': {
        const at = find(e, 'at');
        items.push({ type: 'label', id: id(), x: r5(num(at?.[1])), y: r5(-num(at?.[2])), text: unescape(str(e[1])), rot: norm360(num(at?.[3])) });
        if (e[0] === 'hierarchical_label') warn('Hierarchical labels were imported as ordinary net labels');
        break;
      }
      case 'text': {
        const at = find(e, 'at');
        const size = num(find(find(find(e, 'effects'), 'font'), 'size')?.[1], 1.27);
        items.push({ type: 'stext', id: id(), x: r5(num(at?.[1])), y: r5(-num(at?.[2])), text: unescape(str(e[1])), size });
        break;
      }
      case 'sheet': {
        const name = str(findAll(e, 'property').find((x) => /^Sheet ?name$/i.test(str(x[1])))?.[2]);
        warn(`Hierarchical sheet${name ? ` "${name}"` : ''} was not imported (hierarchical schematics are not supported; import each sheet file separately)`);
        break;
      }
      case 'bus':
      case 'bus_entry':
        warn('Buses are not supported and were skipped');
        break;
      default:
        break; // junction, no_connect, polyline, image, text_box, ...: ignored
    }
  }
  for (const [fp, refs] of unmatched) warn(`No matching footprint in the library for "${fp}" (${refs.join(', ')}); footprint left empty`);
  const title = unescape(str(find(find(root, 'title_block'), 'title')?.[1]));
  return { schematic: { items, title }, warnings };
}

/** Import a KiCad netlist (.net, s-expression). Footprint strings are kept as-is. */
export function importKicadNet(text: string): Netlist {
  const root = parseSExpr(text);
  if (!Array.isArray(root) || root[0] !== 'export') throw new Error('Not a KiCad netlist (.net) file');
  const parts = findAll(find(root, 'components'), 'comp').map((c) => ({
    ref: str(find(c, 'ref')?.[1]),
    value: str(find(c, 'value')?.[1]),
    footprint: str(find(c, 'footprint')?.[1]),
  }));
  const raw = findAll(find(root, 'nets'), 'net').map((n) => ({
    name: unescape(str(find(n, 'name')?.[1])),
    nodes: findAll(n, 'node').map((d) => ({ ref: str(find(d, 'ref')?.[1]), pin: str(find(d, 'pin')?.[1]) })),
  }));
  // Root-sheet local nets are written "/NAME"; drop the slash unless that would clash.
  const names = new Set(raw.map((n) => n.name));
  const nets = raw.map((n) => {
    const bare = n.name.slice(1);
    return n.name.startsWith('/') && bare && !bare.includes('/') && !names.has(bare) ? { ...n, name: bare } : n;
  });
  return { parts, nets };
}

const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Stable pseudo-UUID from a string (FNV-1a), so exports are reproducible. */
function tstamp(s: string): string {
  let h = '';
  for (let k = 0; k < 4; k++) {
    let x = 0x811c9dc5 ^ k;
    for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 0x01000193) >>> 0;
    h += x.toString(16).padStart(8, '0');
  }
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Write a KiCad netlist (s-expression "version E", as written by KiCad 6-9). */
export function exportKicadNet(netlist: Netlist, title: string): string {
  const L: string[] = [];
  L.push('(export (version "E")');
  L.push('  (design');
  L.push(`    (source ${q(`${title || 'copperleaf'}.kicad_sch`)})`);
  L.push(`    (date ${q(new Date().toISOString().replace('T', ' ').slice(0, 19))})`);
  L.push('    (tool "Copperleaf PCB")');
  L.push('    (sheet (number "1") (name "/") (tstamps "/")');
  L.push(`      (title_block (title ${q(title)}) (company "") (rev "") (date "") (source ${q(`${title || 'copperleaf'}.kicad_sch`)}))))`);
  L.push('  (components');
  for (const p of netlist.parts) {
    L.push(`    (comp (ref ${q(p.ref)})`);
    L.push(`      (value ${q(p.value)})`);
    if (p.footprint) L.push(`      (footprint ${q(p.footprint)})`);
    L.push(`      (libsource (lib "copperleaf") (part ${q(p.value || p.ref)}) (description ""))`);
    L.push('      (sheetpath (names "/") (tstamps "/"))');
    L.push(`      (tstamps ${q(tstamp(p.ref))}))`);
  }
  L.push('  )');
  L.push('  (nets');
  netlist.nets.forEach((n, i) => {
    L.push(`    (net (code ${q(String(i + 1))}) (name ${q(n.name)})`);
    for (const nd of n.nodes) L.push(`      (node (ref ${q(nd.ref)}) (pin ${q(nd.pin)}))`);
    L[L.length - 1] += ')';
  });
  L.push('  )');
  L.push(')');
  return L.join('\n') + '\n';
}
