// Import KiCad footprint files (.kicad_mod) so users can reuse the huge range of
// footprints available in that format. KiCad uses a Y-down coordinate system,
// so Y values are negated.
import type { Footprint } from '../model/footprints';
import type { Graphic, PadDef, PadShape, Pt } from '../model/types';

type SExpr = string | SExpr[];

export function parseSExpr(src: string): SExpr {
  let i = 0;
  const ws = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const read = (): SExpr => {
    ws();
    if (src[i] === '(') {
      i++;
      const list: SExpr[] = [];
      for (;;) {
        ws();
        if (i >= src.length) throw new Error('Unexpected end of file');
        if (src[i] === ')') {
          i++;
          return list;
        }
        list.push(read());
      }
    }
    if (src[i] === '"') {
      i++;
      let s = '';
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\\') i++;
        s += src[i++];
      }
      i++;
      return s;
    }
    const start = i;
    while (i < src.length && !/[\s()]/.test(src[i])) i++;
    return src.slice(start, i);
  };
  return read();
}

const head = (e: SExpr) => (Array.isArray(e) ? e[0] : undefined);
const find = (e: SExpr[], key: string) => e.find((x) => head(x) === key) as SExpr[] | undefined;
const num = (v: SExpr | undefined, d = 0) => (typeof v === 'string' && v !== '' && !isNaN(+v) ? +v : d);

function layersOf(e: SExpr[]): string[] {
  const l = find(e, 'layer') ?? find(e, 'layers');
  return l ? (l.slice(1) as string[]) : [];
}

function pt(e: SExpr[] | undefined): Pt {
  return e ? { x: num(e[1]), y: -num(e[2]) } : { x: 0, y: 0 };
}

function isFrontSilk(e: SExpr[]): boolean {
  return layersOf(e).some((l) => l === 'F.SilkS' || l === 'F.Silkscreen');
}

function strokeWidth(e: SExpr[]): number {
  const s = find(e, 'stroke');
  const w = s ? find(s, 'width') : find(e, 'width');
  return Math.max(0.1, num(w?.[1], 0.12));
}

function arcFrom3(a: Pt, m: Pt, b: Pt): { x: number; y: number; r: number; a0: number; a1: number } | null {
  const d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y));
  if (Math.abs(d) < 1e-12) return null;
  const ux = ((a.x ** 2 + a.y ** 2) * (m.y - b.y) + (m.x ** 2 + m.y ** 2) * (b.y - a.y) + (b.x ** 2 + b.y ** 2) * (a.y - m.y)) / d;
  const uy = ((a.x ** 2 + a.y ** 2) * (b.x - m.x) + (m.x ** 2 + m.y ** 2) * (a.x - b.x) + (b.x ** 2 + b.y ** 2) * (m.x - a.x)) / d;
  const ang = (p: Pt) => (Math.atan2(p.y - uy, p.x - ux) * 180) / Math.PI;
  let a0 = ang(a);
  let am = ang(m);
  let a1 = ang(b);
  // Walk from a0 through am to a1.
  const norm = (v: number) => ((v % 360) + 360) % 360;
  am = norm(am - a0);
  a1 = norm(a1 - a0);
  if (am > a1) a1 -= 360;
  return { x: ux, y: uy, r: Math.hypot(a.x - ux, a.y - uy), a0, a1: a0 + a1 };
}

export function importKicadMod(src: string): Footprint {
  const root = parseSExpr(src);
  if (!Array.isArray(root) || (root[0] !== 'footprint' && root[0] !== 'module')) throw new Error('Not a KiCad footprint (.kicad_mod) file');
  const name = String(root[1]);
  const pads: PadDef[] = [];
  const graphics: Graphic[] = [];
  let refPos: Pt = { x: 0, y: 2 };
  let description = 'Imported from KiCad';

  for (const e of root.slice(2)) {
    if (!Array.isArray(e)) continue;
    const k = e[0];
    if (k === 'descr') description = String(e[1]);
    else if ((k === 'fp_text' && e[1] === 'reference') || (k === 'property' && e[1] === 'Reference')) refPos = pt(find(e, 'at'));
    else if (k === 'pad') {
      const kind = String(e[2]);
      const shapeK = String(e[3]);
      const at = find(e, 'at');
      const size = find(e, 'size');
      const drillE = find(e, 'drill');
      let drill = 0;
      let slotX = 0;
      let slotY = 0;
      if (drillE) {
        if (drillE[1] === 'oval') {
          slotX = num(drillE[2]);
          slotY = num(drillE[3], slotX);
          drill = Math.min(slotX, slotY);
        } else drill = num(drillE[1]);
      }
      const shape: PadShape = shapeK === 'circle' ? 'round' : shapeK === 'oval' ? 'oval' : 'rect';
      const layers = layersOf(e);
      const p: PadDef = {
        num: String(e[1]),
        x: num(at?.[1]),
        y: -num(at?.[2]),
        rot: num(at?.[3]),
        shape,
        w: num(size?.[1], 1),
        h: num(size?.[2], num(size?.[1], 1)),
        drill: kind === 'smd' || kind === 'connect' ? 0 : drill,
      };
      if (kind === 'np_thru_hole') p.plated = false;
      if (shapeK === 'roundrect') p.shape = 'roundrect';
      if (p.drill > 0 && Math.abs(slotX - slotY) > 1e-6) {
        // Our slots run along the pad's local X axis: turn vertical slots by 90 degrees.
        p.slot = Math.max(slotX, slotY);
        if (slotY > slotX) {
          p.rot = (p.rot ?? 0) + 90;
          [p.w, p.h] = [p.h, p.w];
        }
      }
      if (p.drill === 0) p.side = layers.some((l) => l.startsWith('B.')) && !layers.some((l) => l.startsWith('F.') || l.startsWith('*.')) ? 'bottom' : 'top';
      if (shape === 'round' && p.w !== p.h) p.shape = 'oval';
      pads.push(p);
    } else if ((k === 'fp_line' || k === 'fp_rect' || k === 'fp_circle' || k === 'fp_arc' || k === 'fp_poly') && isFrontSilk(e)) {
      const w = strokeWidth(e);
      if (k === 'fp_line') graphics.push({ t: 'line', w, pts: [pt(find(e, 'start')), pt(find(e, 'end'))] });
      else if (k === 'fp_rect') {
        const a = pt(find(e, 'start'));
        const b = pt(find(e, 'end'));
        graphics.push({ t: 'line', w, pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a] });
      } else if (k === 'fp_circle') {
        const c = pt(find(e, 'center'));
        const en = pt(find(e, 'end'));
        graphics.push({ t: 'circle', x: c.x, y: c.y, r: Math.hypot(en.x - c.x, en.y - c.y), w });
      } else if (k === 'fp_arc') {
        const mid = find(e, 'mid');
        if (mid) {
          const arc = arcFrom3(pt(find(e, 'start')), pt(mid), pt(find(e, 'end')));
          if (arc) graphics.push({ t: 'arc', ...arc, w });
        } else {
          // Legacy format: start = centre, end = arc start, angle (clockwise in KiCad's Y-down = CCW negated)
          const c = pt(find(e, 'start'));
          const s = pt(find(e, 'end'));
          const ang = -num(find(e, 'angle')?.[1]);
          const a0 = (Math.atan2(s.y - c.y, s.x - c.x) * 180) / Math.PI;
          graphics.push({ t: 'arc', x: c.x, y: c.y, r: Math.hypot(s.x - c.x, s.y - c.y), a0: Math.min(a0, a0 + ang), a1: Math.max(a0, a0 + ang), w });
        }
      } else if (k === 'fp_poly') {
        const ptsE = find(e, 'pts');
        const pts = (ptsE?.slice(1) ?? []).filter((x): x is SExpr[] => head(x) === 'xy').map((x) => pt(x));
        if (pts.length) graphics.push({ t: 'line', w, pts: [...pts, pts[0]] });
      }
    }
  }
  if (!pads.length) throw new Error('No pads found in footprint');
  const prefix = /^(R|C|D|LED|U|Q|J|SW|Y|L|F|K|TP|H)/i.exec(name)?.[1]?.toUpperCase() ?? 'U';
  return { name, category: 'Imported', prefix: prefix === 'LED' ? 'D' : prefix, description, pads, graphics, refPos };
}
