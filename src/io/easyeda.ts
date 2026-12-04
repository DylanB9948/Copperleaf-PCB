// Import EasyEDA (Standard) / LCSC / JLCPCB part data: the JSON returned by the
// EasyEDA component API, e.g.
//   { "result": { "title", "dataStr": { "head": {...}, "shape": [...] },      <- schematic symbol
//                 "packageDetail": { "title", "dataStr": { "head", "shape" } } } } <- footprint
// The bare `dataStr` ({ head, shape }) or `packageDetail` objects, and JSON text, are accepted too.
//
// Units are 10 mil (x 0.254 = mm), Y points DOWN, and the origin is (head.x, head.y).
// Shapes are "~"-separated strings. Field layouts relied on (index 0 is the type):
//
// Footprint
//   PAD~shape~x~y~width~height~layer~net~number~holeRadius~points~rotation~id~holeLength~holePoints~plated~locked
//       shape ELLIPSE | RECT | OVAL | POLYGON; layer 1 top, 2 bottom, 11 multi-layer (through-hole);
//       holeRadius is a RADIUS; holeLength > 0 makes a slot; points = absolute outline "x y x y ..."
//   HOLE~x~y~radius~id~locked                       (non-plated hole; radius, not diameter)
//   TRACK~strokeWidth~layer~net~points~id~locked    (points "x1 y1 x2 y2 ...")
//   CIRCLE~cx~cy~r~strokeWidth~layer~id~locked
//   ARC~strokeWidth~layer~net~svgPath~helperDots~id~locked   (svgPath "M x y A rx ry rot large sweep x y")
//   RECT~x~y~width~height~strokeWidth~id~layer~locked        (x,y = top-left; see note in the code)
//   TEXT~type~x~y~strokeWidth~rotation~mirror~layer~...       (type "P" = reference designator)
//   Silkscreen graphics are taken from layer 3 (TopSilkLayer).
//
// Symbol
//   P~show~electric~number~x~y~rotation~id~locked^^dotX~dotY^^pinPath~color^^nameShow~x~y~rot~name~anchor...^^...
//       The first "^^" segment holds the pin number (field 3) and connection point (x, y);
//       segment 2 is the pin line as an SVG path ("M x y h -20" / "M x y v 20") from which
//       length and direction are taken; segment 3 field 4 is the pin name.
//   R~x~y~rx~ry~width~height~stroke~strokeWidth~style~fill~id~locked     (rectangle)
//   PL~points~stroke~strokeWidth~style~fill~id~locked                    (polyline)
//   PG~points~stroke~strokeWidth~style~fill~id~locked                    (polygon)
//   E~cx~cy~rx~ry~stroke~strokeWidth~style~fill~id~locked                (ellipse -> circle)
//   A~svgPath~helperDots~stroke~strokeWidth~style~fill~id~locked         (arc)
//   head.c_para: { pre: "U?", name, package, ... }
//
// UNCERTAIN (no official spec; taken from community documentation / easyeda2kicad and
// checked only against hand-made samples):
//   * pad `rotation` direction: treated as counter-clockwise on screen (as easyeda2kicad
//     does). For RECT pads with an outline the rotation is derived from the outline instead.
//   * slot orientation: EasyEDA stores only the slot length, so the slot is laid along the
//     pad's longer side (the same assumption easyeda2kicad makes).
//   * pin direction fallback when the pin path cannot be parsed: rotation 0 = body to the left.
import type { Footprint } from '../model/footprints';
import type { Graphic, PadDef, PadShape, Pt } from '../model/types';
import type { SymbolDef, SymGraphic, SymPin } from '../sch/types';

const U = 0.254; // mm per EasyEDA unit
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
const fnum = (s: string | undefined, d = 0) => (s !== undefined && s.trim() !== '' && !isNaN(+s) ? +s : d);

interface DataStr {
  head: Record<string, unknown> & { x?: string | number; y?: string | number; c_para?: Record<string, string> };
  shape: string[];
}

function asObj(json: unknown): Record<string, unknown> {
  const o = typeof json === 'string' ? JSON.parse(json) : json;
  if (!o || typeof o !== 'object') throw new Error('Not EasyEDA JSON');
  return o as Record<string, unknown>;
}

function asData(v: unknown): DataStr | null {
  const o = typeof v === 'string' ? JSON.parse(v) : v;
  if (o && typeof o === 'object' && Array.isArray((o as DataStr).shape)) return { ...(o as DataStr), head: (o as DataStr).head ?? {} };
  return null;
}

/** Locate the footprint ({ data, title }) in any of the accepted wrappers. */
function footprintData(json: unknown): { data: DataStr; title: string } {
  let o = asObj(json);
  if (o.result && typeof o.result === 'object') o = o.result as Record<string, unknown>;
  const pd = (o.packageDetail as Record<string, unknown> | undefined) ?? (o.dataStr && asData(o.dataStr) && isFootprint(asData(o.dataStr)!) ? o : undefined);
  if (pd) {
    const d = asData(pd.dataStr);
    if (d) return { data: d, title: String(pd.title ?? d.head.c_para?.package ?? '') };
  }
  const d = asData(o);
  if (d) return { data: d, title: String(o.title ?? d.head.c_para?.package ?? '') };
  throw new Error('No EasyEDA footprint found');
}

function symbolData(json: unknown): { data: DataStr; title: string; pkg: string } {
  let o = asObj(json);
  if (o.result && typeof o.result === 'object') o = o.result as Record<string, unknown>;
  const d = asData(o.dataStr) ?? asData(o);
  if (!d) throw new Error('No EasyEDA symbol found');
  const pd = o.packageDetail as Record<string, unknown> | undefined;
  return { data: d, title: String(o.title ?? d.head.c_para?.name ?? ''), pkg: pd?.title ? String(pd.title) : '' };
}

const isFootprint = (d: DataStr) => d.shape.some((s) => /^(PAD|HOLE|TRACK)~/.test(s));

const parsePts = (s: string): number[] => s.trim().split(/[\s,]+/).filter(Boolean).map(Number);

// ------------------------------------------------------------------ SVG arcs

/**
 * Centre form of an SVG elliptical-arc command (circular arcs only, rx used),
 * computed in Y-UP coordinates: a0 -> a1 counter-clockwise, a0 < a1.
 */
function svgArc(path: string, toMm: (x: number, y: number) => Pt): { x: number; y: number; r: number; a0: number; a1: number } | null {
  const m = /M\s*([-\d.e]+)[\s,]+([-\d.e]+)\s*A\s*([-\d.e]+)[\s,]+([-\d.e]+)[\s,]+([-\d.e]+)[\s,]+([01])[\s,]*([01])[\s,]*([-\d.e]+)[\s,]+([-\d.e]+)/i.exec(path);
  if (!m) return null;
  const p1 = toMm(+m[1], +m[2]);
  const p2 = toMm(+m[8], +m[9]);
  let r = +m[3] * U;
  const large = m[6] === '1';
  // SVG sweep=1 means "increasing angle" in EasyEDA's Y-down space, i.e. clockwise once Y points up.
  const sweepCCW = m[7] === '0';
  const dx = (p1.x - p2.x) / 2;
  const dy = (p1.y - p2.y) / 2;
  const d2 = dx * dx + dy * dy;
  if (d2 < 1e-12) return null;
  if (r * r < d2) r = Math.sqrt(d2);
  // Centre on the side that gives the requested sweep/large-arc combination.
  const k = Math.sqrt(Math.max(0, (r * r - d2) / d2)) * (large === sweepCCW ? -1 : 1);
  const cx = (p1.x + p2.x) / 2 + k * dy;
  const cy = (p1.y + p2.y) / 2 - k * dx;
  const ang = (p: Pt) => (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI;
  let a0 = ang(p1);
  let a1 = ang(p2);
  if (!sweepCCW) [a0, a1] = [a1, a0];
  while (a1 <= a0) a1 += 360;
  return { x: r4(cx), y: r4(cy), r: r4(r), a0: r4(a0), a1: r4(a1) };
}

// ------------------------------------------------------------------ footprint

/** Import an EasyEDA / LCSC footprint (see field layouts at the top of this file). */
export function importEasyedaFootprint(json: unknown): Footprint {
  const { data, title } = footprintData(json);
  const ox = fnum(String(data.head.x ?? 0));
  const oy = fnum(String(data.head.y ?? 0));
  const pt = (x: number, y: number): Pt => ({ x: r4((x - ox) * U), y: r4(-(y - oy) * U) });
  const pads: PadDef[] = [];
  const graphics: Graphic[] = [];
  let refPos: Pt | null = null;
  const SILK = '3';

  for (const raw of data.shape) {
    const f = raw.split('~');
    switch (f[0]) {
      case 'PAD': {
        const c = pt(fnum(f[2]), fnum(f[3]));
        let w = fnum(f[4]) * U;
        let h = fnum(f[5]) * U;
        const layer = f[6];
        const kind = (f[1] || 'RECT').toUpperCase();
        let rot = fnum(f[11]);
        const outline = parsePts(f[10] ?? '');
        let shape: PadShape = kind === 'ELLIPSE' ? (Math.abs(w - h) < 1e-6 ? 'round' : 'oval') : kind === 'OVAL' ? 'oval' : 'rect';
        if (kind === 'POLYGON' && outline.length >= 6) {
          // Arbitrary outline: use its bounding box.
          const xs = outline.filter((_, i) => i % 2 === 0);
          const ys = outline.filter((_, i) => i % 2 === 1);
          const a = pt(Math.min(...xs), Math.min(...ys));
          const b = pt(Math.max(...xs), Math.max(...ys));
          w = Math.abs(b.x - a.x);
          h = Math.abs(b.y - a.y);
          c.x = r4((a.x + b.x) / 2);
          c.y = r4((a.y + b.y) / 2);
          rot = 0;
          shape = 'rect';
        } else if (kind === 'RECT' && outline.length >= 8) {
          // The outline's first edge runs along the pad's local X axis.
          const p0 = pt(outline[0], outline[1]);
          const p1 = pt(outline[2], outline[3]);
          const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          if (len > 1e-6) {
            let a = (Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI;
            // Pick the edge direction matching the stated width.
            if (Math.abs(len - w) > Math.abs(len - h)) a += 90;
            rot = ((Math.round(a * 100) / 100) % 180 + 180) % 180;
          }
        }
        const holeR = fnum(f[9]) * U;
        const holeLen = fnum(f[13]) * U;
        const tht = layer === '11' || holeR > 0;
        const p: PadDef = { num: f[8] ?? '', x: c.x, y: c.y, shape, w: r4(w), h: r4(h), drill: tht ? r4(holeR * 2) : 0 };
        if (tht && holeLen > holeR * 2 + 1e-6) {
          // Slot along the pad's longer side (see UNCERTAIN note above).
          if (p.h > p.w) {
            [p.w, p.h] = [p.h, p.w];
            rot += 90;
          }
          p.slot = r4(holeLen);
        }
        if (tht && f[15] === 'N') p.plated = false;
        if (!tht) p.side = layer === '2' ? 'bottom' : 'top';
        rot = ((rot % 360) + 360) % 360;
        if (rot) p.rot = r4(rot);
        if (tht && p.drill === 0) p.drill = r4(Math.min(p.w, p.h) / 2);
        pads.push(p);
        break;
      }
      case 'HOLE': {
        const c = pt(fnum(f[1]), fnum(f[2]));
        const d = r4(fnum(f[3]) * 2 * U);
        pads.push({ num: '', x: c.x, y: c.y, shape: 'round', w: d, h: d, drill: d, plated: false });
        break;
      }
      case 'TRACK': {
        if (f[2] !== SILK) break;
        const v = parsePts(f[4] ?? '');
        const pts: Pt[] = [];
        for (let i = 0; i + 1 < v.length; i += 2) pts.push(pt(v[i], v[i + 1]));
        if (pts.length >= 2) graphics.push({ t: 'line', w: r4(Math.max(0.1, fnum(f[1]) * U)), pts });
        break;
      }
      case 'CIRCLE': {
        if (f[5] !== SILK) break;
        const c = pt(fnum(f[1]), fnum(f[2]));
        graphics.push({ t: 'circle', x: c.x, y: c.y, r: r4(fnum(f[3]) * U), w: r4(Math.max(0.1, fnum(f[4]) * U)) });
        break;
      }
      case 'ARC': {
        if (f[2] !== SILK) break;
        const a = svgArc(f[4] ?? '', pt);
        if (a) graphics.push({ t: 'arc', ...a, w: r4(Math.max(0.1, fnum(f[1]) * U)) });
        break;
      }
      case 'RECT': {
        // Two layouts are seen in the wild (UNCERTAIN): x~y~w~h~strokeWidth~id~layer~locked
        // (easyeda2kicad) and x~y~w~h~layer~id~locked (older docs).
        const layoutA = f[7] === SILK;
        if (!layoutA && !(f[5] === SILK && /^(|0|1)$/.test(f[7] ?? ''))) break;
        const a = pt(fnum(f[1]), fnum(f[2]));
        const b = pt(fnum(f[1]) + fnum(f[3]), fnum(f[2]) + fnum(f[4]));
        graphics.push({ t: 'line', w: r4(Math.max(0.1, (layoutA ? fnum(f[5]) : 0) * U)), pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a] });
        break;
      }
      case 'TEXT':
        if (f[1] === 'P' && f[7] === SILK) refPos = pt(fnum(f[2]), fnum(f[3]));
        break;
      default:
        break; // SOLIDREGION, SVGNODE (3D model), VIA, COPPERAREA, ...: ignored
    }
  }
  if (!pads.length) throw new Error('No pads found in EasyEDA footprint');
  const name = title || 'EasyEDA footprint';
  const pre = (data.head.c_para?.pre ?? '').replace(/\?$/, '');
  const prefix = pre || (/^(R|C|D|LED|U|Q|J|SW|Y|L|F|K|TP|H)/i.exec(name)?.[1]?.toUpperCase() ?? 'U');
  const top = Math.max(...pads.map((p) => p.y + p.h / 2), ...graphics.flatMap((g) => (g.t === 'line' ? g.pts.map((p) => p.y) : [g.y + g.r])));
  return {
    name,
    category: 'Imported (EasyEDA)',
    prefix: prefix === 'LED' ? 'D' : prefix,
    description: `Imported from EasyEDA${data.head.c_para?.package ? ` (${data.head.c_para.package})` : ''}`,
    pads,
    graphics,
    refPos: refPos ?? { x: 0, y: r4(top + 1) },
  };
}

// ------------------------------------------------------------------ symbol

/** Parse "M x y h d" / "M x y v d" / "M x y L x y" pin paths: start point and delta (EasyEDA units, Y down). */
function pinPath(path: string): { x: number; y: number; dx: number; dy: number } | null {
  const m = /M\s*([-\d.e]+)[\s,]+([-\d.e]+)\s*([hvlHVL])\s*([-\d.e]+)(?:[\s,]+([-\d.e]+))?/.exec(path);
  if (!m) return null;
  const x = +m[1];
  const y = +m[2];
  const c = m[3];
  const a = +m[4];
  const b = m[5] !== undefined ? +m[5] : 0;
  if (c === 'h') return { x, y, dx: a, dy: 0 };
  if (c === 'H') return { x, y, dx: a - x, dy: 0 };
  if (c === 'v') return { x, y, dx: 0, dy: a };
  if (c === 'V') return { x, y, dx: 0, dy: a - y };
  if (c === 'l') return { x, y, dx: a, dy: b };
  return { x, y, dx: a - x, dy: b - y };
}

/**
 * Import an EasyEDA / LCSC schematic symbol (see field layouts at the top of this file).
 * When the full API response is given, `footprint` is the name importEasyedaFootprint
 * gives the package in the same response; otherwise it is ''.
 */
export function importEasyedaSymbol(json: unknown): SymbolDef {
  const { data, title, pkg } = symbolData(json);
  const ox = fnum(String(data.head.x ?? 0));
  const oy = fnum(String(data.head.y ?? 0));
  const pt = (x: number, y: number): Pt => ({ x: r4((x - ox) * U), y: r4(-(y - oy) * U) });
  const pins: SymPin[] = [];
  const graphics: SymGraphic[] = [];
  const sw = (s: string | undefined) => {
    const w = fnum(s) * U;
    return w > 0.05 ? { w: r4(w) } : {};
  };
  const isFill = (s: string | undefined) => !!s && s !== 'none' && s !== 'transparent' && s !== '';

  for (const raw of data.shape) {
    if (raw.startsWith('P~')) {
      const seg = raw.split('^^').map((x) => x.split('~'));
      const s0 = seg[0];
      const at = { x: fnum(s0[4]), y: fnum(s0[5]) };
      const conn = pt(at.x, at.y);
      let dir = (180 + fnum(s0[6])) % 360;
      let len = 2.54;
      const pp = pinPath(seg[2]?.[0] ?? '');
      if (pp && Math.hypot(pp.dx, pp.dy) > 1e-6) {
        len = r4(Math.hypot(pp.dx, pp.dy) * U);
        // The path normally starts at the connection point; if it ends there, reverse it.
        const startsAtConn = Math.hypot(pp.x - at.x, pp.y - at.y) <= Math.hypot(pp.x + pp.dx - at.x, pp.y + pp.dy - at.y);
        const dx = startsAtConn ? pp.dx : -pp.dx;
        const dy = startsAtConn ? pp.dy : -pp.dy;
        dir = ((Math.round((Math.atan2(-dy, dx) * 180) / Math.PI / 90) * 90) % 360 + 360) % 360;
      }
      const name = seg[3]?.[4] ?? '';
      pins.push({ num: s0[3] || seg[4]?.[4] || '', name, x: conn.x, y: conn.y, dir, len });
      continue;
    }
    const f = raw.split('~');
    switch (f[0]) {
      case 'R': {
        const a = pt(fnum(f[1]), fnum(f[2]));
        const b = pt(fnum(f[1]) + fnum(f[5]), fnum(f[2]) + fnum(f[6]));
        graphics.push({ t: 'rect', x0: a.x, y0: b.y, x1: b.x, y1: a.y, ...sw(f[8]), ...(isFill(f[10]) && !/^#?fff/i.test(f[10]) ? { fill: true } : {}) });
        break;
      }
      case 'PL':
      case 'PG': {
        const v = parsePts(f[1]);
        const pts: Pt[] = [];
        for (let i = 0; i + 1 < v.length; i += 2) pts.push(pt(v[i], v[i + 1]));
        if (f[0] === 'PG' && pts.length > 2) pts.push(pts[0]);
        if (pts.length >= 2) graphics.push({ t: 'line', pts, ...sw(f[3]), ...(f[0] === 'PG' && isFill(f[5]) ? { fill: true } : {}) });
        break;
      }
      case 'E': {
        const c = pt(fnum(f[1]), fnum(f[2]));
        graphics.push({ t: 'circle', x: c.x, y: c.y, r: r4(((fnum(f[3]) + fnum(f[4])) / 2) * U), ...sw(f[6]), ...(isFill(f[8]) && !/^#?fff/i.test(f[8]) ? { fill: true } : {}) });
        break;
      }
      case 'A': {
        const a = svgArc(f[1], pt);
        if (a) graphics.push({ t: 'arc', ...a, ...sw(f[4]) });
        break;
      }
      default:
        break; // T (text), PT (paths), J (junction marks), ...: ignored
    }
  }
  const cp = data.head.c_para ?? {};
  const prefix = (cp.pre ?? 'U?').replace(/\?$/, '') || 'U';
  const ys = [...pins.map((p) => p.y), ...graphics.flatMap((g) => (g.t === 'rect' ? [g.y0, g.y1] : g.t === 'line' ? g.pts.map((p) => p.y) : g.t === 'text' ? [g.y] : [g.y - g.r, g.y + g.r]))];
  const top = ys.length ? Math.max(...ys) : 0;
  const bottom = ys.length ? Math.min(...ys) : 0;
  const name = cp.name || title || 'EasyEDA symbol';
  return {
    name,
    category: 'Imported (EasyEDA)',
    prefix,
    value: name,
    footprint: pkg, // name importEasyedaFootprint gives the package from the same API response
    description: cp.package ? `${name} (${cp.package})` : name,
    graphics,
    pins,
    showPinNames: pins.some((p) => p.name && p.name !== p.num),
    showPinNumbers: true,
    refPos: { x: 0, y: r4(top + 1.6) },
    valuePos: { x: 0, y: r4(bottom - 1.6) },
  };
}
