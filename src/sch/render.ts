import type { Pt } from '../model/types';
import { connectivity, symbolPins, symToWorld } from './netlist';
import type { Painter } from './painter';
import type { SchItem, Schematic, SchSymbol, SymbolDef } from './types';

export const SCH_COLORS = {
  paper: '#fbfaf5',
  grid: '#d9d5c7',
  body: '#7a1f1f',
  bodyFill: '#fffbe8',
  pin: '#7a1f1f',
  pinText: '#2a5d8f',
  wire: '#1d7a3a',
  junction: '#1d7a3a',
  label: '#1a4e9c',
  text: '#333333',
  ref: '#4d4d4d',
  value: '#4d4d4d',
  power: '#a02020',
  select: '#e8731a',
  hover: '#f0a35e',
};

export interface DrawOpts {
  selection?: Set<string>;
  hover?: string | null;
  monochrome?: boolean;
}

function color(c: string, o: DrawOpts) {
  return o.monochrome ? '#000' : c;
}

/** Draw one symbol (def + placement). Used for the sheet and for library previews. */
export function drawSymbol(p: Painter, s: { def: SymbolDef; x: number; y: number; rot: number; mirror: boolean; ref: string; value: string }, o: DrawOpts, highlight?: string) {
  const def = s.def;
  const W = (q: Pt) => symToWorld(s, q);
  const bodyC = highlight ?? color(def.power ? SCH_COLORS.power : SCH_COLORS.body, o);
  const lw = highlight ? 0.3 : 0.2;
  for (const g of def.graphics) {
    const w = (g as { w?: number }).w ?? lw;
    switch (g.t) {
      case 'line':
        p.line(g.pts.map(W), w, bodyC, false, g.fill ? bodyC : null);
        break;
      case 'rect': {
        const pts = [
          { x: g.x0, y: g.y0 },
          { x: g.x1, y: g.y0 },
          { x: g.x1, y: g.y1 },
          { x: g.x0, y: g.y1 },
        ].map(W);
        p.line(pts, w, bodyC, true, g.fill ? bodyC : o.monochrome ? null : SCH_COLORS.bodyFill);
        break;
      }
      case 'circle': {
        const c = W(g);
        p.circle(c.x, c.y, g.r, w, bodyC, g.fill ? bodyC : null);
        break;
      }
      case 'arc': {
        const c = W(g);
        let a0 = g.a0;
        let a1 = g.a1;
        if (s.mirror) [a0, a1] = [180 - g.a1, 180 - g.a0];
        p.arc(c.x, c.y, g.r, a0 + s.rot, a1 + s.rot, w, bodyC);
        break;
      }
      case 'text': {
        const c = W(g);
        p.text(g.text, c.x, c.y, g.size, bodyC);
        break;
      }
    }
  }
  const pins = symbolPins(s as SchSymbol);
  const showNums = def.showPinNumbers ?? (!def.power && def.pins.length > 2);
  for (const wp of pins) {
    if (wp.pin.hidden) continue;
    if (wp.pin.len > 0) p.line([wp.at, wp.end], lw, highlight ?? color(SCH_COLORS.pin, o));
    const dx = wp.end.x - wp.at.x;
    const dy = wp.end.y - wp.at.y;
    const horiz = Math.abs(dx) >= Math.abs(dy);
    if (showNums && wp.pin.len > 0) {
      const mx = (wp.at.x + wp.end.x) / 2;
      const my = (wp.at.y + wp.end.y) / 2;
      if (horiz) p.text(wp.pin.num, mx, my + 0.6, 0.9, color(SCH_COLORS.pinText, o));
      else p.text(wp.pin.num, mx - 0.6, my, 0.9, color(SCH_COLORS.pinText, o), 'center', true);
    }
    if (def.showPinNames && wp.pin.name && wp.pin.name !== '~' && wp.pin.name !== wp.pin.num) {
      const l = Math.hypot(dx, dy) || 1;
      const ux = dx / l;
      const uy = dy / l;
      const tx = wp.end.x + ux * 0.7;
      const ty = wp.end.y + uy * 0.7;
      if (horiz) p.text(wp.pin.name, tx, ty, 1.0, color(SCH_COLORS.body, o), ux > 0 ? 'left' : 'right');
      else p.text(wp.pin.name, tx, ty, 1.0, color(SCH_COLORS.body, o), uy > 0 ? 'left' : 'right', true);
    }
  }
  if (def.power) {
    const v = W(def.valuePos);
    p.text(s.value, v.x, v.y, 1.2, highlight ?? color(SCH_COLORS.power, o), 'center', false, true);
  } else {
    if (s.ref) {
      const r = W(def.refPos);
      p.text(s.ref, r.x, r.y, 1.27, highlight ?? color(SCH_COLORS.ref, o), 'center', false, true);
    }
    if (s.value) {
      const v = W(def.valuePos);
      p.text(s.value, v.x, v.y, 1.27, highlight ?? color(SCH_COLORS.value, o));
    }
  }
}

export function drawItem(p: Painter, it: SchItem, o: DrawOpts, highlight?: string) {
  switch (it.type) {
    case 'symbol':
      drawSymbol(p, it, o, highlight);
      break;
    case 'wire':
      p.line(it.pts, highlight ? 0.45 : 0.25, highlight ?? color(SCH_COLORS.wire, o));
      break;
    case 'label': {
      const c = highlight ?? color(SCH_COLORS.label, o);
      const vertical = it.rot === 90 || it.rot === 270;
      const align = it.rot === 180 || it.rot === 270 ? 'right' : 'left';
      const off = 0.5;
      if (vertical) p.text(it.text, it.x - off, it.y + (it.rot === 90 ? off : -off), 1.27, c, align, true, true);
      else p.text(it.text, it.x + (align === 'left' ? off : -off), it.y + off + 0.3, 1.27, c, align, false, true);
      p.line([{ x: it.x - 0.3, y: it.y }, { x: it.x + 0.3, y: it.y }], 0.2, c);
      p.line([{ x: it.x, y: it.y - 0.3 }, { x: it.x, y: it.y + 0.3 }], 0.2, c);
      break;
    }
    case 'stext':
      p.text(it.text, it.x, it.y, it.size, highlight ?? color(SCH_COLORS.text, o), 'left');
      break;
  }
}

/** Draw the whole sheet (without background/grid). */
export function drawSchematic(p: Painter, sch: Schematic, o: DrawOpts = {}) {
  // wires first, then symbols and labels on top
  const order = (t: SchItem['type']) => (t === 'wire' ? 0 : t === 'symbol' ? 1 : 2);
  const items = [...sch.items].sort((a, b) => order(a.type) - order(b.type));
  for (const it of items) {
    const sel = o.selection?.has(it.id);
    const hov = !sel && o.hover === it.id;
    drawItem(p, it, o, sel ? SCH_COLORS.select : hov ? SCH_COLORS.hover : undefined);
  }
  for (const j of connectivity(sch).junctions) p.circle(j.x, j.y, 0.45, 0, '', color(SCH_COLORS.junction, o));
}
