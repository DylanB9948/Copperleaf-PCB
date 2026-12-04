// Built-in parametric footprint library. Dimensions follow common IPC-7351 /
// manufacturer nominal values. Always double-check critical parts against the
// datasheet before ordering boards.
//
// Conventions: millimetres, Y axis UP (+y is the "top" of a package), angles
// counter-clockwise. Through-hole parts have their origin at pin 1, SMD parts
// at the package centre. Slotted holes use `drill` as the slot width and
// `slot` as the slot length along the pad's local X axis.
import type { Graphic, PadDef, PadShape, Pt } from './types';

export interface Footprint {
  name: string;
  category: string;
  prefix: string; // reference designator prefix, e.g. R, C, U
  description: string;
  value?: string;
  pads: PadDef[];
  graphics: Graphic[];
  refPos: Pt;
}

const SILK = 0.15;
const IN = 2.54;
/** Minimum gap between silkscreen line edge and copper. */
const SILK_CLR = 0.2;

// ---------------------------------------------------------------- primitives

function th(num: number | string, x: number, y: number, size: number, drill: number, shape: PadShape = 'round', h?: number): PadDef {
  return { num: String(num), x, y, shape, w: size, h: h ?? size, drill };
}

function smd(num: number | string, x: number, y: number, w: number, h: number, shape: PadShape = 'rect'): PadDef {
  return { num: String(num), x, y, shape, w, h, drill: 0, side: 'top' };
}

/** Rounded-rectangle SMD pad. */
function rr(num: number | string, x: number, y: number, w: number, h: number): PadDef {
  return smd(num, x, y, w, h, 'roundrect');
}

/** Plated slotted hole: `drill` = slot width, `len` = slot length along the pad's local X (before `rot`). */
function slotPad(num: number | string, x: number, y: number, w: number, h: number, drill: number, len: number, rot = 0, shape: PadShape = 'oval'): PadDef {
  const p: PadDef = { num: String(num), x, y, shape, w, h, drill, slot: len };
  if (rot) p.rot = rot;
  return p;
}

/** Non-plated hole (locating peg, mounting hole). */
function npth(x: number, y: number, d: number): PadDef {
  return { num: '', x, y, shape: 'round', w: d, h: d, drill: d, plated: false };
}

function rect(x0: number, y0: number, x1: number, y1: number): Graphic {
  return { t: 'line', w: SILK, pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 }] };
}

function line(...c: number[]): Graphic {
  const pts: Pt[] = [];
  for (let i = 0; i < c.length; i += 2) pts.push({ x: c[i], y: c[i + 1] });
  return { t: 'line', w: SILK, pts };
}

function circle(x: number, y: number, r: number): Graphic {
  return { t: 'circle', x, y, r, w: SILK };
}

function arc(x: number, y: number, r: number, a0: number, a1: number): Graphic {
  return { t: 'arc', x, y, r, a0, a1, w: SILK };
}

function r3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** Half extents of a pad's copper in footprint coordinates. */
function padExtent(p: PadDef): { hw: number; hh: number } {
  const rot = ((((p.rot ?? 0) % 180) + 180) % 180);
  if (rot === 0) return { hw: p.w / 2, hh: p.h / 2 };
  if (rot === 90) return { hw: p.h / 2, hh: p.w / 2 };
  const m = Math.max(p.w, p.h) / 2;
  return { hw: m, hh: m };
}

/** A silkscreen segment with the parts that would touch pads removed (axis-aligned segments only). */
function seg(ax: number, ay: number, bx: number, by: number, pads: PadDef[]): Graphic[] {
  const horiz = Math.abs(ay - by) < 1e-9;
  const vert = Math.abs(ax - bx) < 1e-9;
  if (!horiz && !vert) return [line(ax, ay, bx, by)];
  const fixed = horiz ? ay : ax;
  let parts: [number, number][] = [[horiz ? Math.min(ax, bx) : Math.min(ay, by), horiz ? Math.max(ax, bx) : Math.max(ay, by)]];
  const m = SILK_CLR + SILK / 2;
  for (const p of pads) {
    const e = padExtent(p);
    const c = horiz ? p.x : p.y;
    const half = horiz ? e.hw : e.hh;
    const oc = horiz ? p.y : p.x;
    const ohalf = horiz ? e.hh : e.hw;
    if (Math.abs(fixed - oc) >= ohalf + m) continue;
    const a = c - half - m;
    const b = c + half + m;
    const next: [number, number][] = [];
    for (const [s, t] of parts) {
      if (b <= s || a >= t) {
        next.push([s, t]);
        continue;
      }
      if (a > s) next.push([s, a]);
      if (b < t) next.push([b, t]);
    }
    parts = next;
  }
  return parts.filter(([s, t]) => t - s > 0.2).map(([s, t]) => (horiz ? line(r3(s), fixed, r3(t), fixed) : line(fixed, r3(s), fixed, r3(t))));
}

/** Polyline through (x,y) pairs, clipped around pads. */
function outline(pads: PadDef[], ...c: number[]): Graphic[] {
  const out: Graphic[] = [];
  for (let i = 0; i + 3 < c.length; i += 2) out.push(...seg(c[i], c[i + 1], c[i + 2], c[i + 3], pads));
  return out;
}

/** Rectangle outline, clipped around pads. */
function box(x0: number, y0: number, x1: number, y1: number, pads: PadDef[]): Graphic[] {
  return outline(pads, x0, y0, x1, y0, x1, y1, x0, y1, x0, y0);
}

/** Build a footprint; the reference label goes just above everything. */
function make(name: string, category: string, prefix: string, description: string, pads: PadDef[], graphics: Graphic[], value?: string): Footprint {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const p of pads) {
    const e = padExtent(p);
    add(p.x - e.hw, p.y + e.hh);
    add(p.x + e.hw, p.y + e.hh);
  }
  for (const g of graphics) {
    if (g.t === 'line') g.pts.forEach((q) => add(q.x, q.y));
    else {
      add(g.x - g.r, g.y + g.r);
      add(g.x + g.r, g.y + g.r);
    }
  }
  const fp: Footprint = { name, category, prefix, description, pads, graphics, refPos: { x: r3((x0 + x1) / 2), y: r3(y1 + 1.0) } };
  if (value !== undefined) fp.value = value;
  return fp;
}

function rename(f: Footprint, name: string, category: string, prefix: string, description: string): Footprint {
  return { ...f, name, category, prefix, description };
}

// ---------------------------------------------------------------- through-hole

/** DIP-style pad pattern: pin 1 top-left, counting down the left column and up the right. */
function dipPads(n: number, row: number, w = 2.0, h = 1.5, drill = 0.8, only?: number[]): PadDef[] {
  const half = n / 2;
  const pads: PadDef[] = [];
  for (let i = 0; i < half; i++) pads.push(th(i + 1, 0, r3(-i * IN), w, drill, i === 0 ? 'rect' : 'oval', h));
  for (let i = 0; i < half; i++) pads.push(th(half + i + 1, row, r3(-(half - 1 - i) * IN), w, drill, 'oval', h));
  return only ? pads.filter((p) => only.includes(Number(p.num))) : pads;
}

function dip(n: number, rowMil: 300 | 600): Footprint {
  const half = n / 2;
  const row = rowMil === 300 ? 7.62 : 15.24;
  const pads = dipPads(n, row);
  const len = (half - 1) * IN;
  const x0 = 1.3;
  const x1 = row - 1.3;
  const notch = row / 2;
  return {
    name: `DIP-${n}${rowMil === 600 ? ' (600 mil)' : ''}`,
    category: 'ICs (through-hole)',
    prefix: 'U',
    description: `Dual in-line package, ${n} pins, ${rowMil} mil row spacing`,
    pads,
    graphics: [line(notch - 0.8, 1.27, x0, 1.27, x0, -len - 1.27, x1, -len - 1.27, x1, 1.27, notch + 0.8, 1.27), { t: 'arc', x: notch, y: 1.27, r: 0.8, a0: 180, a1: 360, w: SILK }],
    refPos: { x: row / 2, y: -len / 2 },
  };
}

function header(cols: number, rows: 1 | 2, pitch = IN): Footprint {
  const pads: PadDef[] = [];
  let n = 1;
  const size = pitch === IN ? 1.7 : pitch === 2.0 ? 1.2 : 1.0;
  const drill = pitch === IN ? 1.0 : pitch === 2.0 ? 0.7 : 0.65;
  for (let i = 0; i < cols; i++) {
    for (let r = 0; r < rows; r++) {
      pads.push(th(n, r3(r * pitch), r3(-i * pitch), size, drill, n === 1 ? 'rect' : 'round'));
      n++;
    }
  }
  const h = pitch / 2;
  return {
    name: `Header ${rows}x${cols}${pitch !== IN ? ` ${pitch}mm` : ''}`,
    category: 'Connectors',
    prefix: 'J',
    description: `Pin header, ${rows} row(s) x ${cols} pins, ${pitch} mm pitch`,
    pads,
    graphics: [rect(-h, h, r3((rows - 1) * pitch + h), r3(-(cols - 1) * pitch - h))],
    refPos: { x: r3(((rows - 1) * pitch) / 2), y: r3(h + 1.2) },
  };
}

function headerRightAngle(cols: number, rows: 1 | 2): Footprint {
  const f = header(cols, rows);
  const x0 = (rows - 1) * IN + 1.5;
  const x1 = x0 + 2.54;
  const g: Graphic[] = [rect(r3(x0), 1.27, r3(x1), r3(-(cols - 1) * IN - 1.27))];
  for (let i = 0; i < cols; i++) g.push(line(r3(x1), r3(-i * IN), r3(x1 + 6.0), r3(-i * IN)));
  return { ...rename(f, `Header ${rows}x${cols} right-angle`, 'Connectors', 'J', `Right-angle pin header, ${rows} row(s) x ${cols} pins, 2.54 mm pitch (pins point +x)`), graphics: g };
}

function femaleHeader(cols: number, rows: 1 | 2): Footprint {
  const f = header(cols, rows);
  const g = [...f.graphics];
  return { ...rename(f, `Female header ${rows}x${cols}`, 'Connectors', 'J', `Female socket header, ${rows} row(s) x ${cols} pins, 2.54 mm pitch`), graphics: g };
}

function idcBox(n: number): Footprint {
  const pads = header(n, 2).pads;
  const cx = 1.27;
  const cy = r3(-(n - 1) * 1.27);
  const L = (n - 1) * IN + 10.16;
  const W = 8.85;
  const x0 = r3(cx - W / 2);
  const x1 = r3(cx + W / 2);
  const y0 = r3(cy + L / 2);
  const y1 = r3(cy - L / 2);
  const g: Graphic[] = [rect(x0, y0, x1, y1), rect(r3(x0 + 1.0), r3(y0 - 1.0), r3(x1 - 1.0), r3(y1 + 1.0))];
  // keying slot on the pin-1 side
  g.push(line(x0, r3(cy + 2.25), r3(x0 + 1.0), r3(cy + 2.25)), line(x0, r3(cy - 2.25), r3(x0 + 1.0), r3(cy - 2.25)));
  g.push(line(r3(x0 - 0.4), 0.6, r3(x0 - 0.4), -0.6, r3(x0 - 1.2), 0, r3(x0 - 0.4), 0.6));
  return make(`IDC box header 2x${n}`, 'Connectors', 'J', `Shrouded IDC box header, 2x${n} (${2 * n} pins), 2.54 mm pitch, key on the pin-1 side`, pads, g);
}

function screwTerminal(n: number, pitch: number): Footprint {
  const pads: PadDef[] = [];
  const size = pitch >= 5 ? 2.6 : pitch >= 3.5 ? 2.2 : 1.8;
  const drill = pitch >= 5 ? 1.3 : pitch >= 3.5 ? 1.1 : 1.0;
  for (let i = 0; i < n; i++) pads.push(th(i + 1, r3(i * pitch), 0, size, drill, i === 0 ? 'rect' : 'round'));
  const w = r3((n - 1) * pitch);
  const top = pitch >= 3.5 ? 4.1 : 3.4;
  const bot = pitch >= 3.5 ? -3.3 : -3.0;
  return {
    name: `Screw terminal ${n}P ${pitch}mm`,
    category: 'Connectors',
    prefix: 'J',
    description: `PCB screw terminal block, ${n} positions, ${pitch} mm pitch`,
    pads,
    graphics: [rect(r3(-pitch / 2), top, r3(w + pitch / 2), bot), line(r3(-pitch / 2), r3(top - 1.5), r3(w + pitch / 2), r3(top - 1.5))],
    refPos: { x: r3(w / 2), y: r3(top + 1.2) },
  };
}

/** Single row of pins along +x with a rectangular body. */
function inlineConnector(name: string, description: string, n: number, pitch: number, pad: number, padH: number, drill: number, bx0: number, by0: number, bx1: number, by1: number): Footprint {
  const pads: PadDef[] = [];
  for (let i = 0; i < n; i++) pads.push(th(i + 1, r3(i * pitch), 0, pad, drill, i === 0 ? 'rect' : 'oval', padH));
  const w = (n - 1) * pitch;
  return make(name, 'Connectors', 'J', description, pads, [...box(bx0, by0, r3(w + bx1), by1, pads), ...pin1Mark(pads[0])]);
}

/** Small triangle pointing at a pad from the left. */
function pin1Mark(p: PadDef): Graphic[] {
  const e = padExtent(p);
  const x = r3(p.x - e.hw - 0.4);
  return [line(x, p.y, r3(x - 0.7), r3(p.y + 0.4), r3(x - 0.7), r3(p.y - 0.4), x, p.y)];
}

function axial(pitchMil: number, body: number, name: string, prefix: string, drill = 0.8, pad = 1.6, category = 'Resistors'): Footprint {
  const p = (pitchMil / 1000) * 25.4;
  const bw = body;
  const x0 = r3((p - bw) / 2);
  return {
    name,
    category,
    prefix,
    description: `Axial lead component, ${pitchMil} mil lead spacing`,
    pads: [th(1, 0, 0, pad, drill), th(2, r3(p), 0, pad, drill)],
    graphics: [rect(x0, 1.1, r3(x0 + bw), -1.1), line(pad / 2 + 0.3, 0, x0, 0), line(r3(x0 + bw), 0, r3(p - pad / 2 - 0.3), 0)],
    refPos: { x: r3(p / 2), y: 2.3 },
  };
}

function bigAxial(pitchMil: number, body: number, dia: number, name: string, prefix: string, drill: number, pad: number, category: string, description: string): Footprint {
  const p = r3((pitchMil / 1000) * 25.4);
  const x0 = r3((p - body) / 2);
  const r = dia / 2;
  const pads = [th(1, 0, 0, pad, drill), th(2, p, 0, pad, drill)];
  return make(name, category, prefix, description, pads, [rect(x0, r, r3(x0 + body), -r), line(r3(pad / 2 + 0.3), 0, x0, 0), line(r3(x0 + body), 0, r3(p - pad / 2 - 0.3), 0)]);
}

function verticalResistor(pitch: number): Footprint {
  const pads = [th(1, 0, 0, 1.6, 0.8), th(2, pitch, 0, 1.6, 0.8)];
  return make(`Resistor vertical ${pitch}mm`, 'Resistors', 'R', `Standing axial resistor, ${pitch} mm lead spacing (body over pad 1)`, pads, [circle(0, 0, 1.4), line(1.4, 0, r3(pitch - 1.1), 0)], '10k');
}

function diodeAxial(pitchMil: number, name: string, drill: number, pad: number, body: number, dia = 2.2): Footprint {
  const f = dia === 2.2 ? axial(pitchMil, body, name, 'D', drill, pad, 'Diodes & LEDs') : bigAxial(pitchMil, body, dia, name, 'D', drill, pad, 'Diodes & LEDs', '');
  f.description = `Axial diode, ${pitchMil} mil lead spacing (pad 1 = cathode)`;
  f.pads[0].shape = 'rect';
  const p = (pitchMil / 1000) * 25.4;
  const x0 = (p - body) / 2;
  const r = dia / 2;
  f.graphics.push(line(r3(x0 + 0.6), r, r3(x0 + 0.6), -r), line(r3(x0 + 0.8), r, r3(x0 + 0.8), -r));
  return f;
}

function ceramicCap(pitch: number): Footprint {
  return {
    name: `Ceramic cap ${pitch}mm`,
    category: 'Capacitors',
    prefix: 'C',
    description: `Through-hole disc / MLCC capacitor, ${pitch} mm pitch`,
    pads: [th(1, 0, 0, 1.6, 0.8), th(2, pitch, 0, 1.6, 0.8)],
    graphics: [rect(-1.2, 1.4, pitch + 1.2, -1.4)],
    refPos: { x: pitch / 2, y: 2.6 },
  };
}

function discCap(pitch: number, dia: number, thick: number): Footprint {
  const pads = [th(1, 0, 0, 1.8, 0.9), th(2, pitch, 0, 1.8, 0.9)];
  const cx = pitch / 2;
  return make(`Ceramic disc ${pitch}mm`, 'Capacitors', 'C', `Ceramic disc capacitor, ${dia} mm diameter, ${pitch} mm pitch`, pads, box(r3(cx - dia / 2), thick / 2, r3(cx + dia / 2), -thick / 2, pads), '100nF');
}

function filmCap(pitch: number, L: number, W: number): Footprint {
  const big = pitch >= 10;
  const pads = [th(1, 0, 0, big ? 2.0 : 1.8, big ? 1.0 : 0.9), th(2, pitch, 0, big ? 2.0 : 1.8, big ? 1.0 : 0.9)];
  const cx = pitch / 2;
  return make(`Film cap ${pitch}mm`, 'Capacitors', 'C', `Box film capacitor (MKS/MKT), ${pitch} mm pitch, ${L} x ${W} mm body`, pads, box(r3(cx - L / 2), W / 2, r3(cx + L / 2), -W / 2, pads), '100nF');
}

function electrolytic(dia: number, pitch: number): Footprint {
  const cx = pitch / 2;
  const r = dia / 2 + 0.25;
  return {
    name: `Electrolytic ${dia}mm (${pitch}mm)`,
    category: 'Capacitors',
    prefix: 'C',
    description: `Radial electrolytic capacitor, ${dia} mm diameter, ${pitch} mm pitch (pad 1 = +)`,
    value: '100uF',
    pads: [th(1, 0, 0, dia >= 8 ? 2.0 : 1.6, dia >= 8 ? 1.0 : 0.8, 'rect'), th(2, pitch, 0, dia >= 8 ? 2.0 : 1.6, dia >= 8 ? 1.0 : 0.8)],
    graphics: [circle(cx, 0, r), line(cx - r - 1.2, 1.0, cx - r - 0.2, 1.0), line(cx - r - 0.7, 1.5, cx - r - 0.7, 0.5)],
    refPos: { x: cx, y: r + 1.2 },
  };
}

function radialInductor(dia: number, pitch: number): Footprint {
  const pads = [th(1, 0, 0, 2.0, 1.0), th(2, pitch, 0, 2.0, 1.0)];
  return make(`Inductor radial ${dia}mm (${pitch}mm)`, 'Inductors', 'L', `Radial drum-core inductor, ${dia} mm diameter, ${pitch} mm pitch`, pads, [circle(pitch / 2, 0, dia / 2 + 0.25)], '100uH');
}

function led(dia: 3 | 5): Footprint {
  const r = dia / 2 + 0.3;
  const cx = 1.27;
  // Flat edge marks the cathode (pad 1).
  const flatX = cx - r * Math.cos(Math.PI / 6);
  const pads = [th(1, 0, 0, 1.8, 0.9, 'rect'), th(2, IN, 0, 1.8, 0.9)];
  return {
    name: `LED ${dia}mm`,
    category: 'Diodes & LEDs',
    prefix: 'D',
    description: `Through-hole LED, ${dia} mm, 2.54 mm pitch (pad 1 = cathode)`,
    pads,
    graphics: [{ t: 'arc', x: cx, y: 0, r, a0: -150, a1: 150, w: SILK }, ...seg(r3(flatX), r3(r * 0.5), r3(flatX), r3(-r * 0.5), pads)],
    refPos: { x: cx, y: r + 1.2 },
  };
}

function ledMultiPin(name: string, description: string, n: number, pitch: number, padW: number, padH: number, drill: number): Footprint {
  const pads: PadDef[] = [];
  for (let i = 0; i < n; i++) pads.push(th(i + 1, r3(i * pitch), 0, padW, drill, i === 0 ? 'rect' : 'oval', padH));
  const cx = r3(((n - 1) * pitch) / 2);
  const r = 2.9;
  const fx = r3(cx - r * Math.cos(Math.PI / 6));
  return make(name, 'Diodes & LEDs', 'D', description, pads, [arc(cx, 0, r, -150, 150), ...seg(fx, r3(r * 0.5), fx, r3(-r * 0.5), pads)]);
}

function sevenSegment(): Footprint {
  const pads: PadDef[] = [];
  for (let i = 0; i < 5; i++) pads.push(th(i + 1, r3(i * IN), 0, 1.6, 0.9, i === 0 ? 'rect' : 'oval', 2.2));
  for (let i = 0; i < 5; i++) pads.push(th(6 + i, r3((4 - i) * IN), 15.24, 1.6, 0.9, 'oval', 2.2));
  const cx = 5.08;
  const cy = 7.62;
  const g: Graphic[] = [rect(r3(cx - 6.25), r3(cy + 9.5), r3(cx + 6.25), r3(cy - 9.5))];
  // the "8" outline
  g.push(line(3.3, 12.4, 7.1, 12.4, 6.7, 7.6, 2.9, 7.6, 3.3, 12.4), line(2.9, 7.6, 2.5, 2.8, 6.3, 2.8, 6.7, 7.6), circle(7.6, 2.8, 0.25));
  return make('7-segment 0.56in (1 digit)', 'Displays', 'DS', '0.56" single-digit 7-segment display, 10 pins, 600 mil rows (pin 1 = e, 3/8 = common)', pads, g);
}

function barGraph10(): Footprint {
  const pads = dipPads(20, 7.62, 1.6, 2.0, 0.9).map((p) => ({ ...p, w: 2.0, h: 1.6 }));
  const g: Graphic[] = box(-1.25, 1.27, 8.87, -24.13, pads);
  for (let i = 0; i < 10; i++) g.push(rect(2.3, r3(-i * IN + 0.5), 5.32, r3(-i * IN - 0.5)));
  return make('LED bar graph 10', 'Displays', 'D', '10-segment LED bar graph, DIP-20 (pins 1-10 = anodes, 11-20 = cathodes)', pads, g);
}

function to92(): Footprint {
  return {
    name: 'TO-92',
    category: 'Transistors & regulators',
    prefix: 'Q',
    description: 'TO-92 transistor, inline pins, 2.54 mm pitch',
    pads: [th(1, 0, 0, 1.5, 0.8, 'rect', 1.8), th(2, IN, 0, 1.5, 0.8, 'oval', 1.8), th(3, 2 * IN, 0, 1.5, 0.8, 'oval', 1.8)],
    graphics: [{ t: 'arc', x: IN, y: 0, r: 2.6, a0: -35, a1: 215, w: SILK }, line(-0.6, -1.5, 5.68, -1.5)],
    refPos: { x: IN, y: 3.6 },
  };
}

function to92Narrow(): Footprint {
  const pads = [th(1, 0, 0, 1.05, 0.75, 'rect', 1.5), th(2, 1.27, 0, 1.05, 0.75, 'oval', 1.5), th(3, 2.54, 0, 1.05, 0.75, 'oval', 1.5)];
  return make('TO-92 inline 1.27mm', 'Transistors & regulators', 'Q', 'TO-92 transistor, straight leads, 1.27 mm pitch', pads, [arc(1.27, 0, 2.5, -35, 215), line(-0.78, -1.45, 3.32, -1.45)]);
}

function to220(): Footprint {
  return {
    name: 'TO-220 vertical',
    category: 'Transistors & regulators',
    prefix: 'Q',
    description: 'TO-220-3 vertical, 2.54 mm pitch',
    pads: [th(1, 0, 0, 1.8, 1.1, 'rect', 2.6), th(2, IN, 0, 1.8, 1.1, 'oval', 2.6), th(3, 2 * IN, 0, 1.8, 1.1, 'oval', 2.6)],
    graphics: [rect(-2.46, 1.8, 7.54, -2.8), line(-2.46, -1.6, 7.54, -1.6)],
    refPos: { x: IN, y: 3.0 },
  };
}

function to220Horizontal(): Footprint {
  const pads = [th(1, 0, 0, 1.8, 1.1, 'rect', 2.6), th(2, IN, 0, 1.8, 1.1, 'oval', 2.6), th(3, 2 * IN, 0, 1.8, 1.1, 'oval', 2.6), npth(IN, 16.5, 3.5)];
  const g: Graphic[] = [rect(-2.46, 3.8, 7.54, 13.0), ...box(-2.46, 13.0, 7.54, 19.3, pads)];
  for (const x of [0, IN, 2 * IN]) g.push(line(x, 1.6, x, 3.8));
  return make('TO-220 horizontal', 'Transistors & regulators', 'Q', 'TO-220-3 lying flat, tab up (+y), 3.5 mm screw hole; leads bent 90°', pads, g);
}

function to220_5(): Footprint {
  const pads: PadDef[] = [];
  for (let i = 0; i < 5; i++) pads.push(th(i + 1, r3(i * 1.7), i % 2 ? -3.7 : 0, 1.8, 1.2, i === 0 ? 'rect' : 'round'));
  return make('TO-220-5 vertical (staggered)', 'Transistors & regulators', 'U', 'TO-220-5 vertical, 1.7 mm lead pitch, even leads staggered 3.7 mm forward (LM2596T, LM2576T...)', pads, box(-1.6, 2.6, 8.4, -1.6, pads));
}

function to126(): Footprint {
  const pads = [th(1, 0, 0, 1.8, 1.1, 'rect', 2.4), th(2, 2.28, 0, 1.8, 1.1, 'oval', 2.4), th(3, 4.56, 0, 1.8, 1.1, 'oval', 2.4)];
  return make('TO-126 vertical', 'Transistors & regulators', 'Q', 'TO-126 (SOT-32) vertical, 2.28 mm pitch', pads, box(-1.62, 1.6, 6.18, -1.6, pads));
}

function to247(): Footprint {
  const pads = [th(1, 0, 0, 2.5, 1.5, 'rect', 3.2), th(2, 5.45, 0, 2.5, 1.5, 'oval', 3.2), th(3, 10.9, 0, 2.5, 1.5, 'oval', 3.2)];
  return make('TO-247 vertical', 'Transistors & regulators', 'Q', 'TO-247-3 vertical, 5.45 mm pitch', pads, [...box(-2.5, 3.0, 13.4, -2.2, pads), line(-2.5, 2.2, 13.4, 2.2)]);
}

function crystal(): Footprint {
  return {
    name: 'Crystal HC-49',
    category: 'Crystals & oscillators',
    prefix: 'Y',
    description: 'HC-49/U(S) crystal, 4.88 mm pitch',
    pads: [th(1, 0, 0, 1.5, 0.8), th(2, 4.88, 0, 1.5, 0.8)],
    graphics: [
      line(-0.86, 2.3, 5.74, 2.3),
      line(-0.86, -2.3, 5.74, -2.3),
      { t: 'arc', x: -0.86, y: 0, r: 2.3, a0: 90, a1: 270, w: SILK },
      { t: 'arc', x: 5.74, y: 0, r: 2.3, a0: -90, a1: 90, w: SILK },
    ],
    refPos: { x: 2.44, y: 3.5 },
  };
}

function tactSwitch(): Footprint {
  // Legs facing each other across the 6.5 mm spacing are joined inside the switch.
  const pads = [th(1, 0, 0, 2.0, 1.0), th(1, 6.5, 0, 2.0, 1.0), th(2, 0, -4.5, 2.0, 1.0), th(2, 6.5, -4.5, 2.0, 1.0)];
  return {
    name: 'Tactile switch 6x6',
    category: 'Switches',
    prefix: 'SW',
    description: '6 x 6 mm through-hole push button (pads with the same number are joined inside)',
    pads,
    graphics: [...box(0.25, 0.75, 6.25, -5.25, pads), circle(3.25, -2.25, 1.75)],
    refPos: { x: 3.25, y: 1.9 },
  };
}

function pot(): Footprint {
  return {
    name: 'Trimmer pot (3386)',
    category: 'Resistors',
    prefix: 'RV',
    description: 'Bourns 3386P style trimmer, 2.54 mm pitch triangle',
    value: '10k',
    pads: [th(1, 0, 0, 1.6, 0.9, 'rect'), th(2, IN, IN, 1.6, 0.9), th(3, 2 * IN, 0, 1.6, 0.9)],
    graphics: [rect(-2.3, 3.6, 7.38, -1.3), circle(IN, 1.2, 1.4)],
    refPos: { x: IN, y: 4.8 },
  };
}

function hole(drill: number, name: string, plated: boolean): Footprint {
  return {
    name,
    category: 'Mechanical',
    prefix: 'H',
    description: plated ? `Plated mounting hole, ${drill} mm drill with copper ring` : `Non-plated mounting hole, ${drill} mm drill`,
    value: '',
    pads: [{ num: '1', x: 0, y: 0, shape: 'round', w: plated ? r3(drill * 1.8) : drill, h: plated ? r3(drill * 1.8) : drill, drill, plated }],
    graphics: [],
    refPos: { x: 0, y: drill + 0.8 },
  };
}

// ---------------------------------------------------------------- SMD

function chip(name: string, padW: number, padH: number, cx: number, prefix: string, category: string, polar = false): Footprint {
  const bx = cx + padW / 2 + 0.25;
  const by = padH / 2 + 0.25;
  const g: Graphic[] = [];
  if (cx - padW / 2 > 0.25) g.push(line(r3(-cx + padW / 2 + 0.1), r3(by), r3(cx - padW / 2 - 0.1), r3(by)), line(r3(-cx + padW / 2 + 0.1), r3(-by), r3(cx - padW / 2 - 0.1), r3(-by)));
  if (polar) g.push(line(r3(-bx), r3(by), r3(-bx), r3(-by)));
  return {
    name,
    category,
    prefix,
    description: `${name} SMD footprint${polar ? ' (pad 1 = cathode)' : ''}`,
    pads: [smd(1, -cx, 0, padW, padH), smd(2, cx, 0, padW, padH)],
    graphics: g,
    refPos: { x: 0, y: r3(by + 1.0) },
  };
}

/** Two-terminal SMD part with a rectangular body outline clipped around the pads. */
function smd2(name: string, category: string, prefix: string, description: string, bodyW: number, bodyH: number, cx: number, padW: number, padH: number, value?: string, polar = false): Footprint {
  const pads = [rr(1, -cx, 0, padW, padH), rr(2, cx, 0, padW, padH)];
  const bx = bodyW / 2;
  const by = bodyH / 2;
  const g = box(-bx, by, bx, -by, pads);
  if (polar) {
    const x = r3(Math.min(-bx, -cx - padW / 2) - 0.5);
    g.push(line(x, r3(padH / 2), x, r3(-padH / 2)));
  }
  return make(name, category, prefix, description, pads, g, value);
}

function smdElectrolytic(d: number, hgt: number, cx: number, pw: number, ph: number): Footprint {
  const pads = [rr(1, -cx, 0, pw, ph), rr(2, cx, 0, pw, ph)];
  const b = r3(d / 2 + 0.15);
  const c = r3(b * 0.4);
  const g = outline(pads, -b, r3(b - c), r3(-b + c), b, b, b, b, -b, r3(-b + c), -b, -b, r3(-b + c), -b, r3(b - c));
  g.push(line(r3(-b - 1.4), r3(b - 0.4), r3(-b - 0.4), r3(b - 0.4)), line(r3(-b - 0.9), r3(b + 0.1), r3(-b - 0.9), r3(b - 0.9)));
  return make(`Electrolytic SMD ${d}x${hgt}`, 'Capacitors', 'C', `SMD aluminium electrolytic (V-chip), ${d} mm diameter x ${hgt} mm (pad 1 = +)`, pads, g, '100uF');
}

function tantalum(caseL: string, eia: string, cx: number, pw: number, ph: number, bodyW: number, bodyH: number): Footprint {
  return smd2(`Tantalum ${caseL} (${eia})`, 'Capacitors', 'C', `Tantalum / polymer chip capacitor, case ${caseL} (EIA ${eia}) (pad 1 = +, banded end)`, bodyW, bodyH, cx, pw, ph, '10uF', true);
}

function gullwing(name: string, n: number, pitch: number, rowX: number, padL: number, padW: number, bodyW: number, prefix = 'U', description = '', ep?: [number, number]): Footprint {
  const half = n / 2;
  const pads: PadDef[] = [];
  const top = ((half - 1) * pitch) / 2;
  for (let i = 0; i < half; i++) pads.push(smd(i + 1, -rowX, r3(top - i * pitch), padL, padW));
  for (let i = 0; i < half; i++) pads.push(smd(half + i + 1, rowX, r3(-top + i * pitch), padL, padW));
  if (ep) pads.push(smd(n + 1, 0, 0, ep[0], ep[1]));
  const bh = r3(top + pitch / 2 + 0.1);
  const bx = bodyW / 2;
  return {
    name,
    category: 'ICs (SMD)',
    prefix,
    description: description || `${name}, ${n} pins, ${pitch} mm pitch${ep ? `, exposed pad = pin ${n + 1}` : ''}`,
    pads,
    graphics: [...box(-bx, bh, bx, -bh, pads), circle(r3(-rowX - padL / 2 - 0.45), r3(top), 0.2)],
    refPos: { x: 0, y: r3(bh + 1.0) },
  };
}

function quad(name: string, n: number, pitch: number, rowX: number, padL: number, padW: number, body: number, ep = 0): Footprint {
  const side = n / 4;
  const span = ((side - 1) * pitch) / 2;
  const pads: PadDef[] = [];
  let k = 1;
  for (let i = 0; i < side; i++) pads.push(smd(k++, -rowX, r3(span - i * pitch), padL, padW)); // left, top->bottom
  for (let i = 0; i < side; i++) pads.push(smd(k++, r3(-span + i * pitch), -rowX, padW, padL)); // bottom, left->right
  for (let i = 0; i < side; i++) pads.push(smd(k++, rowX, r3(-span + i * pitch), padL, padW)); // right, bottom->top
  for (let i = 0; i < side; i++) pads.push(smd(k++, r3(span - i * pitch), rowX, padW, padL)); // top, right->left
  if (ep) pads.push(smd(k, 0, 0, ep, ep));
  const b = body / 2;
  return {
    name,
    category: 'ICs (SMD)',
    prefix: 'U',
    description: `${name}, ${n} pins, ${pitch} mm pitch${ep ? `, exposed pad = pin ${n + 1}` : ''}`,
    pads,
    graphics: [...box(-b, b, b, -b, pads), circle(r3(-b - 0.8), r3(b + 0.8), 0.25)],
    refPos: { x: 0, y: r3(b + 1.4) },
  };
}

/** PLCC J-lead: pin 1 at the centre of the top edge, numbering counter-clockwise. */
function plcc(n: number, rowX: number, body: number): Footprint {
  const s = n / 4;
  const k = (s - 1) / 2;
  const p = 1.27;
  const span = ((s - 1) * p) / 2;
  const L = 1.6;
  const W = 0.6;
  const pads: PadDef[] = [];
  let num = 1;
  for (let i = 0; i <= k; i++) pads.push(rr(num++, r3(-i * p), rowX, W, L));
  for (let i = 0; i < s; i++) pads.push(rr(num++, -rowX, r3(span - i * p), L, W));
  for (let i = 0; i < s; i++) pads.push(rr(num++, r3(-span + i * p), -rowX, W, L));
  for (let i = 0; i < s; i++) pads.push(rr(num++, rowX, r3(-span + i * p), L, W));
  for (let i = 0; i < k; i++) pads.push(rr(num++, r3(span - i * p), rowX, W, L));
  const b = body / 2;
  const c = 1.0;
  const g = outline(pads, r3(-b + c), b, b, b, b, -b, -b, -b, -b, r3(b - c), r3(-b + c), b);
  g.push(circle(0, r3(b + 0.9), 0.25));
  return make(`PLCC-${n}`, 'ICs (SMD)', 'U', `Plastic leaded chip carrier, ${n} J-leads, 1.27 mm pitch (pin 1 = top centre, CCW)`, pads, g);
}

function sip(n: number): Footprint {
  const pads: PadDef[] = [];
  for (let i = 0; i < n; i++) pads.push(th(i + 1, r3(i * IN), 0, 1.6, 0.8, i === 0 ? 'rect' : 'oval', 2.0));
  return make(`SIP-${n}`, 'ICs (through-hole)', 'U', `Single in-line package / resistor network, ${n} pins, 2.54 mm pitch`, pads, box(-1.27, 1.5, r3((n - 1) * IN + 1.27), -1.5, pads));
}

function dfn(name: string, n: number, pitch: number, rowX: number, padL: number, padW: number, body: number, epW: number, epH: number): Footprint {
  const half = n / 2;
  const top = ((half - 1) * pitch) / 2;
  const pads: PadDef[] = [];
  for (let i = 0; i < half; i++) pads.push(rr(i + 1, -rowX, r3(top - i * pitch), padL, padW));
  for (let i = 0; i < half; i++) pads.push(rr(half + i + 1, rowX, r3(-top + i * pitch), padL, padW));
  pads.push(smd(n + 1, 0, 0, epW, epH));
  const b = body / 2;
  return make(name, 'ICs (SMD)', 'U', `${name}, ${n} pins, ${pitch} mm pitch, exposed pad = pin ${n + 1}`, pads, [...box(-b, b, b, -b, pads), circle(r3(-rowX - padL / 2 - 0.4), r3(top + 0.4), 0.2)]);
}

function sot23(pins: 3 | 5 | 6): Footprint {
  const x = 1.1375;
  let pads: PadDef[];
  if (pins === 3) pads = [smd(1, -x, 0.95, 1.325, 0.6), smd(2, -x, -0.95, 1.325, 0.6), smd(3, x, 0, 1.325, 0.6)];
  else if (pins === 5) pads = [smd(1, -x, 0.95, 1.325, 0.6), smd(2, -x, 0, 1.325, 0.6), smd(3, -x, -0.95, 1.325, 0.6), smd(4, x, -0.95, 1.325, 0.6), smd(5, x, 0.95, 1.325, 0.6)];
  else pads = [smd(1, -x, 0.95, 1.325, 0.6), smd(2, -x, 0, 1.325, 0.6), smd(3, -x, -0.95, 1.325, 0.6), smd(4, x, -0.95, 1.325, 0.6), smd(5, x, 0, 1.325, 0.6), smd(6, x, 0.95, 1.325, 0.6)];
  return {
    name: pins === 3 ? 'SOT-23' : `SOT-23-${pins}`,
    category: 'Transistors & regulators',
    prefix: pins === 3 ? 'Q' : 'U',
    description: `SOT-23 ${pins} pin small outline transistor package`,
    pads,
    graphics: box(-0.7, 1.55, 0.7, -1.55, pads),
    refPos: { x: 0, y: 2.6 },
  };
}

function sc70(pins: 3 | 6): Footprint {
  const x = 0.95;
  const pads =
    pins === 3
      ? [rr(1, -x, 0.65, 0.9, 0.45), rr(2, -x, -0.65, 0.9, 0.45), rr(3, x, 0, 0.9, 0.45)]
      : [rr(1, -x, 0.65, 0.9, 0.4), rr(2, -x, 0, 0.9, 0.4), rr(3, -x, -0.65, 0.9, 0.4), rr(4, x, -0.65, 0.9, 0.4), rr(5, x, 0, 0.9, 0.4), rr(6, x, 0.65, 0.9, 0.4)];
  return make(pins === 3 ? 'SOT-323 (SC-70)' : 'SOT-363 (SC-70-6)', 'Transistors & regulators', pins === 3 ? 'Q' : 'U', `SC-70 ${pins}-pin package, 0.65 mm pitch`, pads, [...box(-0.675, 1.15, 0.675, -1.15, pads), circle(-1.65, 1.15, 0.15)]);
}

function sot89(): Footprint {
  const pads = [rr(1, -1.5, -1.7, 0.9, 1.4), rr(2, 0, -1.7, 0.9, 1.4), rr(3, 1.5, -1.7, 0.9, 1.4), smd(2, 0, 0.6, 1.8, 2.4)];
  return make('SOT-89-3', 'Transistors & regulators', 'Q', 'SOT-89-3 (tab = pin 2)', pads, box(-2.35, 1.35, 2.35, -1.35, pads));
}

function sot143(): Footprint {
  const pads = [rr(1, -1.1, 0.86, 1.1, 1.0), rr(2, -1.1, -0.95, 1.1, 0.6), rr(3, 1.1, -0.95, 1.1, 0.6), rr(4, 1.1, 0.95, 1.1, 0.6)];
  return make('SOT-143', 'Transistors & regulators', 'Q', 'SOT-143 4-pin (pin 1 = wide lead)', pads, [line(-0.25, 1.55, 0.25, 1.55), line(-0.25, -1.55, 0.25, -1.55)]);
}

function sot223(): Footprint {
  return {
    name: 'SOT-223',
    category: 'Transistors & regulators',
    prefix: 'U',
    description: 'SOT-223 regulator package (tab = pin 4)',
    pads: [smd(1, -2.3, -3.15, 1.0, 2.0), smd(2, 0, -3.15, 1.0, 2.0), smd(3, 2.3, -3.15, 1.0, 2.0), smd(4, 0, 3.15, 3.6, 2.0)],
    graphics: [rect(-3.35, 1.85, 3.35, -1.85)],
    refPos: { x: 0, y: 5.2 },
  };
}

/** DPAK / D2PAK style power packages: leads at the bottom, large tab pad at the top. */
function powerPak(name: string, description: string, leadXs: number[], leadNums: string[], leadY: number, leadW: number, leadH: number, tabNum: string, tabY: number, tabW: number, tabH: number, bodyW: number, bodyTop: number, bodyBot: number): Footprint {
  const pads = leadXs.map((x, i) => rr(leadNums[i], x, leadY, leadW, leadH));
  pads.push(smd(tabNum, 0, tabY, tabW, tabH));
  return make(name, 'Transistors & regulators', 'Q', description, pads, box(-bodyW / 2, bodyTop, bodyW / 2, bodyBot, pads));
}

// ---------------------------------------------------------------- connectors

function jstSH(n: number): Footprint {
  const span = (n - 1) * 1.0;
  const pads: PadDef[] = [];
  for (let i = 0; i < n; i++) pads.push(rr(i + 1, r3(-span / 2 + i), 1.94, 0.6, 1.55));
  const mx = r3(span / 2 + 1.3);
  pads.push(rr('MP', -mx, -1.94, 1.2, 1.8), rr('MP', mx, -1.94, 1.2, 1.8));
  const bx = r3(span / 2 + 2.0);
  return make(`JST SH ${n}-pin (SMD)`, 'Connectors', 'J', `JST SH 1.0 mm, ${n} pins, side entry SMD (SM0${n}B-SRSS-TB)`, pads, [...box(-bx, 1.0, bx, -3.0, pads), ...pin1Mark(pads[0])]);
}

function microFit(n: number, rows: 1 | 2): Footprint {
  const per = rows === 1 ? n : n / 2;
  const pads: PadDef[] = [];
  for (let r = 0; r < rows; r++) for (let i = 0; i < per; i++) pads.push(th(r * per + i + 1, r3(i * 3.0), r3(-r * 3.0), 1.7, 1.02, r === 0 && i === 0 ? 'rect' : 'round'));
  const w = (per - 1) * 3.0;
  const yb = rows === 1 ? -3.6 : -6.6;
  return make(`Molex Micro-Fit 3.0 ${rows}x${per}`, 'Connectors', 'J', `Molex Micro-Fit 3.0 vertical header, ${rows} row(s) x ${per}, 3.0 mm pitch (check PCB-lock peg position for your variant)`, pads, box(-2.4, 2.4, r3(w + 2.4), yb, pads));
}

function ffc(n: number): Footprint {
  const span = (n - 1) * 0.5;
  const pads: PadDef[] = [];
  for (let i = 0; i < n; i++) pads.push(rr(i + 1, r3(-span / 2 + i * 0.5), 1.6, 0.3, 1.3));
  const mx = r3(span / 2 + 2.1);
  pads.push(rr('MP', -mx, -1.0, 1.8, 2.2), rr('MP', mx, -1.0, 1.8, 2.2));
  const bx = r3(span / 2 + 2.6);
  return make(`FFC/FPC ${n}-pin 0.5mm`, 'Connectors', 'J', `FFC/FPC connector, ${n} contacts, 0.5 mm pitch, SMD (Hirose FH12 style)`, pads, [...box(-bx, 0.6, bx, -3.2, pads), circle(r3(-span / 2 - 0.6), 2.6, 0.2)]);
}

function usbC16(): Footprint {
  const sig: [string, number, number][] = [
    ['A1', -3.25, 0.6], ['A4', -2.45, 0.6], ['B8', -1.75, 0.3], ['A5', -1.25, 0.3], ['B7', -0.75, 0.3], ['A6', -0.25, 0.3],
    ['A7', 0.25, 0.3], ['B6', 0.75, 0.3], ['A8', 1.25, 0.3], ['B5', 1.75, 0.3], ['B4', 2.45, 0.6], ['B1', 3.25, 0.6],
  ];
  const pads: PadDef[] = sig.map(([n, x, w]) => rr(n, x, 4.045, w, 1.45));
  pads.push(...usbCShell());
  return make('USB-C 16-pin (USB 2.0)', 'Connectors', 'J', 'USB Type-C receptacle, USB 2.0 only, 16 contacts (HRO TYPE-C-31-M-12 style). A1=GND(+B12), A4=VBUS(+B9), B4=VBUS(+A9), B1=GND(+A12), S1 = shell', pads, box(-4.47, 3.3, 4.47, -3.7, pads));
}

function usbCShell(): PadDef[] {
  return [
    slotPad('S1', -4.32, 3.105, 2.1, 1.0, 0.6, 1.7, 90),
    slotPad('S1', 4.32, 3.105, 2.1, 1.0, 0.6, 1.7, 90),
    slotPad('S1', -4.32, -1.075, 1.6, 1.0, 0.6, 1.2, 90),
    slotPad('S1', 4.32, -1.075, 1.6, 1.0, 0.6, 1.2, 90),
    npth(-2.89, 2.605, 0.65),
    npth(2.89, 2.605, 0.65),
  ];
}

function usbC6(): Footprint {
  const sig: [string, number, number][] = [['A12', -2.6, 0.6], ['A9', -1.6, 0.6], ['A5', -0.5, 0.6], ['B5', 0.5, 0.6], ['B9', 1.6, 0.6], ['B12', 2.6, 0.6]];
  const pads: PadDef[] = sig.map(([n, x, w]) => rr(n, x, 4.045, w, 1.45));
  pads.push(...usbCShell());
  return make('USB-C 6-pin (power only)', 'Connectors', 'J', 'USB Type-C receptacle, power only (VBUS, GND, CC1, CC2), S1 = shell. Add 5.1k pull-downs on CC1/CC2 for 5 V sinks', pads, box(-4.47, 3.3, 4.47, -3.7, pads));
}

// ---------------------------------------------------------------- misc helpers

function oscillatorCan(n: 8 | 14): Footprint {
  const nums = n === 8 ? [1, 4, 5, 8] : [1, 7, 8, 14];
  const pads = dipPads(n, 7.62, 1.8, 1.8, 0.9, nums);
  const len = (n / 2 - 1) * IN;
  const g = [...box(-2.2, 2.2, 9.82, r3(-len - 2.2), pads)];
  return make(`Oscillator DIP-${n} can`, 'Crystals & oscillators', 'X', `Crystal oscillator, ${n === 8 ? 'half' : 'full'}-size DIP-${n} metal can (pins ${nums.join(', ')} = EN/NC, GND, OUT, VCC)`, pads, g);
}

function relayDip(name: string, description: string, n: number, nums: number[], bodyL: number, bodyW: number): Footprint {
  const pads = dipPads(n, 7.62, 1.8, 1.8, 1.0, nums);
  const len = (n / 2 - 1) * IN;
  const cy = -len / 2;
  return make(name, 'Relays', 'K', description, pads, box(r3(3.81 - bodyW / 2), r3(cy + bodyL / 2), r3(3.81 + bodyW / 2), r3(cy - bodyL / 2), pads), '5V');
}

function dipSwitch(n: number): Footprint {
  const pads = dipPads(2 * n, 7.62, 1.6, 1.6, 0.8).map((p) => ({ ...p, h: 1.6, w: 1.6, shape: (p.num === '1' ? 'rect' : 'round') as PadShape }));
  const len = (n - 1) * IN;
  const g: Graphic[] = box(-1.9, 1.9, 9.52, r3(-len - 1.9), pads);
  for (let i = 0; i < n; i++) g.push(rect(2.3, r3(-i * IN + 0.6), 5.32, r3(-i * IN - 0.6)), rect(2.3, r3(-i * IN + 0.6), 3.8, r3(-i * IN - 0.6)));
  return make(`DIP switch ${n}`, 'Switches', 'SW', `DIP switch, ${n} positions, 300 mil (switch k connects pin k to pin ${2 * n + 1}-k; ON side = pins 1..${n})`, pads, g);
}

function tact4(name: string, description: string, dx: number, dy: number, pad: number, drill: number, body: number, smdPad?: [number, number]): Footprint {
  // Legs on opposite sides (the longer spacing, dx) are joined inside the switch.
  const pads: PadDef[] = smdPad
    ? [rr(1, -dx / 2, dy / 2, smdPad[0], smdPad[1]), rr(1, dx / 2, dy / 2, smdPad[0], smdPad[1]), rr(2, -dx / 2, -dy / 2, smdPad[0], smdPad[1]), rr(2, dx / 2, -dy / 2, smdPad[0], smdPad[1])]
    : [th(1, 0, 0, pad, drill), th(1, dx, 0, pad, drill), th(2, 0, -dy, pad, drill), th(2, dx, -dy, pad, drill)];
  const cx = smdPad ? 0 : dx / 2;
  const cy = smdPad ? 0 : -dy / 2;
  const b = body / 2;
  return make(name, 'Switches', 'SW', description, pads, [...box(r3(cx - b), r3(cy + b), r3(cx + b), r3(cy - b), pads), circle(cx, cy, r3(b * 0.55))]);
}

function relaySRD(): Footprint {
  const pads = [th(1, 0, 0, 2.6, 1.3, 'rect'), th(2, 1.95, 6.0, 2.6, 1.3), th(5, 1.95, -6.0, 2.6, 1.3), th(3, 14.15, 6.0, 2.6, 1.3), th(4, 14.15, -6.0, 2.6, 1.3)];
  return make('Relay Songle SRD (SPDT)', 'Relays', 'K', 'Songle SRD-xxVDC-SL-C / Sanyou SRD sugar-cube relay, SPDT (1 = COM, 2/5 = coil, 3 = NC, 4 = NO)', pads, box(-1.8, 7.75, 17.2, -7.75, pads), '5V');
}

function module(name: string, description: string, pads: PadDef[], g: Graphic[], prefix = 'MOD'): Footprint {
  return make(name, 'Modules', prefix, description, pads, g);
}

/** Two rows of THT pins (DIP numbering) spaced `row` apart, for breakout modules. */
function moduleDual(n: number, row: number): PadDef[] {
  return dipPads(n, row, 1.7, 1.7, 1.0).map((p) => ({ ...p, shape: (p.num === '1' ? 'rect' : 'round') as PadShape }));
}

function moduleRow(n: number, pitch = IN): PadDef[] {
  const pads: PadDef[] = [];
  for (let i = 0; i < n; i++) pads.push(th(i + 1, r3(i * pitch), 0, 1.7, 1.0, i === 0 ? 'rect' : 'round'));
  return pads;
}

function arduinoUno(): Footprint {
  // Coordinates in mils from the lower-left board corner (R3 layout), Y up.
  const ox = 1000;
  const oy = 100;
  const P = (mx: number, my: number) => [r3(((mx - ox) / 1000) * 25.4), r3(((my - oy) / 1000) * 25.4)] as const;
  const pads: PadDef[] = [];
  let k = 1;
  const row = (xs: number[], y: number) => {
    for (const x of xs) {
      const [px, py] = P(x, y);
      pads.push(th(k, px, py, 1.7, 1.0, k === 1 ? 'rect' : 'round'));
      k++;
    }
  };
  row([1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700], 100); // power: NC IOREF RESET 3V3 5V GND GND VIN
  row([1900, 2000, 2100, 2200, 2300, 2400], 100); // A0..A5
  row([2600, 2500, 2400, 2300, 2200, 2100, 2000, 1900], 2000); // D0..D7
  row([1740, 1640, 1540, 1440, 1340, 1240, 1140, 1040, 940, 840], 2000); // D8..D13 GND AREF SDA SCL
  for (const [x, y] of [[550, 100], [600, 2000], [2600, 1400], [2600, 300]]) {
    const [px, py] = P(x, y);
    pads.push(npth(px, py, 3.2));
  }
  const [x0, y0] = P(0, 0);
  const [x1, y1] = P(2700, 2100);
  const g = [line(x0, y0, r3(x1 - 2.54), y0, x1, r3(y0 + 2.54), x1, r3(y1 - 2.54), r3(x1 - 2.54), y1, x0, y1, x0, y0)];
  return module('Arduino Uno shield', 'Arduino Uno R3 shield: 32 header pins (1-8 power NC/IOREF/RESET/3V3/5V/GND/GND/VIN, 9-14 A0-A5, 15-22 D0-D7, 23-32 D8-D13/GND/AREF/SDA/SCL) + 4 x 3.2 mm holes', pads, g);
}

// ---------------------------------------------------------------- library

export function buildLibrary(): Footprint[] {
  const lib: Footprint[] = [];

  // ---------------- Resistors
  lib.push(axial(300, 3.6, 'Resistor 300 mil', 'R'), axial(400, 6.2, 'Resistor 400 mil', 'R'), axial(500, 6.2, 'Resistor 500 mil', 'R'));
  lib.push(bigAxial(600, 9.0, 3.2, 'Resistor 600 mil', 'R', 1.0, 2.0, 'Resistors', 'Axial lead resistor (1-2 W), 600 mil lead spacing'));
  lib.push(bigAxial(800, 12.0, 4.5, 'Resistor 800 mil', 'R', 1.0, 2.0, 'Resistors', 'Axial lead resistor (2-3 W), 800 mil lead spacing'));
  lib.push(verticalResistor(2.54), verticalResistor(5.08));
  lib.push(pot());
  for (const [n, w, h, x] of [
    ['0402', 0.6, 0.6, 0.5],
    ['0603', 0.8, 0.95, 0.825],
    ['0805', 1.0, 1.45, 0.95],
    ['1206', 1.15, 1.8, 1.475],
    ['1210', 1.15, 2.7, 1.475],
    ['2512', 1.4, 3.35, 2.95],
  ] as const) {
    lib.push(chip(`R ${n}`, w, h, x, 'R', 'Resistors'));
    if (n !== '2512') lib.push(chip(`C ${n}`, w, h, x, 'C', 'Capacitors'));
  }
  lib.push(chip('R 0201', 0.4, 0.4, 0.33, 'R', 'Resistors'), chip('C 0201', 0.4, 0.4, 0.33, 'C', 'Capacitors'));
  lib.push(chip('R 2010', 1.2, 2.65, 2.3, 'R', 'Resistors'), chip('C 1812', 1.4, 3.4, 2.1, 'C', 'Capacitors'));
  lib.push(make('LDR 5mm', 'Resistors', 'R', 'Light dependent resistor (GL55xx), 5 mm, 3.4 mm pitch', [th(1, 0, 0, 1.6, 0.8), th(2, 3.4, 0, 1.6, 0.8)], [arc(1.7, 0, 2.75, 30, 150), arc(1.7, 0, 2.75, 210, 330)], 'GL5528'));
  // Potentiometers
  for (const [name, desc] of [
    ['Potentiometer RV09 (vertical)', 'RV09 9 mm rotary potentiometer, vertical, 2.5 mm pitch, 2 mounting tabs'],
    ['Potentiometer Alps RK09K (vertical)', 'Alps RK09K 9 mm rotary potentiometer, vertical, 2.5 mm pitch, 2 mounting tabs'],
  ] as const) {
    const pads = [th(1, 0, 0, 1.8, 1.0, 'rect'), th(2, 2.5, 0, 1.8, 1.0), th(3, 5.0, 0, 1.8, 1.0), slotPad('MP', -1.9, 7.0, 2.8, 1.8, 1.2, 2.4, 90), slotPad('MP', 6.9, 7.0, 2.8, 1.8, 1.2, 2.4, 90)];
    lib.push(make(name, 'Resistors', 'RV', `${desc} (pin 2 = wiper)`, pads, [...box(-2.25, 12.5, 7.25, 1.5, pads), circle(2.5, 7.0, 3.0)], '10k'));
  }
  {
    const pads = [th(1, 0, 0, 2.4, 1.3, 'rect'), th(2, 5.0, 0, 2.4, 1.3), th(3, 10.0, 0, 2.4, 1.3)];
    lib.push(make('Potentiometer 16mm (PCB)', 'Resistors', 'RV', '16 mm rotary potentiometer, PCB pins at 5 mm pitch, shaft centre 9.5 mm behind the pins (pin 2 = wiper)', pads, [circle(5.0, 9.5, 8.0)], '10k'));
  }

  // ---------------- Capacitors
  lib.push(ceramicCap(2.54), ceramicCap(5.08), discCap(7.5, 9.0, 4.0));
  lib.push(electrolytic(5, 2), electrolytic(6.3, 2.5), electrolytic(8, 3.5), electrolytic(10, 5));
  lib.push(electrolytic(12.5, 5), electrolytic(16, 7.5), electrolytic(18, 7.5));
  lib.push(filmCap(5, 7.2, 3.0), filmCap(7.5, 10.0, 4.0), filmCap(10, 13.0, 5.0), filmCap(15, 18.0, 6.0));
  lib.push(smdElectrolytic(4, 5.4, 1.7, 2.2, 1.6), smdElectrolytic(5, 5.4, 2.2, 2.6, 1.6), smdElectrolytic(6.3, 5.4, 2.7, 3.0, 1.6), smdElectrolytic(6.3, 7.7, 2.7, 3.0, 1.6), smdElectrolytic(8, 10, 3.3, 3.8, 2.5), smdElectrolytic(10, 10, 4.0, 4.4, 2.5));
  lib.push(tantalum('A', '3216', 1.45, 1.6, 1.45, 3.2, 1.6), tantalum('B', '3528', 1.55, 1.6, 2.3, 3.5, 2.8), tantalum('C', '6032', 2.45, 2.2, 2.3, 6.0, 3.2), tantalum('D', '7343', 3.15, 2.3, 2.6, 7.3, 4.3));

  // ---------------- Inductors
  lib.push(chip('L 0603', 0.8, 0.95, 0.825, 'L', 'Inductors'), chip('L 0805', 1.0, 1.45, 0.95, 'L', 'Inductors'), chip('L 1206', 1.15, 1.8, 1.475, 'L', 'Inductors'));
  lib.push(chip('Ferrite bead 0603', 0.8, 0.95, 0.825, 'FB', 'Inductors'), chip('Ferrite bead 0805', 1.0, 1.45, 0.95, 'FB', 'Inductors'));
  lib.push(smd2('Inductor CD54 (5.8x5.2)', 'Inductors', 'L', 'Sumida CD54-style SMD power inductor, 5.8 x 5.2 mm', 5.8, 5.2, 2.05, 1.9, 2.6, '10uH'));
  lib.push(smd2('Inductor SMD 4x4', 'Inductors', 'L', 'Shielded SMD power inductor 4 x 4 mm (NR4018 / SRN4018 class)', 4.0, 4.0, 1.55, 1.3, 3.6, '10uH'));
  lib.push(smd2('Inductor SMD 6x6', 'Inductors', 'L', 'Shielded SMD power inductor 6 x 6 mm (NR6045 / SRN6045 class)', 6.0, 6.0, 2.2, 2.0, 5.4, '22uH'));
  lib.push(smd2('Inductor SMD 10x10', 'Inductors', 'L', 'Shielded SMD power inductor 10 x 10 mm (SRP1038 / CDRH104R class) - check land pattern', 10.0, 10.0, 4.0, 2.6, 4.0, '33uH'));
  lib.push(smd2('Inductor SMD 12x12', 'Inductors', 'L', 'Shielded SMD power inductor 12 x 12 mm (SRR1260 class) - check land pattern', 12.0, 12.0, 4.9, 2.8, 5.0, '47uH'));
  lib.push(radialInductor(6, 3.5), radialInductor(9, 5), radialInductor(12, 5));
  lib.push(rename(axial(400, 6.2, 'Inductor axial 400 mil', 'L', 0.8, 1.6, 'Inductors'), 'Inductor axial 400 mil', 'Inductors', 'L', 'Axial inductor / choke, 400 mil lead spacing'));

  // ---------------- Fuses & protection
  {
    const pads = [th(1, 0, 0, 3.0, 1.7), th(1, 6.76, 0, 3.0, 1.7), th(2, 16.35, 0, 3.0, 1.7), th(2, 23.11, 0, 3.0, 1.7)];
    lib.push(make('Fuse holder 5x20 clips', 'Fuses & protection', 'F', 'Pair of PCB fuse clips for 5 x 20 mm glass fuses (Keystone 3517 style, legs inline)', pads, box(-1.8, 3.2, 24.91, -3.2, pads), '1A'));
  }
  lib.push(rename(chip('Fuse 1206', 1.15, 1.8, 1.475, 'F', 'Fuses & protection'), 'Fuse 1206', 'Fuses & protection', 'F', 'SMD chip fuse, 1206'));
  lib.push(rename(chip('PTC 1206', 1.15, 1.8, 1.475, 'F', 'Fuses & protection'), 'PTC 1206', 'Fuses & protection', 'F', 'Resettable PTC fuse (polyfuse), 1206'));
  lib.push(rename(chip('PTC 1812', 1.5, 3.4, 2.1, 'F', 'Fuses & protection'), 'PTC 1812', 'Fuses & protection', 'F', 'Resettable PTC fuse (polyfuse), 1812'));
  {
    const pads = [th(1, 0, 0, 2.0, 1.0), th(2, 5.08, 0, 2.0, 1.0)];
    lib.push(make('PTC radial 5.08mm', 'Fuses & protection', 'F', 'Radial resettable PTC fuse (RXEF / MF-R), 5.08 mm pitch', pads, box(-2.0, 1.8, 7.08, -1.8, pads), '500mA'));
  }

  // ---------------- Diodes & LEDs
  lib.push(diodeAxial(300, 'Diode DO-35', 0.8, 1.6, 3.6), diodeAxial(400, 'Diode DO-41', 1.0, 2.0, 5.0));
  lib.push(diodeAxial(500, 'Diode DO-15', 1.2, 2.2, 7.0, 3.6), diodeAxial(600, 'Diode DO-201', 1.5, 2.6, 9.5, 5.3));
  lib.push(led(3), led(5));
  lib.push(chip('LED 0603', 0.8, 0.95, 0.825, 'D', 'Diodes & LEDs', true), chip('LED 0805', 1.0, 1.45, 0.95, 'D', 'Diodes & LEDs', true));
  lib.push(chip('LED 0402', 0.6, 0.6, 0.5, 'D', 'Diodes & LEDs', true), chip('LED 1206', 1.15, 1.8, 1.475, 'D', 'Diodes & LEDs', true));
  lib.push(chip('LED PLCC-2 (3528)', 1.4, 2.4, 1.5, 'D', 'Diodes & LEDs', true));
  lib.push(chip('SOD-123', 0.9, 1.2, 1.65, 'D', 'Diodes & LEDs', true), chip('SMA (DO-214AC)', 1.5, 1.7, 2.0, 'D', 'Diodes & LEDs', true));
  lib.push(chip('SOD-323', 0.6, 0.5, 1.15, 'D', 'Diodes & LEDs', true), chip('SOD-523', 0.5, 0.45, 0.75, 'D', 'Diodes & LEDs', true));
  lib.push(chip('MiniMELF (SOD-80)', 1.3, 1.75, 1.75, 'D', 'Diodes & LEDs', true), chip('MELF (DO-213AB)', 1.5, 2.6, 2.45, 'D', 'Diodes & LEDs', true));
  lib.push(chip('SMB (DO-214AA)', 2.5, 2.3, 2.15, 'D', 'Diodes & LEDs', true), chip('SMC (DO-214AB)', 2.5, 3.3, 3.4, 'D', 'Diodes & LEDs', true));
  {
    // Bridge rectifiers: pad numbers by function: 1 = +, 2 = ~, 3 = -, 4 = ~
    const pads = [th(1, 0, 0, 1.8, 1.0, 'rect'), th(2, 0, -5.08, 1.8, 1.0), th(3, 7.62, -5.08, 1.8, 1.0), th(4, 7.62, 0, 1.8, 1.0)];
    lib.push(make('Bridge rectifier DIP-4 (DB10x)', 'Diodes & LEDs', 'D', 'Bridge rectifier DB10x / DF0xM, 4-pin DIP, 7.62 x 5.08 mm (1 = +, 2 = ~, 3 = -, 4 = ~; verify against the datasheet)', pads, [...box(-1.5, 1.5, 9.12, -6.58, pads), line(-2.9, 0, -2.1, 0), line(-2.5, 0.4, -2.5, -0.4)], 'DB107'));
    const inline = (name: string, pitch: number, drill: number, pad: number, L: number, T: number, val: string) => {
      const xs = [0, pitch, 2 * pitch, 3 * pitch].map(r3);
      const ps = [th(1, xs[0], 0, pad, drill, 'rect'), th(2, xs[1], 0, pad, drill), th(4, xs[2], 0, pad, drill), th(3, xs[3], 0, pad, drill)];
      const cx = r3((3 * pitch) / 2);
      return make(name, 'Diodes & LEDs', 'D', `${name}: inline + ~ ~ - (pads numbered 1 = +, 2/4 = ~, 3 = -), ${pitch} mm pitch`, ps, box(r3(cx - L / 2), r3(T / 2), r3(cx + L / 2), r3(-T / 2), ps), val);
    };
    lib.push(inline('Bridge rectifier KBP', 3.81, 1.1, 2.0, 14.2, 3.6, 'KBP206'), inline('Bridge rectifier GBU', 5.08, 1.3, 2.4, 22.0, 3.8, 'GBU4J'));
  }
  {
    const pads = [rr(1, -2.45, 1.65, 1.5, 1.0), rr(2, -2.45, -1.65, 1.5, 1.0), rr(3, 2.45, -1.65, 1.5, 1.0), rr(4, 2.45, 1.65, 1.5, 1.0)];
    lib.push(make('WS2812B (5050)', 'Diodes & LEDs', 'D', 'WS2812B / SK6812 addressable RGB LED, 5 x 5 mm (1 = VDD, 2 = DOUT, 3 = VSS, 4 = DIN)', pads, [...box(-2.5, 2.5, 2.5, -2.5, pads), circle(-3.7, 2.75, 0.2)], 'WS2812B'));
  }
  lib.push(ledMultiPin('LED 5mm bicolour (3-pin)', '5 mm bicolour LED, 3 pins, 2.54 mm pitch (typ. 1 = anode 1, 2 = common cathode, 3 = anode 2)', 3, IN, 1.6, 1.9, 0.9));
  lib.push(ledMultiPin('LED 5mm RGB (4-pin)', '5 mm RGB LED, 4 pins, 1.27 mm pitch (1 = R, 2 = common (longest lead), 3 = G, 4 = B)', 4, 1.27, 1.05, 1.8, 0.7));
  lib.push(sevenSegment(), barGraph10());

  // ---------------- Transistors & regulators
  lib.push(to92(), to220(), sot23(3), sot23(5), sot23(6), sot223());
  lib.push(to92Narrow(), to126(), to220Horizontal(), to220_5(), to247());
  lib.push(sc70(3), sc70(6), sot89(), sot143());
  lib.push(powerPak('TO-252 (DPAK)', 'TO-252 / DPAK (tab = pin 2)', [-2.28, 2.28], ['1', '3'], -4.2, 1.2, 2.2, '2', 2.1, 5.8, 6.4, 6.6, 5.6, -2.6));
  lib.push(powerPak('TO-263 (D2PAK)', 'TO-263 / D2PAK (tab = pin 2)', [-2.54, 2.54], ['1', '3'], -5.8, 1.1, 3.6, '2', 3.375, 10.8, 9.4, 10.4, 8.4, -3.0));
  lib.push(powerPak('TO-263-5 (D2PAK-5)', 'TO-263-5 / D2PAK-5 (tab = pin 3, e.g. LM2596S)', [-3.4, -1.7, 0, 1.7, 3.4], ['1', '2', '3', '4', '5'], -5.8, 1.0, 3.6, '3', 3.375, 10.8, 9.4, 10.4, 8.4, -3.0));
  lib.push(dfn('DFN-8 (3x3, 0.65mm)', 8, 0.65, 1.45, 0.8, 0.35, 3.0, 1.6, 2.4));

  // ---------------- ICs (through-hole)
  for (const n of [4, 6, 8, 14, 16, 18, 20, 22, 24, 28]) lib.push(dip(n, 300));
  for (const n of [24, 28, 32, 40, 48]) lib.push(dip(n, 600));
  for (let n = 3; n <= 12; n++) lib.push(sip(n));

  // ---------------- ICs (SMD)
  for (const n of [8, 14, 16]) lib.push(gullwing(`SOIC-${n}`, n, 1.27, 2.475, 1.95, 0.6, 3.9));
  lib.push(gullwing('SOIC-8 (exposed pad)', 8, 1.27, 2.475, 1.95, 0.6, 3.9, 'U', '', [2.4, 3.1]));
  for (const n of [16, 18, 20, 24, 28]) lib.push(gullwing(`SOIC-${n} wide (7.5mm)`, n, 1.27, 4.65, 2.05, 0.6, 7.5, 'U', `SOIC-${n} wide body (7.5 mm, 300 mil), 1.27 mm pitch`));
  for (const n of [8, 14, 16, 20, 24, 28]) lib.push(gullwing(`TSSOP-${n}`, n, 0.65, 2.86, 1.5, 0.45, 4.4));
  lib.push(gullwing('TSSOP-38', 38, 0.5, 2.86, 1.5, 0.3, 4.4, 'U', 'TSSOP-38, 4.4 mm body, 0.5 mm pitch'));
  lib.push(gullwing('TSSOP-48', 48, 0.5, 3.7, 1.5, 0.3, 6.1, 'U', 'TSSOP-48, 6.1 mm body, 0.5 mm pitch'));
  for (const n of [16, 20, 24, 28]) lib.push(gullwing(`SSOP-${n}`, n, 0.65, 3.6, 1.75, 0.45, 5.3, 'U', `SSOP-${n}, 5.3 mm body (209 mil), 0.65 mm pitch`));
  lib.push(gullwing('MSOP-8', 8, 0.65, 2.2, 1.45, 0.42, 3.0), gullwing('MSOP-10', 10, 0.5, 2.2, 1.45, 0.3, 3.0));
  lib.push(gullwing('SOP-4 (1.27mm)', 4, 1.27, 3.2, 1.5, 0.8, 4.4, 'U', 'SOP-4 optocoupler package (TLP291 / LTV-357T style), 1.27 mm pitch'));
  lib.push(gullwing('SMD-4 (2.54mm)', 4, 2.54, 4.6, 2.0, 1.5, 6.5, 'U', 'DIP-4 with gull-wing leads (PC817 S-type), 2.54 mm pitch'));
  lib.push(quad('LQFP-32 (7x7, 0.8mm)', 32, 0.8, 4.25, 1.5, 0.55, 7), quad('LQFP-44 (10x10, 0.8mm)', 44, 0.8, 5.7, 1.5, 0.55, 10));
  lib.push(quad('LQFP-48 (7x7, 0.5mm)', 48, 0.5, 4.16, 1.5, 0.3, 7), quad('LQFP-64 (10x10, 0.5mm)', 64, 0.5, 5.66, 1.5, 0.3, 10));
  lib.push(quad('LQFP-100 (14x14, 0.5mm)', 100, 0.5, 7.65, 1.5, 0.3, 14), quad('LQFP-144 (20x20, 0.5mm)', 144, 0.5, 10.65, 1.5, 0.3, 20));
  lib.push(quad('TQFP-32 (7x7, 0.8mm)', 32, 0.8, 4.2, 1.55, 0.5, 7), quad('TQFP-44 (10x10, 0.8mm)', 44, 0.8, 5.7, 1.5, 0.55, 10));
  lib.push(quad('QFN-16 (3x3, 0.5mm)', 16, 0.5, 1.45, 0.8, 0.28, 3, 1.7), quad('QFN-20 (4x4, 0.5mm)', 20, 0.5, 1.95, 0.8, 0.28, 4, 2.6));
  lib.push(quad('QFN-32 (5x5, 0.5mm)', 32, 0.5, 2.45, 0.8, 0.28, 5, 3.4));
  lib.push(quad('QFN-24 (4x4, 0.5mm)', 24, 0.5, 1.95, 0.8, 0.28, 4, 2.6), quad('QFN-28 (5x5, 0.5mm)', 28, 0.5, 2.45, 0.8, 0.28, 5, 3.1));
  lib.push(quad('QFN-40 (6x6, 0.5mm)', 40, 0.5, 2.95, 0.8, 0.28, 6, 4.1), quad('QFN-48 (7x7, 0.5mm)', 48, 0.5, 3.45, 0.8, 0.28, 7, 5.1));
  lib.push(quad('QFN-56 (8x8, 0.5mm)', 56, 0.5, 3.95, 0.8, 0.28, 8, 6.0), quad('QFN-64 (9x9, 0.5mm)', 64, 0.5, 4.45, 0.8, 0.28, 9, 7.1));
  lib.push(plcc(28, 5.3, 11.5), plcc(44, 7.75, 16.6));

  // ---------------- Connectors
  for (let n = 1; n <= 40; n++) lib.push(header(n, 1));
  for (let n = 1; n <= 40; n++) lib.push(header(n, 2));
  for (const n of [2, 3, 4, 6]) lib.push(header(n, 1, 2.0));
  for (const n of [5, 8, 10]) lib.push(header(n, 1, 2.0));
  for (let n = 2; n <= 20; n++) lib.push(header(n, 1, 1.27));
  for (let n = 2; n <= 20; n++) lib.push(header(n, 2, 1.27));
  for (let n = 1; n <= 20; n++) lib.push(headerRightAngle(n, 1));
  for (let n = 2; n <= 20; n++) lib.push(headerRightAngle(n, 2));
  for (let n = 1; n <= 20; n++) lib.push(femaleHeader(n, 1));
  for (let n = 2; n <= 20; n++) lib.push(femaleHeader(n, 2));
  for (const n of [5, 7, 8, 10, 13, 20]) lib.push(idcBox(n));
  for (let n = 2; n <= 8; n++) lib.push(inlineConnector(`JST XH ${n}-pin`, `JST XH 2.5 mm vertical header (B${n}B-XH-A), ${n} pins`, n, 2.5, 1.7, 2.0, 0.95, -2.45, 2.35, 2.45, -3.4));
  for (let n = 2; n <= 8; n++) lib.push(inlineConnector(`JST PH ${n}-pin`, `JST PH 2.0 mm vertical header (B${n}B-PH-K), ${n} pins`, n, 2.0, 1.2, 1.75, 0.75, -1.95, 1.7, 1.95, -4.5));
  for (let n = 2; n <= 6; n++) lib.push(jstSH(n));
  for (let n = 2; n <= 6; n++) lib.push(inlineConnector(`Molex KK-254 ${n}-pin`, `Molex KK 254 (2.54 mm) vertical friction-lock header, ${n} pins`, n, IN, 1.74, 2.2, 1.2, -1.27 - 0.27, 3.02, 1.27 + 0.27, -2.98));
  for (let n = 2; n <= 8; n++) lib.push(microFit(n, 1));
  for (const n of [2, 4, 6, 8]) lib.push(microFit(n, 2));
  for (const n of [2, 3]) lib.push(screwTerminal(n, 5.08));
  for (const n of [2, 3, 4]) lib.push(screwTerminal(n, 3.5));
  for (const n of [4, 5, 6]) lib.push(screwTerminal(n, 5.08));
  for (const n of [5, 6]) lib.push(screwTerminal(n, 3.5));
  for (const n of [2, 3, 4, 5, 6]) lib.push(screwTerminal(n, 5.0), screwTerminal(n, 2.54));
  {
    const pads = [slotPad(1, 0, 0, 3.5, 3.5, 1.0, 3.0, 90, 'rect'), slotPad(2, -6.0, 0, 3.5, 3.5, 1.0, 3.0, 90, 'oval'), slotPad(3, -3.0, -4.7, 3.5, 3.5, 1.0, 3.0, 0, 'oval')];
    lib.push(make('DC barrel jack 2.1mm (PJ-002A)', 'Connectors', 'J', 'DC power jack 5.5/2.1 mm, horizontal THT with slotted pins, opening towards -x (1 = centre pin, 2 = sleeve, 3 = sleeve switch)', pads, box(-13.7, 4.5, 0.8, -4.5, pads)));
  }
  {
    const pads = [rr(1, -4.6, 3.65, 1.2, 2.0), rr(4, 2.6, 3.65, 1.2, 2.0), rr(2, -1.2, -3.65, 1.2, 2.0), rr(3, 4.6, -3.65, 1.2, 2.0), npth(-3.5, 0, 1.2), npth(3.5, 0, 1.2)];
    lib.push(make('Audio jack 3.5mm (PJ-320A)', 'Connectors', 'J', '3.5 mm stereo jack PJ-320A, SMD with 2 pegs, opening towards -x (1 = sleeve, 2 = ring, 3 = tip, 4 = switch) - approximate, verify against your part', pads, [...box(-6.0, 3.0, 6.0, -3.0, pads), rect(-8.0, 1.8, -6.0, -1.8)]));
  }
  {
    const pads = [th(1, 0, 0, 1.6, 0.92, 'rect'), th(2, 0, -2.5, 1.6, 0.92), th(3, 2.0, -2.5, 1.6, 0.92), th(4, 2.0, 0, 1.6, 0.92), th('S', 4.71, 4.77, 3.0, 2.3), th('S', 4.71, -7.27, 3.0, 2.3)];
    lib.push(make('USB-B (THT)', 'Connectors', 'J', 'USB 2.0 type B receptacle, horizontal THT, opening towards +x (1 VBUS, 2 D-, 3 D+, 4 GND, S shell)', pads, box(-1.9, 4.75, 14.6, -7.25, pads)));
  }
  {
    const pads = [th(1, 0, 0, 1.6, 0.92, 'rect'), th(2, 2.5, 0, 1.6, 0.92), th(3, 4.5, 0, 1.6, 0.92), th(4, 7.0, 0, 1.6, 0.92), th('S', -3.07, -2.7, 3.0, 2.3), th('S', 10.07, -2.7, 3.0, 2.3)];
    lib.push(make('USB-A receptacle (THT)', 'Connectors', 'J', 'USB 2.0 type A receptacle, horizontal THT, opening towards -y (1 VBUS, 2 D-, 3 D+, 4 GND, S shell)', pads, box(-3.75, 1.6, 10.75, -12.5, pads)));
  }
  {
    const pads: PadDef[] = [];
    for (let i = 0; i < 5; i++) pads.push(rr(i + 1, r3(-1.6 + i * 0.8), 2.95, 0.5, 2.25));
    pads.push(rr('S', -4.45, 2.85, 2.0, 2.5), rr('S', 4.45, 2.85, 2.0, 2.5), rr('S', -4.45, -2.6, 2.0, 2.5), rr('S', 4.45, -2.6, 2.0, 2.5), npth(-2.2, 0.4, 0.9), npth(2.2, 0.4, 0.9));
    lib.push(make('USB Mini-B (SMD)', 'Connectors', 'J', 'USB Mini-B receptacle, SMD, opening towards -y (1 VBUS, 2 D-, 3 D+, 4 ID, 5 GND, S shell)', pads, box(-3.85, 4.5, 3.85, -4.6, pads)));
  }
  {
    const pads: PadDef[] = [];
    for (let i = 0; i < 5; i++) pads.push(rr(i + 1, r3(-1.3 + i * 0.65), 2.7, 0.4, 1.35));
    pads.push(slotPad('S', -3.65, 2.35, 1.85, 1.05, 0.65, 1.25, 90), slotPad('S', 3.65, 2.35, 1.85, 1.05, 0.65, 1.25, 90));
    pads.push(slotPad('S', -3.65, -0.85, 2.1, 1.2, 0.7, 1.5, 90), slotPad('S', 3.65, -0.85, 2.1, 1.2, 0.7, 1.5, 90));
    pads.push(rr('S', -1.2, 0.2, 1.9, 1.9), rr('S', 1.2, 0.2, 1.9, 1.9));
    lib.push(make('USB Micro-B (SMD, shell slots)', 'Connectors', 'J', 'USB Micro-B receptacle, SMD contacts with slotted THT shell legs, opening towards -y (1 VBUS, 2 D-, 3 D+, 4 ID, 5 GND, S shell)', pads, box(-3.75, 3.2, 3.75, -2.2, pads)));
  }
  lib.push(usbC16(), usbC6());
  {
    const pads: PadDef[] = [];
    for (let i = 0; i < 8; i++) pads.push(th(i + 1, r3(i * 1.02), i % 2 ? -2.54 : 0, 1.5, 0.9, i === 0 ? 'rect' : 'round'));
    pads.push(npth(-2.145, -6.35, 3.25), npth(9.285, -6.35, 3.25), th('S', -4.18, -3.3, 2.4, 1.6), th('S', 11.32, -3.3, 2.4, 1.6));
    lib.push(make('RJ45 (THT, no magnetics)', 'Connectors', 'J', 'RJ45 8P8C modular jack, horizontal THT, no magnetics, opening towards -y (1-8, S shield)', pads, box(-4.38, 2.5, 11.52, -18.5, pads)));
  }
  {
    const pads = [rr(1, 0, -2.0, 1.5, 4.0), rr(2, -2.55, -2.0, 1.5, 4.0), rr(2, 2.55, -2.0, 1.5, 4.0), { ...rr(2, -2.55, -2.0, 1.5, 4.0), side: 'bottom' as const }, { ...rr(2, 2.55, -2.0, 1.5, 4.0), side: 'bottom' as const }];
    lib.push(make('SMA edge-mount', 'Connectors', 'J', 'SMA jack, edge launch; origin on the board edge (body sticks out towards +y), ground legs on both sides', pads, [line(-3.3, 0.4, 3.3, 0.4)]));
  }
  {
    const pads = [th(1, 0, 0, 2.0, 1.5), th(2, -2.54, 2.54, 2.3, 1.7), th(2, 2.54, 2.54, 2.3, 1.7), th(2, -2.54, -2.54, 2.3, 1.7), th(2, 2.54, -2.54, 2.3, 1.7)];
    lib.push(make('SMA vertical (THT)', 'Connectors', 'J', 'SMA jack, vertical through-hole (1 = signal, 2 = ground)', pads, box(-3.2, 3.2, 3.2, -3.2, pads)));
  }
  {
    const pads = [rr(1, 0, 1.5, 1.0, 1.05), rr(2, -1.475, 0, 1.05, 2.2), rr(2, 1.475, 0, 1.05, 2.2)];
    lib.push(make('U.FL (Hirose)', 'Connectors', 'J', 'Hirose U.FL-R-SMT-1 coaxial connector (1 = signal, 2 = ground)', pads, box(-1.5, 1.3, 1.5, -1.3, pads)));
  }
  {
    const pads: PadDef[] = [];
    for (let i = 0; i < 8; i++) pads.push(rr(i + 1, r3(-3.85 + i * 1.1), 5.2, 0.7, 1.6));
    pads.push(rr('CD', 5.6, 5.2, 0.7, 1.6), rr('S', -6.9, 6.1, 1.4, 1.8), rr('S', 6.9, 6.1, 1.4, 1.8), rr('S', -6.9, -5.9, 1.4, 1.8), rr('S', 6.9, -5.9, 1.4, 1.8));
    lib.push(make('microSD socket (push-push)', 'Connectors', 'J', 'microSD card socket, push-push, SMD, card inserted from -y (1 DAT2, 2 CD/DAT3, 3 CMD, 4 VDD, 5 CLK, 6 VSS, 7 DAT0, 8 DAT1, CD switch, S shell) - generic, verify against your part', pads, box(-7.0, 7.5, 7.0, -7.5, pads)));
  }
  {
    const pads = [th(1, 0, 0, 2.5, 1.2, 'rect'), th(2, 20.0, 0, 2.5, 1.2)];
    lib.push(make('CR2032 holder (THT)', 'Connectors', 'BT', 'CR2032 coin cell holder, THT (1 = +, 2 = -), pins 20 mm apart (MPD BA2032 style) - verify', pads, [circle(10.0, 0, 11.6)], 'CR2032'));
    const sp = [rr(1, -14.2, 0, 2.5, 5.0), rr(1, 14.2, 0, 2.5, 5.0), { ...smd(2, 0, 0, 16.0, 16.0, 'round') }];
    lib.push(make('CR2032 holder (SMD)', 'Connectors', 'BT', 'CR2032 coin cell holder, SMD (Keystone 3034 / MPD BU2032SM style): 1 = + tabs, 2 = - contact pad under the cell', sp, [circle(0, 0, 10.6)], 'CR2032'));
  }
  for (const n of [2, 3]) {
    const pads: PadDef[] = [];
    for (let i = 0; i < n; i++) pads.push(th(i + 1, r3(i * 5.08), 0, 2.6, 1.3, i === 0 ? 'rect' : 'round'));
    lib.push(make(`Wire pads ${n} (5.08mm)`, 'Connectors', 'J', `${n} solder pads for wires, 1.3 mm holes, 5.08 mm pitch`, pads, []));
  }
  lib.push(make('Test point 1.0mm SMD', 'Mechanical', 'TP', 'Round SMD test point, 1.0 mm', [smd(1, 0, 0, 1.0, 1.0, 'round')], [circle(0, 0, 0.85)], ''));
  lib.push(make('Test point 2.0mm SMD', 'Mechanical', 'TP', 'Round SMD test point, 2.0 mm', [smd(1, 0, 0, 2.0, 2.0, 'round')], [circle(0, 0, 1.35)], ''));
  lib.push(make('Test point THT 1.0mm', 'Mechanical', 'TP', 'Through-hole test point / wire loop (Keystone 5000 series), 1.0 mm drill', [th(1, 0, 0, 2.0, 1.0)], [circle(0, 0, 1.4)], ''));
  lib.push(make('Test point THT 1.6mm', 'Mechanical', 'TP', 'Through-hole test point for probe hooks / turret, 1.6 mm drill', [th(1, 0, 0, 2.8, 1.6)], [circle(0, 0, 1.8)], ''));
  {
    const pads = header(5, 2, 1.27).pads;
    lib.push(make('SWD/JTAG 2x5 1.27mm', 'Connectors', 'J', 'ARM Cortex debug connector, 2x5 1.27 mm (1 VTref, 2 SWDIO, 3 GND, 4 SWCLK, 5 GND, 6 SWO, 7 KEY, 8 TDI, 9 GND, 10 nRESET)', pads, [...box(-2.8, 1.9, 4.07, -6.98, pads), ...pin1Mark(pads[0])]));
  }
  for (const n of [10, 20, 24, 30, 40]) lib.push(ffc(n));

  // ---------------- Switches
  lib.push(tactSwitch());
  lib.push(tact4('Tactile switch 12x12', '12 x 12 mm through-hole push button (pads with the same number are joined inside)', 12.5, 5.0, 2.3, 1.3, 12.0));
  lib.push(tact4('Tactile switch 6x6 SMD', '6 x 6 mm SMD push button, 4 pads (pads with the same number are joined inside)', 7.95, 4.5, 0, 0, 6.0, [1.55, 1.3]));
  lib.push(tact4('Tactile switch 4x4 SMD', '4 x 4 mm SMD push button, 4 pads (pads with the same number are joined inside)', 5.0, 2.4, 0, 0, 4.0, [1.1, 0.9]));
  {
    const pads = [rr(1, -3.55, 0, 1.6, 1.4), rr(2, 3.55, 0, 1.6, 1.4)];
    lib.push(make('Tactile switch 3x6 SMD', 'Switches', 'SW', '3 x 6 mm SMD push button, 2 terminals', pads, [...box(-3.0, 1.75, 3.0, -1.75, pads), rect(-1.2, 0.8, 1.2, -0.8)]));
  }
  {
    const pads = [th(1, 0, 0, 1.5, 0.9, 'rect'), th(2, 2.0, 0, 1.5, 0.9), th(3, 4.0, 0, 1.5, 0.9), slotPad('MP', -2.1, 0, 2.4, 1.6, 1.0, 1.8, 90), slotPad('MP', 6.1, 0, 2.4, 1.6, 1.0, 1.8, 90)];
    lib.push(make('Slide switch SS12D00 (SPDT)', 'Switches', 'SW', 'SS12D00 miniature slide switch, SPDT, 2.0 mm pitch, slotted mounting legs (2 = common)', pads, [...box(-2.25, 1.75, 6.25, -1.75, pads), rect(1.0, 3.5, 3.0, 1.9)]));
  }
  {
    const p3 = [th(1, 0, 0, 2.8, 1.6, 'rect'), th(2, 4.7, 0, 2.8, 1.6), th(3, 9.4, 0, 2.8, 1.6)];
    lib.push(make('Toggle switch MTS-102 (SPDT)', 'Switches', 'SW', 'Miniature toggle switch MTS-102, SPDT, 4.7 mm pitch (2 = common)', p3, box(-2.0, 4.0, 11.4, -4.0, p3)));
    const p6 = [...p3, th(4, 0, -4.7, 2.8, 1.6), th(5, 4.7, -4.7, 2.8, 1.6), th(6, 9.4, -4.7, 2.8, 1.6)];
    lib.push(make('Toggle switch MTS-202 (DPDT)', 'Switches', 'SW', 'Miniature toggle switch MTS-202, DPDT, 4.7 mm grid (2 and 5 = commons)', p6, box(-2.0, 4.0, 11.4, -8.7, p6)));
  }
  for (const n of [2, 4, 8]) lib.push(dipSwitch(n));
  {
    const pads = [th('A', 0, 0, 1.8, 1.0, 'rect'), th('C', 2.5, 0, 1.8, 1.0), th('B', 5.0, 0, 1.8, 1.0), th('S1', 0, 14.5, 1.8, 1.0), th('S2', 5.0, 14.5, 1.8, 1.0), slotPad('MP', -3.2, 7.5, 3.4, 2.2, 1.5, 2.8, 90), slotPad('MP', 8.2, 7.5, 3.4, 2.2, 1.5, 2.8, 90)];
    lib.push(make('Rotary encoder EC11', 'Switches', 'SW', 'Alps EC11 rotary encoder with push switch, vertical (A/C/B encoder, S1/S2 switch, MP mounting tabs)', pads, [...box(-3.5, 13.5, 8.5, 1.5, pads), circle(2.5, 7.5, 3.0)]));
  }

  // ---------------- Relays
  lib.push(relaySRD());
  lib.push(relayDip('Relay HK19F (DPDT)', 'HK19F / similar signal relay, DPDT, DIP-16 positions (1/16 coil, 4/13 COM, 6/11 NC, 8/9 NO)', 16, [1, 4, 6, 8, 9, 11, 13, 16], 20.2, 9.9));
  lib.push(relayDip('Relay Omron G5V-2 (DPDT)', 'Omron G5V-2 signal relay, DPDT, DIP-16 positions (1/16 coil, 4/13 COM, 6/11 NC, 8/9 NO)', 16, [1, 4, 6, 8, 9, 11, 13, 16], 20.5, 10.1));
  lib.push(relayDip('Relay Omron G5V-1 (SPDT)', 'Omron G5V-1 signal relay, SPDT, DIP-12 positions (1/12 coil, 6/7 COM, 5 NC, 8 NO) - verify contact pins against the datasheet', 12, [1, 5, 6, 7, 8, 12], 12.5, 7.5));

  // ---------------- Audio
  {
    const mk = (name: string, desc: string, pitch: number, r: number) => {
      const pads = [th(1, 0, 0, 1.8, 1.0, 'rect'), th(2, pitch, 0, 1.8, 1.0)];
      return make(name, 'Audio', 'BZ', desc, pads, [circle(pitch / 2, 0, r), line(-1.6, 1.9, -0.6, 1.9), line(-1.1, 2.4, -1.1, 1.4)]);
    };
    lib.push(mk('Buzzer 12mm (7.6mm)', 'Magnetic / active buzzer, 12 mm diameter, 7.6 mm pitch (pad 1 = +)', 7.6, 6.1));
    lib.push(mk('Buzzer piezo 12mm (5mm)', 'Piezo buzzer / transducer, 12 mm diameter, 5.0 mm pitch (pad 1 = +)', 5.0, 6.1));
  }
  lib.push(make('Speaker wire pads', 'Audio', 'LS', 'Two solder pads for speaker wires, 5.08 mm pitch', [th(1, 0, 0, 2.6, 1.3, 'rect'), th(2, 5.08, 0, 2.6, 1.3)], []));
  lib.push(make('Electret mic 9.7mm', 'Audio', 'MK', 'Electret microphone capsule 9.7 mm with PCB pins, 2.54 mm pitch (1 = output/+, 2 = GND/case)', [th(1, 0, 0, 1.6, 0.8, 'rect'), th(2, IN, 0, 1.6, 0.8)], [circle(1.27, 0, 4.95)]));

  // ---------------- Crystals & oscillators
  lib.push(crystal());
  lib.push(smd2('Crystal HC-49 SMD', 'Crystals & oscillators', 'Y', 'HC-49/US SMD crystal (HC49-SD), 11.4 x 4.7 mm', 11.4, 4.7, 4.25, 5.6, 2.1, '16MHz'));
  {
    const pads = [rr(1, -1.1, -0.85, 1.4, 1.15), rr(2, 1.1, -0.85, 1.4, 1.15), rr(3, 1.1, 0.85, 1.4, 1.15), rr(4, -1.1, 0.85, 1.4, 1.15)];
    lib.push(make('Crystal SMD 3225 (4-pad)', 'Crystals & oscillators', 'Y', '3.2 x 2.5 mm SMD crystal, 4 pads (1/3 = crystal, 2/4 = GND/case)', pads, [...box(-1.6, 1.25 + 0.6, 1.6, -1.25 - 0.6, pads), circle(-2.3, -1.6, 0.15)], '16MHz'));
  }
  lib.push(smd2('Crystal SMD 2012 (2-pad)', 'Crystals & oscillators', 'Y', '2.0 x 1.2 mm SMD crystal, 2 pads (32.768 kHz)', 2.0, 1.2, 0.7, 0.6, 1.0, '32.768kHz'));
  lib.push(smd2('Crystal SMD 3215 (2-pad)', 'Crystals & oscillators', 'Y', '3.2 x 1.5 mm SMD crystal (ABS07 / FC-135), 2 pads', 3.2, 1.5, 1.25, 1.0, 1.8, '32.768kHz'));
  lib.push(make('Crystal 32.768kHz cylinder (2x6)', 'Crystals & oscillators', 'Y', 'Cylindrical watch crystal 2 x 6 mm, lying flat, 1.9 mm lead spacing', [th(1, 0, 0, 1.0, 0.5), th(2, 1.9, 0, 1.0, 0.5)], [rect(-0.1, -1.5, 2.0, -8.0)], '32.768kHz'));
  lib.push(make('Ceramic resonator 3-pin', 'Crystals & oscillators', 'Y', 'Ceramic resonator with built-in caps (Murata CSTLS), 3 pins, 2.5 mm pitch (2 = GND)', [th(1, 0, 0, 1.5, 0.8), th(2, 2.5, 0, 1.5, 0.8), th(3, 5.0, 0, 1.5, 0.8)], [rect(-1.5, 1.75, 6.5, -1.75)], '16MHz'));
  {
    const pads = [rr(1, -2.54, -2.1, 1.8, 2.0), rr(2, 2.54, -2.1, 1.8, 2.0), rr(3, 2.54, 2.1, 1.8, 2.0), rr(4, -2.54, 2.1, 1.8, 2.0)];
    lib.push(make('Oscillator SMD 7050', 'Crystals & oscillators', 'X', '7.0 x 5.0 mm SMD crystal oscillator (1 = EN/OE, 2 = GND, 3 = OUT, 4 = VCC)', pads, [...box(-3.5, 2.5, 3.5, -2.5, pads), circle(-4.0, -3.4, 0.2)], '16MHz'));
  }
  lib.push(oscillatorCan(8), oscillatorCan(14));

  // ---------------- Optoelectronics
  {
    const pads = [th(1, 0, 0, 1.6, 0.8, 'rect'), th(2, 0, -2.54, 1.6, 0.8), th(3, 7.62, -2.54, 1.6, 0.8), th(4, 7.62, 0, 1.6, 0.8)];
    lib.push(make('Opto-interrupter (slotted)', 'Optoelectronics', 'U', 'Slotted optical switch (ITR9608 / TCST2103 class): 1 = anode, 2 = cathode, 3 = emitter, 4 = collector - verify pin spacing', pads, [...box(-1.6, 2.2, 9.22, -4.74, pads), rect(2.3, 2.2, 5.32, -4.74)]));
  }

  // ---------------- Modules
  {
    const pads = moduleDual(30, 15.24);
    lib.push(module('Arduino Nano', 'Arduino Nano, 2x15 pins at 600 mil (1 D1/TX ... 15 D12, 16 D13 ... 30 VIN; DIP numbering, USB end at the bottom)', pads, [...box(-1.38, 3.82, 16.62, -39.38, pads), rect(4.12, -36.0, 11.12, -40.38)]));
  }
  {
    const pads = moduleDual(24, 15.24);
    for (let i = 0; i < 6; i++) pads.push(th(25 + i, r3(1.27 + i * IN), 2.54, 1.7, 1.0));
    lib.push(module('Arduino Pro Mini', 'Arduino Pro Mini, 2x12 side pins at 600 mil (DIP numbering) + 6-pin FTDI header 25-30 (GND, GND, VCC, RXI, TXO, DTR)', pads, box(-1.27, 3.81, 16.51, -29.21, pads)));
  }
  lib.push(arduinoUno());
  {
    const pads: PadDef[] = [];
    for (let i = 0; i < 14; i++) pads.push(rr(i + 1, -8.5, r3(5.255 - i * 1.27), 2.0, 0.9));
    for (let i = 0; i < 10; i++) pads.push(rr(15 + i, r3(-5.715 + i * 1.27), -12.5, 0.9, 2.0));
    for (let i = 0; i < 14; i++) pads.push(rr(25 + i, 8.5, r3(-11.255 + i * 1.27), 2.0, 0.9));
    pads.push(smd(39, -1.0, -2.755, 5.0, 5.0));
    lib.push(module('ESP32-WROOM-32', 'Espressif ESP32-WROOM-32 module, 18 x 25.5 mm, 38 castellated pads + GND pad 39. Keep copper out from under the antenna (top 6 mm)', pads, [...box(-9.0, 12.75, 9.0, -12.75, pads), line(-9.0, 6.75, 9.0, 6.75)], 'U'));
  }
  {
    const pads = moduleDual(38, 25.4);
    lib.push(module('ESP32-DevKitC', 'ESP32-DevKitC V4 (38-pin), 2x19 pins at 25.4 mm (DIP numbering: 1 3V3 ... 19 5V, 20 CLK ... 38 GND)', pads, [...box(-1.3, 7.5, 26.7, -48.0, pads), rect(9.2, -45.0, 16.2, -49.0)]));
  }
  {
    const pads = header(4, 2).pads;
    lib.push(module('ESP-01 module (2x4)', 'ESP-01 / ESP-01S WiFi module, 2x4 header (1 GND, 2 TX, 3 GPIO2, 4 EN, 5 GPIO0, 6 RST, 7 RX, 8 VCC), antenna towards +y', pads, box(-5.88, 16.0, 8.42, -8.8, pads)));
  }
  {
    const pads: PadDef[] = [];
    for (let i = 0; i < 8; i++) pads.push(rr(i + 1, -7.6, r3(3.5 - i * 2.0), 2.5, 1.2));
    for (let i = 0; i < 8; i++) pads.push(rr(9 + i, 7.6, r3(-10.5 + i * 2.0), 2.5, 1.2));
    for (let i = 0; i < 6; i++) pads.push(rr(17 + i, r3(-5.0 + i * 2.0), -12.0, 1.2, 2.5));
    lib.push(module('ESP-12F', 'ESP-12E/F WiFi module, 16 x 24 mm, castellated (1 RST, 2 ADC, 3 EN, 4 IO16, 5 IO14, 6 IO12, 7 IO13, 8 VCC, 9 GND, 10 IO15, 11 IO2, 12 IO0, 13 IO4, 14 IO5, 15 RXD, 16 TXD; 17-22 flash pins, leave open)', pads, [...box(-8.0, 12.0, 8.0, -12.0, pads), line(-8.0, 5.0, 8.0, 5.0)], 'U'));
  }
  {
    const pads = moduleDual(40, 17.78);
    pads.push(th(41, 6.35, -48.26, 1.7, 1.0), th(42, 8.89, -48.26, 1.7, 1.0), th(43, 11.43, -48.26, 1.7, 1.0));
    lib.push(module('Raspberry Pi Pico', 'Raspberry Pi Pico / Pico W, 2x20 pins at 17.78 mm (DIP numbering, USB end at pin 1) + SWD pads 41 SWCLK, 42 GND, 43 SWDIO', pads, [...box(-1.61, 2.69, 19.39, -48.31 - 2.6, pads), rect(5.39, 4.0, 12.39, 0.5)]));
  }
  {
    const f = header(20, 2);
    lib.push(module('Raspberry Pi 40-pin GPIO', 'Raspberry Pi 2x20 GPIO header, 2.54 mm (pin 1 = 3V3, odd pins column x = 0)', f.pads, [...f.graphics, ...pin1Mark(f.pads[0])], 'J'));
  }
  {
    const pads = moduleDual(16, 22.86);
    lib.push(module('Wemos D1 mini', 'Wemos / LOLIN D1 mini, 2x8 pins at 22.86 mm (1 RST, 2 A0, 3 D0, 4 D5, 5 D6, 6 D7, 7 D8, 8 3V3, 9 5V, 10 GND, 11 D4, 12 D3, 13 D2, 14 D1, 15 RX, 16 TX)', pads, box(-1.37, 9.5, 24.23, -24.7, pads)));
  }
  {
    const pads = moduleRow(6);
    lib.push(module('HC-05 module (1x6)', 'HC-05 / HC-06 Bluetooth module on breakout, 1x6 header (1 EN/KEY, 2 VCC, 3 GND, 4 TXD, 5 RXD, 6 STATE), board towards +y', pads, box(-1.3, 35.5, 14.0, -1.5, pads)));
  }
  {
    const pads = header(4, 2).pads;
    lib.push(module('nRF24L01 module (2x4)', 'nRF24L01+ module, 2x4 header (1 GND, 2 VCC, 3 CE, 4 CSN, 5 SCK, 6 MOSI, 7 MISO, 8 IRQ), antenna towards +y', pads, box(-2.5, 21.6, 12.5, -9.1, pads)));
  }
  {
    const pads = moduleRow(4);
    lib.push(module('OLED 0.96in I2C (1x4)', '0.96" 128x64 I2C OLED module, 1x4 header (1 GND, 2 VCC, 3 SCL, 4 SDA - some modules swap GND/VCC!), display towards -y', pads, box(-9.84, 2.0, 17.46, -25.3, pads)));
  }
  {
    const pads = moduleRow(16);
    pads.push(npth(-5.5, 0, 2.8), npth(69.5, 0, 2.8), npth(-5.5, -31.0, 2.8), npth(69.5, -31.0, 2.8));
    lib.push(module('LCD 16x2 (1x16)', 'HD44780 16x2 character LCD (80 x 36 mm), 1x16 header (1 VSS, 2 VDD, 3 V0, 4 RS, 5 RW, 6 E, 7-14 D0-D7, 15 A, 16 K) + 4 mounting holes', pads, [...box(-8.0, 2.5, 72.0, -33.5, pads), rect(4.0, -7.0, 60.0, -24.0)], 'DS'));
  }
  {
    const pads = [th(1, 0, 0, 2.2, 1.2, 'rect'), th(2, 0, -16.51, 2.2, 1.2), th(3, 38.1, 0, 2.2, 1.2), th(4, 38.1, -16.51, 2.2, 1.2)];
    lib.push(module('LM2596 buck module', 'LM2596 adjustable buck converter module (43 x 21 mm): 1 IN+, 2 IN-, 3 OUT+, 4 OUT- - verify pad spacing for your module', pads, box(-2.5, 2.2, 40.6, -18.7, pads)));
  }
  {
    const pads = [th(1, 0, 0, 2.0, 1.0, 'rect'), th(2, 0, -13.2, 2.0, 1.0), th(5, 23.0, 0, 2.0, 1.0), th(3, 23.0, -4.4, 2.0, 1.0), th(4, 23.0, -8.8, 2.0, 1.0), th(6, 23.0, -13.2, 2.0, 1.0)];
    lib.push(module('TP4056 module', 'TP4056 Li-ion charger module with protection (26 x 17 mm): 1 IN+, 2 IN-, 3 B+, 4 B-, 5 OUT+, 6 OUT- - verify pad positions for your module', pads, box(-1.5, 2.1, 24.4, -15.3, pads)));
  }
  {
    const pads = moduleRow(4);
    lib.push(make('Sensor DHT11/DHT22 (1x4)', 'Modules', 'U', 'DHT11 / DHT22 (AM2302) humidity sensor, 1x4 pins 2.54 mm (1 VDD, 2 DATA, 3 NC, 4 GND), body towards +y', pads, box(-3.74, 23.5, 11.36, -1.5, pads), 'DHT22'));
  }

  // ---------------- Mechanical
  lib.push(hole(2.7, 'Mounting hole M2.5', false), hole(3.2, 'Mounting hole M3', false), hole(3.2, 'Mounting hole M3 (plated)', true), hole(4.3, 'Mounting hole M4', false));
  lib.push(hole(2.2, 'Mounting hole M2', false), hole(2.2, 'Mounting hole M2 (plated)', true), hole(2.7, 'Mounting hole M2.5 (plated)', true), hole(4.3, 'Mounting hole M4 (plated)', true));
  lib.push(hole(5.3, 'Mounting hole M5', false), hole(5.3, 'Mounting hole M5 (plated)', true), hole(6.4, 'Mounting hole M6', false), hole(6.4, 'Mounting hole M6 (plated)', true));
  lib.push({ name: 'Test point', category: 'Mechanical', prefix: 'TP', description: 'Round SMD test point, 1.5 mm', value: '', pads: [smd(1, 0, 0, 1.5, 1.5, 'round')], graphics: [circle(0, 0, 1.1)], refPos: { x: 0, y: 2.0 } });
  lib.push(make('Fiducial 1mm', 'Mechanical', 'FID', 'Fiducial mark for assembly, 1.0 mm copper dot (keep 1 mm clear around it)', [smd(1, 0, 0, 1.0, 1.0, 'round')], [], ''));
  lib.push(make('Fiducial 1.5mm', 'Mechanical', 'FID', 'Fiducial mark for assembly, 1.5 mm copper dot (keep 1.5 mm clear around it)', [smd(1, 0, 0, 1.5, 1.5, 'round')], [], ''));
  {
    const pads = [th(1, 0, 0, 2.8, 1.8), th(1, 12.7, 0, 2.8, 1.8)];
    lib.push(make('Heatsink TO-220 (2 pins)', 'Mechanical', 'HS', 'Board-mount TO-220 heatsink with two solder pins 12.7 mm apart (Aavid 5772xx / Fischer SK style) - verify pin spacing', pads, box(-6.0, 6.5, 18.7, -6.5, pads), ''));
  }
  return lib;
}

export const LIBRARY: Footprint[] = buildLibrary();
