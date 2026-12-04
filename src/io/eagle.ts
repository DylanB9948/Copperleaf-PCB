// Import Autodesk/CadSoft Eagle 6+ XML libraries (.lbr) and schematics (.sch).
//
// Eagle coordinates are mm with Y up and angles counter-clockwise, like ours.
// A small dependency-free XML parser is used so this works the same in the
// browser, in Electron and under Node (tests).
import type { Footprint } from '../model/footprints';
import type { Graphic, PadDef, PadShape, Pt } from '../model/types';
import type { Schematic, SchItem, SchSymbol, SymbolDef, SymGraphic, SymPin } from '../sch/types';

// ------------------------------------------------------------------ tiny XML

export interface XEl {
  tag: string;
  attrs: Record<string, string>;
  children: XEl[];
  text: string;
}

const ENT: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1));
    return ENT[e] ?? m;
  });
}

/** Minimal XML parser: elements, attributes, text, comments, CDATA, PI and DOCTYPE. */
export function parseXml(src: string): XEl {
  const root: XEl = { tag: '#document', attrs: {}, children: [], text: '' };
  const stack: XEl[] = [root];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf('<', i);
    const top = stack[stack.length - 1];
    if (lt < 0) {
      top.text += decode(src.slice(i));
      break;
    }
    if (lt > i) top.text += decode(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) {
      const e = src.indexOf('-->', lt + 4);
      i = e < 0 ? n : e + 3;
    } else if (src.startsWith('<![CDATA[', lt)) {
      const e = src.indexOf(']]>', lt + 9);
      top.text += src.slice(lt + 9, e < 0 ? n : e);
      i = e < 0 ? n : e + 3;
    } else if (src.startsWith('<?', lt)) {
      const e = src.indexOf('?>', lt + 2);
      i = e < 0 ? n : e + 2;
    } else if (src.startsWith('<!', lt)) {
      // DOCTYPE, possibly with an internal subset [...]
      let j = lt + 2;
      let depth = 0;
      while (j < n && !(src[j] === '>' && depth === 0)) {
        if (src[j] === '[') depth++;
        else if (src[j] === ']') depth--;
        j++;
      }
      i = j + 1;
    } else if (src[lt + 1] === '/') {
      const e = src.indexOf('>', lt);
      const tag = src.slice(lt + 2, e).trim();
      // Pop to the matching element (tolerates sloppy nesting).
      for (let k = stack.length - 1; k > 0; k--)
        if (stack[k].tag === tag) {
          stack.length = k;
          break;
        }
      i = e + 1;
    } else {
      // Start tag: scan attributes, honouring quotes.
      let j = lt + 1;
      while (j < n && !/[\s/>]/.test(src[j])) j++;
      const el: XEl = { tag: src.slice(lt + 1, j), attrs: {}, children: [], text: '' };
      for (;;) {
        while (j < n && /\s/.test(src[j])) j++;
        if (src[j] === '>' || src[j] === '/' || j >= n) break;
        const ks = j;
        while (j < n && !/[\s=/>]/.test(src[j])) j++;
        const key = src.slice(ks, j);
        while (j < n && /\s/.test(src[j])) j++;
        let val = '';
        if (src[j] === '=') {
          j++;
          while (j < n && /\s/.test(src[j])) j++;
          const qc = src[j];
          if (qc === '"' || qc === "'") {
            const e = src.indexOf(qc, j + 1);
            val = src.slice(j + 1, e < 0 ? n : e);
            j = e < 0 ? n : e + 1;
          } else {
            const vs = j;
            while (j < n && !/[\s>]/.test(src[j])) j++;
            val = src.slice(vs, j);
          }
        }
        if (key) el.attrs[key] = decode(val);
      }
      const selfClose = src[j] === '/';
      const e = src.indexOf('>', j);
      i = e < 0 ? n : e + 1;
      top.children.push(el);
      if (!selfClose) stack.push(el);
    }
  }
  return root;
}

const kids = (e: XEl | undefined, tag: string) => (e ? e.children.filter((c) => c.tag === tag) : []);
const kid = (e: XEl | undefined, tag: string) => e?.children.find((c) => c.tag === tag);
const path = (e: XEl | undefined, ...tags: string[]) => tags.reduce<XEl | undefined>((x, t) => kid(x, t), e);
const nf = (e: XEl, k: string, d = 0) => {
  const v = e.attrs[k];
  return v !== undefined && v !== '' && !isNaN(+v) ? +v : d;
};
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
const stripHtml = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

/** Eagle rotation attribute: "R90", "MR180", "SMR270" ... */
export function eagleRot(s: string | undefined): { angle: number; mirror: boolean } {
  const m = /^S?(M?)S?R(-?\d+(?:\.\d+)?)$/.exec(s ?? '');
  return m ? { angle: ((+m[2] % 360) + 360) % 360, mirror: m[1] === 'M' } : { angle: 0, mirror: false };
}

function rotP(p: Pt, deg: number): Pt {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: r4(p.x * c - p.y * s), y: r4(p.x * s + p.y * c) };
}

/** Eagle wire with `curve` (degrees, CCW from start to end) -> arc. */
function curveArc(x1: number, y1: number, x2: number, y2: number, curve: number) {
  const th = (curve * Math.PI) / 180;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const chord = Math.hypot(dx, dy);
  const h = chord / 2 / Math.tan(th / 2);
  const cx = (x1 + x2) / 2 - (dy / chord) * h;
  const cy = (y1 + y2) / 2 + (dx / chord) * h;
  const r = Math.abs(chord / 2 / Math.sin(th / 2));
  let a0 = (Math.atan2(y1 - cy, x1 - cx) * 180) / Math.PI;
  let a1 = a0 + curve;
  if (curve < 0) [a0, a1] = [a1, a0];
  return { x: r4(cx), y: r4(cy), r: r4(r), a0: r4(a0), a1: r4(a1) };
}

// ------------------------------------------------------------------ packages

function eaglePad(e: XEl): PadDef {
  const drill = nf(e, 'drill', 0.8);
  // Eagle's default restring for pads: 25 % of the drill, 0.254 .. 0.508 mm.
  const ring = Math.min(0.508, Math.max(0.254, drill * 0.25));
  const d = nf(e, 'diameter', 0) || r4(drill + 2 * ring);
  const shape = e.attrs.shape ?? 'round';
  const rot = eagleRot(e.attrs.rot).angle;
  const p: PadDef = { num: e.attrs.name ?? '', x: nf(e, 'x'), y: nf(e, 'y'), shape: 'round', w: d, h: d, drill };
  if (shape === 'square') p.shape = 'rect';
  else if (shape === 'octagon') p.shape = 'octagon';
  else if (shape === 'long' || shape === 'offset') {
    // "offset" pads have the drill at one end of the oval; approximated as a centred oval.
    p.shape = 'oval';
    p.w = r4(2 * d);
  }
  if (rot) p.rot = rot;
  return p;
}

function eagleSmd(e: XEl): PadDef {
  const w = nf(e, 'dx', 1);
  const h = nf(e, 'dy', 1);
  const round = nf(e, 'roundness', 0);
  const r = eagleRot(e.attrs.rot);
  let shape: PadShape = 'rect';
  if (round >= 100) shape = Math.abs(w - h) < 1e-6 ? 'round' : 'oval';
  else if (round > 0) shape = 'roundrect';
  const bottom = (e.attrs.layer === '16') !== r.mirror;
  const p: PadDef = { num: e.attrs.name ?? '', x: nf(e, 'x'), y: nf(e, 'y'), shape, w, h, drill: 0, side: bottom ? 'bottom' : 'top' };
  if (r.angle) p.rot = r.angle;
  return p;
}

/** Silk graphics from wires/circles/rectangles/polygons on one layer. */
function pkgGraphics(pkg: XEl, layer: string): Graphic[] {
  const out: Graphic[] = [];
  for (const e of pkg.children) {
    if (e.attrs.layer !== layer) continue;
    const w = Math.max(0.1, nf(e, 'width', 0.15));
    if (e.tag === 'wire') {
      const curve = nf(e, 'curve', 0);
      const [x1, y1, x2, y2] = [nf(e, 'x1'), nf(e, 'y1'), nf(e, 'x2'), nf(e, 'y2')];
      if (curve) out.push({ t: 'arc', ...curveArc(x1, y1, x2, y2, curve), w });
      else out.push({ t: 'line', w, pts: [{ x: x1, y: y1 }, { x: x2, y: y2 }] });
    } else if (e.tag === 'circle') {
      const r = nf(e, 'radius');
      // width 0 = filled disc: draw it as a ring as wide as the radius.
      if (nf(e, 'width', 0) === 0) out.push({ t: 'circle', x: nf(e, 'x'), y: nf(e, 'y'), r: r4(r / 2), w: r4(r) });
      else out.push({ t: 'circle', x: nf(e, 'x'), y: nf(e, 'y'), r, w });
    } else if (e.tag === 'rectangle') {
      out.push({ t: 'line', w: 0.1, pts: rectPts(e) });
    } else if (e.tag === 'polygon') {
      const pts = kids(e, 'vertex').map((v) => ({ x: nf(v, 'x'), y: nf(v, 'y') }));
      if (pts.length > 1) out.push({ t: 'line', w, pts: [...pts, pts[0]] });
    }
  }
  return out;
}

function rectPts(e: XEl): Pt[] {
  const [x1, y1, x2, y2] = [nf(e, 'x1'), nf(e, 'y1'), nf(e, 'x2'), nf(e, 'y2')];
  const c = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
  const rot = eagleRot(e.attrs.rot).angle;
  const pts = [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
    { x: x1, y: y1 },
  ];
  return rot ? pts.map((p) => { const q = rotP({ x: p.x - c.x, y: p.y - c.y }, rot); return { x: r4(q.x + c.x), y: r4(q.y + c.y) }; }) : pts;
}

function guessPrefix(name: string): string {
  const p = /^(R|C|D|LED|U|Q|J|SW|Y|L|F|K|TP|H)/i.exec(name)?.[1]?.toUpperCase() ?? 'U';
  return p === 'LED' ? 'D' : p;
}

/** Convert one Eagle <package> to a footprint, or null if it has no pads. */
function eaglePackage(pkg: XEl, name: string): Footprint | null {
  const pads: PadDef[] = [];
  for (const e of pkg.children) {
    if (e.tag === 'pad') pads.push(eaglePad(e));
    else if (e.tag === 'smd') pads.push(eagleSmd(e));
    else if (e.tag === 'hole') {
      const d = nf(e, 'drill', 1);
      pads.push({ num: '', x: nf(e, 'x'), y: nf(e, 'y'), shape: 'round', w: d, h: d, drill: d, plated: false });
    }
  }
  if (!pads.length) return null;
  const nameText = pkg.children.find((e) => e.tag === 'text' && /^>NAME/i.test(e.text.trim()));
  const desc = stripHtml(kid(pkg, 'description')?.text ?? '');
  return {
    name,
    category: 'Imported (Eagle)',
    prefix: guessPrefix(pkg.attrs.name ?? name),
    description: desc || 'Imported from Eagle',
    pads,
    graphics: pkgGraphics(pkg, '21'),
    refPos: nameText ? { x: nf(nameText, 'x'), y: nf(nameText, 'y') } : { x: 0, y: 2 },
  };
}

// ------------------------------------------------------------------ symbols

const PIN_LEN: Record<string, number> = { point: 0, short: 2.54, middle: 5.08, long: 7.62 };

interface ESymbol {
  graphics: SymGraphic[];
  pins: { name: string; x: number; y: number; dir: number; len: number; direction: string; visible: string }[];
  refPos?: Pt;
  valuePos?: Pt;
}

function eagleSymbol(sym: XEl): ESymbol {
  const out: ESymbol = { graphics: [], pins: [] };
  for (const e of sym.children) {
    const layer = e.attrs.layer;
    if (e.tag === 'pin') {
      out.pins.push({
        name: e.attrs.name ?? '',
        x: nf(e, 'x'),
        y: nf(e, 'y'),
        dir: eagleRot(e.attrs.rot).angle,
        len: PIN_LEN[e.attrs.length ?? 'long'] ?? 7.62,
        direction: e.attrs.direction ?? 'io',
        visible: e.attrs.visible ?? 'both',
      });
    } else if (e.tag === 'text') {
      const t = e.text.trim();
      const at = { x: nf(e, 'x'), y: nf(e, 'y') };
      if (/^>NAME/i.test(t)) out.refPos = at;
      else if (/^>VALUE/i.test(t)) out.valuePos = at;
      else if (layer === '94' && t && !t.startsWith('>')) out.graphics.push({ t: 'text', x: at.x, y: at.y, text: t, size: nf(e, 'size', 1.778) });
    } else if (layer === '94') {
      const w = nf(e, 'width', 0) > 0 ? nf(e, 'width') : undefined;
      if (e.tag === 'wire') {
        const curve = nf(e, 'curve', 0);
        const [x1, y1, x2, y2] = [nf(e, 'x1'), nf(e, 'y1'), nf(e, 'x2'), nf(e, 'y2')];
        out.graphics.push(curve ? { t: 'arc', ...curveArc(x1, y1, x2, y2, curve), w } : { t: 'line', pts: [{ x: x1, y: y1 }, { x: x2, y: y2 }], w });
      } else if (e.tag === 'circle') {
        out.graphics.push({ t: 'circle', x: nf(e, 'x'), y: nf(e, 'y'), r: nf(e, 'radius'), w, fill: nf(e, 'width', 0) === 0 });
      } else if (e.tag === 'rectangle') {
        const pts = rectPts(e);
        out.graphics.push({ t: 'rect', x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)), fill: true });
      } else if (e.tag === 'polygon') {
        const pts = kids(e, 'vertex').map((v) => ({ x: nf(v, 'x'), y: nf(v, 'y') }));
        if (pts.length > 1) out.graphics.push({ t: 'line', pts: [...pts, pts[0]], w, fill: true });
      }
    }
  }
  for (const g of out.graphics) if ((g as { w?: number }).w === undefined) delete (g as { w?: number }).w;
  return out;
}

// ------------------------------------------------------------------ libraries

interface ELib {
  name: string;
  packages: Map<string, XEl>;
  symbols: Map<string, XEl>;
  devicesets: Map<string, XEl>;
}

function readLib(lib: XEl, name: string): ELib {
  const map = (tag: string, item: string) => new Map(kids(kid(lib, tag), item).map((e) => [e.attrs.name ?? '', e] as const));
  return { name, packages: map('packages', 'package'), symbols: map('symbols', 'symbol'), devicesets: map('devicesets', 'deviceset') };
}

/** Footprints are created on demand and given unique names across libraries. */
class PackageSet {
  footprints: Footprint[] = [];
  private byKey = new Map<string, string>();
  private used: Set<string>;
  constructor(reserved: Iterable<string> = []) {
    this.used = new Set(reserved);
  }
  get(lib: ELib, pkgName: string): string {
    const key = `${lib.name}\u0000${pkgName}`;
    if (this.byKey.has(key)) return this.byKey.get(key)!;
    const pkg = lib.packages.get(pkgName);
    let name = '';
    if (pkg) {
      name = this.used.has(pkgName) ? `${pkgName} (${lib.name || 'Eagle'})` : pkgName;
      for (let k = 2; this.used.has(name); k++) name = `${pkgName} (${lib.name || 'Eagle'} ${k})`;
      const fp = eaglePackage(pkg, name);
      if (fp) {
        this.used.add(name);
        this.footprints.push(fp);
      } else name = '';
    }
    this.byKey.set(key, name);
    return name;
  }
}

const cleanPinName = (s: string) => s.replace(/@\d+$/, '');

/** Build the SymbolDef for one gate of one device of a deviceset. */
function gateDef(lib: ELib, ds: XEl, dev: XEl, gate: XEl, fpName: string, extraHidden: SymPin[] = []): SymbolDef | null {
  const symEl = lib.symbols.get(gate.attrs.symbol ?? '');
  if (!symEl) return null;
  const es = eagleSymbol(symEl);
  const gname = gate.attrs.name ?? '';
  // pin -> pads (a pin may connect to several pads: "1 2 3")
  const pads = new Map<string, string[]>();
  for (const c of kids(kid(dev, 'connects'), 'connect')) if (c.attrs.gate === gname) pads.set(c.attrs.pin ?? '', (c.attrs.pad ?? '').split(/\s+/).filter(Boolean));
  const pins: SymPin[] = [];
  for (const p of es.pins) {
    const nums = pads.get(p.name) ?? [];
    const base = { name: cleanPinName(p.name), x: p.x, y: p.y, dir: p.dir, len: p.len };
    if (!nums.length) pins.push({ num: cleanPinName(p.name), ...base });
    for (const n of nums) pins.push({ num: n, ...base });
  }
  pins.push(...extraHidden);
  const tech = kids(kid(dev, 'technologies'), 'technology')[0]?.attrs.name ?? '';
  const dsName = (ds.attrs.name ?? '').replace('*', tech).replace('?', '');
  const full = dsName + (dev.attrs.name ?? '');
  const gates = kids(kid(ds, 'gates'), 'gate');
  const power = !dev.attrs.package && es.pins.length > 0 && es.pins.every((p) => p.direction === 'sup');
  return {
    name: gates.length > 1 ? `${full} (${gname})` : full,
    category: 'Imported (Eagle)',
    prefix: power ? '#PWR' : ds.attrs.prefix || 'U',
    value: power ? cleanPinName(es.pins[0].name) : full,
    footprint: fpName,
    description: stripHtml(kid(ds, 'description')?.text ?? ''),
    graphics: es.graphics,
    pins,
    ...(power ? { power: true } : {}),
    showPinNames: !power && es.pins.some((p) => p.visible === 'pin' || p.visible === 'both'),
    showPinNumbers: !power && !!dev.attrs.package && es.pins.some((p) => p.visible === 'pad' || p.visible === 'both'),
    refPos: es.refPos ?? { x: 0, y: 2.54 },
    valuePos: es.valuePos ?? { x: 0, y: -2.54 },
  };
}

/** Import an Eagle library (.lbr): every package as a footprint, every device (and gate) as a symbol. */
export function importEagleLbr(text: string): { footprints: Footprint[]; symbols: SymbolDef[] } {
  const doc = parseXml(text);
  const libEl = path(doc, 'eagle', 'drawing', 'library');
  if (!libEl) throw new Error('Not an Eagle library (.lbr) file');
  const lib = readLib(libEl, libEl.attrs.name ?? 'lbr');
  const pk = new PackageSet();
  for (const name of lib.packages.keys()) pk.get(lib, name);
  const symbols: SymbolDef[] = [];
  for (const ds of lib.devicesets.values())
    for (const dev of kids(kid(ds, 'devices'), 'device')) {
      const fp = dev.attrs.package ? pk.get(lib, dev.attrs.package) : '';
      for (const gate of kids(kid(ds, 'gates'), 'gate')) {
        const d = gateDef(lib, ds, dev, gate, fp);
        if (d && d.pins.length) symbols.push(d); // pinless symbols are drawing frames
      }
    }
  return { footprints: pk.footprints, symbols };
}

/**
 * Eagle instance rotation -> our (rot, mirror). Eagle mirrors the symbol about
 * the Y axis (x -> -x) *after* rotating it ("MR90" = mirror(R90(p))), so with
 * mirrorH·R(a) = R(-a)·mirrorH the equivalent is rot = -a, mirror = true.
 * (Verified against real Eagle schematics: pinrefs land on wire ends.)
 */
export function eagleOrientation(rot: string | undefined): { rot: number; mirror: boolean } {
  const r = eagleRot(rot);
  return r.mirror ? { rot: (360 - r.angle) % 360, mirror: true } : { rot: r.angle, mirror: false };
}

/**
 * Import an Eagle schematic (.sch) using its embedded libraries. Returns the
 * packages used as footprints (each symbol's footprint is set to its package
 * name). Multiple sheets are placed side by side.
 */
export function importEagleSch(text: string, library: readonly { name: string }[] = []): { schematic: Schematic; footprints: Footprint[]; warnings: string[] } {
  const doc = parseXml(text);
  const sch = path(doc, 'eagle', 'drawing', 'schematic');
  if (!sch) throw new Error('Not an Eagle schematic (.sch) file');
  const warnings: string[] = [];
  const libs = new Map<string, ELib>();
  for (const l of kids(kid(sch, 'libraries'), 'library')) {
    const nm = l.attrs.name ?? '';
    libs.set(`${nm}\u0000${l.attrs.urn ?? ''}`, readLib(l, nm));
    if (!libs.has(`${nm}\u0000`)) libs.set(`${nm}\u0000`, libs.get(`${nm}\u0000${l.attrs.urn ?? ''}`)!);
  }
  // Footprints come from the schematic's own packages; names already in the user's library are avoided.
  const pk = new PackageSet(library.map((f) => f.name));
  interface PartInfo {
    lib: ELib;
    ds: XEl;
    dev: XEl;
    name: string;
    value: string;
    fp: string;
  }
  const parts = new Map<string, PartInfo>();
  for (const p of kids(kid(sch, 'parts'), 'part')) {
    const lib = libs.get(`${p.attrs.library}\u0000${p.attrs.library_urn ?? ''}`) ?? libs.get(`${p.attrs.library}\u0000`);
    const ds = lib?.devicesets.get(p.attrs.deviceset ?? '');
    const dev = kids(kid(ds, 'devices'), 'device').find((d) => (d.attrs.name ?? '') === (p.attrs.device ?? ''));
    if (!lib || !ds || !dev) {
      warnings.push(`Part ${p.attrs.name}: device ${p.attrs.deviceset}${p.attrs.device ?? ''} not found in the embedded libraries; skipped`);
      continue;
    }
    const fp = dev.attrs.package ? pk.get(lib, dev.attrs.package) : '';
    const tech = p.attrs.technology ?? kids(kid(dev, 'technologies'), 'technology')[0]?.attrs.name ?? '';
    const defValue = (ds.attrs.name ?? '').replace('*', tech).replace('?', '') + (dev.attrs.name ?? '');
    parts.set(p.attrs.name ?? '', { lib, ds, dev, name: p.attrs.name ?? '', value: p.attrs.value ?? defValue, fp });
  }

  let n = 0;
  const id = () => `k${++n}`;
  const items: SchItem[] = [];
  let offsetX = 0;
  const sheets = kids(kid(sch, 'sheets'), 'sheet');
  if (sheets.length > 1) warnings.push(`The schematic has ${sheets.length} sheets; they were placed side by side`);
  // Which gates of each part are placed anywhere (unplaced "request" gates add hidden power pins).
  const placed = new Set<string>();
  for (const sh of sheets) for (const inst of kids(kid(sh, 'instances'), 'instance')) placed.add(`${inst.attrs.part}\u0000${inst.attrs.gate}`);
  const hiddenDone = new Set<string>();

  let prevMax = -Infinity;
  for (const sh of sheets) {
    const sheetItems: SchItem[] = [];
    // Horizontal extent of this sheet, to place it to the right of the previous one.
    const xs = [...kids(kid(sh, 'instances'), 'instance').map((e) => nf(e, 'x')), ...kids(kid(sh, 'nets'), 'net').flatMap((ne) => kids(ne, 'segment').flatMap((sg) => kids(sg, 'wire').flatMap((w) => [nf(w, 'x1'), nf(w, 'x2')])))];
    if (!xs.length) continue;
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    offsetX = prevMax === -Infinity ? 0 : Math.ceil((prevMax + 50.8 - minX) / 2.54) * 2.54;
    prevMax = maxX + offsetX;
    for (const inst of kids(kid(sh, 'instances'), 'instance')) {
      const part = parts.get(inst.attrs.part ?? '');
      if (!part) continue;
      const gate = kids(kid(part.ds, 'gates'), 'gate').find((g) => g.attrs.name === inst.attrs.gate);
      if (!gate) continue;
      // Hidden supply pins of unplaced "request" gates (e.g. a 7400's VCC/GND) ride on the first placed gate.
      const extra: SymPin[] = [];
      if (!hiddenDone.has(part.name)) {
        hiddenDone.add(part.name);
        for (const g of kids(kid(part.ds, 'gates'), 'gate')) {
          if (placed.has(`${part.name}\u0000${g.attrs.name}`) || g.attrs.addlevel !== 'request') continue;
          const hd = gateDef(part.lib, part.ds, part.dev, g, part.fp);
          for (const p of hd?.pins ?? []) extra.push({ ...p, len: 0, dir: 0, hidden: true });
        }
      }
      const def = gateDef(part.lib, part.ds, part.dev, gate, part.fp, extra);
      if (!def || !def.pins.length) continue; // frames, logos
      if (extra.length) {
        // Park hidden pins inside the body, off-grid so no wire touches them; one spot per net name.
        const vis = def.pins.filter((p) => !p.hidden);
        const cx = vis.reduce((a, p) => a + p.x, 0) / Math.max(1, vis.length);
        const cy = vis.reduce((a, p) => a + p.y, 0) / Math.max(1, vis.length);
        const names = [...new Set(extra.map((p) => p.name))];
        for (const p of extra) {
          p.x = r4(cx + 0.254 * names.indexOf(p.name));
          p.y = r4(cy + 0.127);
        }
      }
      const o = eagleOrientation(inst.attrs.rot);
      const x = nf(inst, 'x') + offsetX;
      const sym: SchSymbol = { type: 'symbol', id: id(), def, ref: def.power ? `#${part.name}` : part.name, value: def.power ? def.value : part.value, footprint: part.fp, x, y: nf(inst, 'y'), rot: o.rot, mirror: o.mirror };
      sheetItems.push(sym);
    }
    for (const net of kids(kid(sh, 'nets'), 'net')) {
      const name = net.attrs.name ?? '';
      const segs = kids(net, 'segment');
      const auto = /^N\$\d+$/.test(name);
      for (const seg of segs) {
        const wires = kids(seg, 'wire').map((w) => ({ x1: nf(w, 'x1') + offsetX, y1: nf(w, 'y1'), x2: nf(w, 'x2') + offsetX, y2: nf(w, 'y2') }));
        for (const w of wires) {
          sheetItems.push({ type: 'wire', id: id(), pts: [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }] });
        }
        // Eagle joins segments (and sheets) by net name; we join them with labels.
        // Named nets always get a label so the name survives; auto names (N$1) only when split.
        if (!wires.length || (auto && segs.length === 1 && sheets.length === 1)) continue;
        const lab = kids(seg, 'label')[0];
        let at = { x: wires[0].x1, y: wires[0].y1 };
        if (lab) {
          // Put the label on the wire end nearest to where Eagle drew it.
          const lp = { x: nf(lab, 'x') + offsetX, y: nf(lab, 'y') };
          let best = Infinity;
          for (const w of wires)
            for (const p of [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]) {
              const d = Math.hypot(p.x - lp.x, p.y - lp.y);
              if (d < best) {
                best = d;
                at = p;
              }
            }
        }
        sheetItems.push({ type: 'label', id: id(), x: at.x, y: at.y, text: name, rot: lab ? eagleRot(lab.attrs.rot).angle : 0 });
      }
    }
    for (const t of kids(kid(sh, 'plain'), 'text')) {
      if (t.attrs.layer !== '91' && t.attrs.layer !== '94' && t.attrs.layer !== '97') continue;
      const x = nf(t, 'x') + offsetX;
      sheetItems.push({ type: 'stext', id: id(), x, y: nf(t, 'y'), text: t.text.trim(), size: nf(t, 'size', 1.778) });
    }
    items.push(...sheetItems);
  }
  const title = (sch.attrs.name ?? '') || '';
  return { schematic: { items, title }, footprints: pk.footprints, warnings };
}
