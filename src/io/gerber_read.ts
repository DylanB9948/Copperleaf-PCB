// A compact Gerber (RS-274X) and Excellon reader used by the built-in preview.
// It reads the actual exported files, so the preview shows exactly what a
// manufacturer will receive. Supports the commonly used subset: FS/MO,
// C/R/O/P apertures (simple macros fall back to circles), D01/D02/D03,
// linear and circular interpolation, regions and dark/clear polarity.
import type { Pt } from '../model/types';

export type GOp =
  | { k: 'flash'; ap: Aperture; x: number; y: number; clear: boolean }
  | { k: 'stroke'; ap: Aperture; path: Pt[]; clear: boolean }
  | { k: 'region'; path: Pt[]; clear: boolean };

export interface Aperture {
  t: 'C' | 'R' | 'O' | 'P';
  p: number[]; // mm
}

export interface GerberLayer {
  ops: GOp[];
  fileFunction: string;
}

function arcPoints(a: Pt, b: Pt, c: Pt, cw: boolean): Pt[] {
  const r = Math.hypot(a.x - c.x, a.y - c.y);
  let a0 = Math.atan2(a.y - c.y, a.x - c.x);
  let a1 = Math.atan2(b.y - c.y, b.x - c.x);
  if (cw) {
    if (a1 >= a0 - 1e-9) a1 -= 2 * Math.PI;
  } else if (a1 <= a0 + 1e-9) a1 += 2 * Math.PI;
  if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-9) a1 = a0 + (cw ? -2 : 2) * Math.PI; // full circle
  const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 24)));
  const out: Pt[] = [];
  for (let i = 1; i <= n; i++) {
    const t = a0 + ((a1 - a0) * i) / n;
    out.push({ x: c.x + Math.cos(t) * r, y: c.y + Math.sin(t) * r });
  }
  return out;
}

export function parseGerber(text: string): GerberLayer {
  const ops: GOp[] = [];
  const aps = new Map<number, Aperture>();
  let intD = 6;
  let unit = 1; // mm per file unit
  let x = 0;
  let y = 0;
  let cur: Aperture | null = null;
  let interp: 'G01' | 'G02' | 'G03' = 'G01';
  let clear = false;
  let region: Pt[] | null = null;
  let stroke: Pt[] | null = null;
  let fileFunction = '';
  const flushStroke = () => {
    if (stroke && stroke.length > 1 && cur) ops.push({ k: 'stroke', ap: cur, path: stroke, clear });
    stroke = null;
  };
  const flushRegion = () => {
    if (region && region.length > 2) ops.push({ k: 'region', path: region, clear });
    region = null;
  };
  const num = (s: string) => {
    if (s.includes('.')) return parseFloat(s) * unit;
    return (parseInt(s, 10) / 10 ** intD) * unit;
  };

  // Split into extended (%...%) blocks and ordinary '*'-terminated words.
  const tokens: string[] = [];
  const re = /%([^%]*)%|([^%*]*)\*/g;
  let m: RegExpExecArray | null;
  const src = text.replace(/\r?\n/g, '');
  while ((m = re.exec(src))) {
    if (m[1] !== undefined) {
      for (const part of m[1].split('*')) if (part.trim()) tokens.push('%' + part.trim());
    } else if (m[2] !== undefined && m[2].trim()) tokens.push(m[2].trim());
  }

  for (const tok of tokens) {
    if (tok.startsWith('%')) {
      const t = tok.slice(1);
      if (t.startsWith('FS')) {
        const fm = /X(\d)(\d)/.exec(t);
        if (fm) intD = +fm[2];
      } else if (t === 'MOMM') unit = 1;
      else if (t === 'MOIN') unit = 25.4;
      else if (t.startsWith('ADD')) {
        const am = /^ADD(\d+)([A-Za-z_][\w.$]*),?(.*)$/.exec(t);
        if (am) {
          const type = am[2];
          const params = am[3] ? am[3].split('X').map((v) => parseFloat(v) * unit) : [];
          if (type === 'C' || type === 'R' || type === 'O' || type === 'P') {
            if (type === 'P') params[1] = params[1] / unit; // vertex count is unitless
            if (type === 'P' && params[2] !== undefined) params[2] = params[2] / unit; // rotation
            aps.set(+am[1], { t: type, p: params });
          } else aps.set(+am[1], { t: 'C', p: [params[0] || 0.2] }); // macro: approximate
        }
      } else if (t === 'LPD' || t === 'LPC') {
        flushStroke();
        clear = t === 'LPC';
      } else if (t.startsWith('TF.FileFunction')) fileFunction = t.slice(16);
      continue;
    }
    let w = tok;
    if (/^G0?4/.test(w) || w.startsWith('M02') || w.startsWith('M00')) continue;
    const g = /^G0?(1|2|3|36|37|74|75)(?!\d)/.exec(w);
    if (g) {
      const code = +g[1];
      if (code === 1) interp = 'G01';
      else if (code === 2) interp = 'G02';
      else if (code === 3) interp = 'G03';
      else if (code === 36) {
        flushStroke();
        region = [];
      } else if (code === 37) flushRegion();
      w = w.slice(g[0].length);
      if (!w) continue;
    }
    const dsel = /^D(\d+)$/.exec(w);
    if (dsel && +dsel[1] >= 10) {
      flushStroke();
      cur = aps.get(+dsel[1]) ?? null;
      continue;
    }
    const cm = /^(?:X([+-]?[\d.]+))?(?:Y([+-]?[\d.]+))?(?:I([+-]?[\d.]+))?(?:J([+-]?[\d.]+))?D0?([123])$/.exec(w);
    if (!cm) continue;
    const nx = cm[1] !== undefined ? num(cm[1]) : x;
    const ny = cm[2] !== undefined ? num(cm[2]) : y;
    const ii = cm[3] !== undefined ? num(cm[3]) : 0;
    const jj = cm[4] !== undefined ? num(cm[4]) : 0;
    const d = +cm[5];
    if (d === 2) {
      flushStroke();
      if (region) {
        if (region.length > 2) {
          // a D02 inside a region starts a new contour
          flushRegion();
          region = [];
        }
        region = [{ x: nx, y: ny }];
      }
    } else if (d === 1) {
      const pts = interp === 'G01' ? [{ x: nx, y: ny }] : arcPoints({ x, y }, { x: nx, y: ny }, { x: x + ii, y: y + jj }, interp === 'G02');
      if (region) {
        if (!region.length) region.push({ x, y });
        region.push(...pts);
      } else {
        if (!stroke) stroke = [{ x, y }];
        stroke.push(...pts);
      }
    } else if (d === 3) {
      flushStroke();
      if (cur) ops.push({ k: 'flash', ap: cur, x: nx, y: ny, clear });
    }
    x = nx;
    y = ny;
  }
  flushStroke();
  flushRegion();
  return { ops, fileFunction };
}

export interface ExHole {
  x: number;
  y: number;
  d: number;
  slot?: { a: Pt; b: Pt };
}

export function parseExcellon(text: string): ExHole[] {
  const tools = new Map<number, number>();
  let unit = 1;
  let cur = 0;
  let inHeader = true;
  const holes: ExHole[] = [];
  const num = (s: string) => (s.includes('.') ? parseFloat(s) * unit : (parseInt(s, 10) / (unit === 1 ? 1000 : 10000)) * unit);
  let lx = 0;
  let ly = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';')) continue;
    if (/^(METRIC|M71)/.test(line)) unit = 1;
    if (/^(INCH|M72)/.test(line)) unit = 25.4;
    if (line === '%' || line === 'M95') inHeader = false;
    const tdef = /^T(\d+).*?C([\d.]+)/.exec(line);
    if (tdef) {
      tools.set(+tdef[1], parseFloat(tdef[2]) * unit);
      if (inHeader) continue;
    }
    const tsel = /^T(\d+)$/.exec(line);
    if (tsel) {
      cur = +tsel[1];
      continue;
    }
    const slot = /^X([+-]?[\d.]+)Y([+-]?[\d.]+)G85X([+-]?[\d.]+)Y([+-]?[\d.]+)/.exec(line);
    if (slot) {
      const a = { x: num(slot[1]), y: num(slot[2]) };
      const b = { x: num(slot[3]), y: num(slot[4]) };
      holes.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: tools.get(cur) ?? 0.8, slot: { a, b } });
      continue;
    }
    const c = /^(?:X([+-]?[\d.]+))?(?:Y([+-]?[\d.]+))?$/.exec(line);
    if (c && (c[1] || c[2]) && cur) {
      lx = c[1] ? num(c[1]) : lx;
      ly = c[2] ? num(c[2]) : ly;
      holes.push({ x: lx, y: ly, d: tools.get(cur) ?? 0.8 });
    }
  }
  return holes;
}

export type LayerRole = 'copperTop' | 'copperBottom' | 'copperInner' | 'maskTop' | 'maskBottom' | 'silkTop' | 'silkBottom' | 'pasteTop' | 'pasteBottom' | 'outline' | 'drill' | 'unknown';

/** Work out what a manufacturing file is from its X2 attribute or file name. */
export function identifyLayer(name: string, text: string): LayerRole {
  const ff = /%TF\.FileFunction,([^*%]*)/.exec(text)?.[1] ?? '';
  if (ff) {
    if (ff.startsWith('Copper')) return /Top/.test(ff) ? 'copperTop' : /Bot/.test(ff) ? 'copperBottom' : 'copperInner';
    if (ff.startsWith('Soldermask')) return /Top/.test(ff) ? 'maskTop' : 'maskBottom';
    if (ff.startsWith('Legend')) return /Top/.test(ff) ? 'silkTop' : 'silkBottom';
    if (ff.startsWith('Paste')) return /Top/.test(ff) ? 'pasteTop' : 'pasteBottom';
    if (ff.startsWith('Profile')) return 'outline';
  }
  const n = name.toLowerCase();
  const ext = n.split('.').pop() ?? '';
  const map: Record<string, LayerRole> = { gtl: 'copperTop', gbl: 'copperBottom', gts: 'maskTop', gbs: 'maskBottom', gto: 'silkTop', gbo: 'silkBottom', gtp: 'pasteTop', gbp: 'pasteBottom', gko: 'outline', gm1: 'outline', gml: 'outline', drl: 'drill', xln: 'drill', exc: 'drill', drd: 'drill' };
  if (map[ext]) return map[ext];
  if (/^g\d+$/.test(ext)) return 'copperInner';
  if (/f[._]cu/.test(n)) return 'copperTop';
  if (/b[._]cu/.test(n)) return 'copperBottom';
  if (/f[._]mask/.test(n)) return 'maskTop';
  if (/b[._]mask/.test(n)) return 'maskBottom';
  if (/f[._]silk/.test(n)) return 'silkTop';
  if (/b[._]silk/.test(n)) return 'silkBottom';
  if (/edge[._]cuts|outline|profile/.test(n)) return 'outline';
  if (/\.(drl|txt)$/.test(n) && /^M48/m.test(text)) return 'drill';
  if (/^M48/m.test(text)) return 'drill';
  return 'unknown';
}

/** Join outline strokes into closed polygons (largest first). */
export function outlinePolygons(layer: GerberLayer): Pt[][] {
  const segs: Pt[][] = layer.ops.filter((o): o is Extract<GOp, { k: 'stroke' }> => o.k === 'stroke').map((o) => [...o.path]);
  const polys: Pt[][] = [];
  const eq = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 0.02;
  while (segs.length) {
    let chain = segs.shift()!;
    let grew = true;
    while (grew && !eq(chain[0], chain[chain.length - 1])) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const end = chain[chain.length - 1];
        if (eq(s[0], end)) chain = [...chain, ...s.slice(1)];
        else if (eq(s[s.length - 1], end)) chain = [...chain, ...[...s].reverse().slice(1)];
        else continue;
        segs.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (chain.length > 2) polys.push(chain);
  }
  const area = (p: Pt[]) => Math.abs(p.reduce((s, q, i) => s + q.x * p[(i + 1) % p.length].y - p[(i + 1) % p.length].x * q.y, 0) / 2);
  return polys.sort((a, b) => area(b) - area(a));
}

/** Draw a Gerber layer's shapes into a canvas path (world transform already set). */
export function drawGerber(ctx: CanvasRenderingContext2D, layer: GerberLayer, color: string, clearOverride?: boolean) {
  for (const op of layer.ops) {
    const clear = clearOverride ?? op.clear;
    ctx.globalCompositeOperation = clear ? 'destination-out' : 'source-over';
    ctx.fillStyle = clear ? '#000' : color;
    ctx.strokeStyle = ctx.fillStyle;
    if (op.k === 'region') {
      ctx.beginPath();
      op.path.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    } else if (op.k === 'flash') flash(ctx, op.ap, op.x, op.y);
    else {
      const ap = op.ap;
      ctx.lineWidth = ap.t === 'C' ? ap.p[0] : Math.min(ap.p[0], ap.p[1] ?? ap.p[0]);
      ctx.lineCap = ap.t === 'C' || ap.t === 'O' ? 'round' : 'square';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      op.path.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

function flash(ctx: CanvasRenderingContext2D, ap: Aperture, x: number, y: number) {
  const [a, b = a] = ap.p;
  ctx.beginPath();
  if (ap.t === 'C') ctx.arc(x, y, a / 2, 0, Math.PI * 2);
  else if (ap.t === 'R') ctx.rect(x - a / 2, y - b / 2, a, b);
  else if (ap.t === 'O') {
    const r = Math.min(a, b) / 2;
    ctx.roundRect(x - a / 2, y - b / 2, a, b, r);
  } else {
    const n = Math.max(3, Math.round(ap.p[1] || 6));
    const rot = ((ap.p[2] || 0) * Math.PI) / 180;
    for (let i = 0; i < n; i++) {
      const t = rot + (i / n) * Math.PI * 2;
      const px = x + Math.cos(t) * (a / 2);
      const py = y + Math.sin(t) * (a / 2);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.closePath();
  }
  ctx.fill();
}
