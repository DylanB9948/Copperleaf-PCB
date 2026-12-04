import { boxAdd, emptyBox, rotatePt, type BBox } from './geometry';
import { layoutText, measureText } from './font';
import type { Footprint } from './footprints';
import type { Component, CopperLayer, Doc, DrawLayer, Graphic, Item, PadDef, Pt, Side } from './types';

export function newDoc(): Doc {
  return {
    format: 'copperleaf-pcb',
    version: 1,
    board: {
      name: 'Untitled',
      outline: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 80 },
        { x: 0, y: 80 },
      ],
      layers: 2,
      thickness: 1.6,
    },
    settings: {
      units: 'mm',
      grid: 1.27,
      traceWidth: 0.4,
      viaDiameter: 1.0,
      viaDrill: 0.5,
      padShape: 'round',
      padSize: 1.8,
      padDrill: 1.0,
      textSize: 1.5,
      rules: {
        clearance: 0.2,
        minTrace: 0.2,
        minDrill: 0.3,
        minAnnular: 0.15,
        maskExpansion: 0.05,
        tentVias: false,
        edgeClearance: 0.3,
      },
    },
    items: [],
    nextId: 1,
  };
}

export function newId(doc: Doc): string {
  return 'i' + doc.nextId++;
}

export function cloneDoc<T>(d: T): T {
  return JSON.parse(JSON.stringify(d));
}

export function copperLayers(doc: Doc): CopperLayer[] {
  return doc.board.layers === 4 ? ['top', 'in1', 'in2', 'bottom'] : ['top', 'bottom'];
}

/** Next free reference designator for a prefix, e.g. R1, R2 ... */
export function nextRef(doc: Doc, prefix: string): string {
  const used = new Set(doc.items.filter((i): i is Component => i.type === 'component').map((c) => c.ref));
  for (let n = 1; ; n++) if (!used.has(prefix + n)) return prefix + n;
}

export function componentFromFootprint(doc: Doc, fp: Footprint, x: number, y: number, rot = 0, side: Side = 'top'): Component {
  const defaults: Record<string, string> = { R: '10k', C: '100nF', D: '', U: '', Q: '', J: '', Y: '16MHz', SW: '' };
  return {
    type: 'component',
    id: newId(doc),
    ref: nextRef(doc, fp.prefix),
    value: fp.value ?? defaults[fp.prefix] ?? '',
    footprint: fp.name,
    x,
    y,
    rot,
    side,
    pads: cloneDoc(fp.pads),
    graphics: cloneDoc(fp.graphics),
    refPos: { ...fp.refPos },
    refSize: 1.0,
    showRef: fp.prefix !== 'H',
    showValue: false,
  };
}

/** Transform a component-local point to world coordinates. */
export function compToWorld(c: { x: number; y: number; rot: number; side: Side }, p: Pt): Pt {
  const m = c.side === 'bottom' ? { x: -p.x, y: p.y } : p;
  const r = rotatePt(m, c.rot);
  return { x: r.x + c.x, y: r.y + c.y };
}

/** Transform a world point into component-local coordinates. */
export function worldToComp(c: { x: number; y: number; rot: number; side: Side }, p: Pt): Pt {
  const r = rotatePt({ x: p.x - c.x, y: p.y - c.y }, -c.rot);
  return c.side === 'bottom' ? { x: -r.x, y: r.y } : r;
}

/** World-space pad (with absolute rotation and copper side). */
export interface WorldPad extends PadDef {
  parent?: Component;
  ownerId: string;
  index: number;
}

export function worldPads(c: Component): WorldPad[] {
  return c.pads.map((p, i) => {
    const w = compToWorld(c, p);
    const localRot = p.rot ?? 0;
    const rot = c.side === 'bottom' ? c.rot - localRot : c.rot + localRot;
    const side: Side | undefined = p.drill > 0 ? undefined : (p.side ?? 'top') === 'top' ? c.side : c.side === 'top' ? 'bottom' : 'top';
    return { ...p, x: w.x, y: w.y, rot, side, parent: c, ownerId: c.id, index: i };
  });
}

export function silkLayerFor(side: Side): DrawLayer {
  return side === 'top' ? 'silkTop' : 'silkBottom';
}

/** World-space silkscreen polylines (each stroke with width) for a component. */
export function componentSilk(c: Component): { pts: Pt[]; w: number }[] {
  const out: { pts: Pt[]; w: number }[] = [];
  for (const g of c.graphics) for (const s of graphicStrokes(g)) out.push({ pts: s.map((p) => compToWorld(c, p)), w: g.w });
  if (c.showRef && c.ref) out.push(...textStrokesForComponent(c, c.ref, c.refPos));
  if (c.showValue && c.value) out.push(...textStrokesForComponent(c, c.value, { x: c.refPos.x, y: c.refPos.y - c.refSize * 1.8 }));
  return out;
}

function textStrokesForComponent(c: Component, text: string, at: Pt): { pts: Pt[]; w: number }[] {
  const pos = compToWorld(c, at);
  // Keep labels readable: never upside down.
  let rot = ((c.rot % 360) + 360) % 360;
  if (rot > 90 && rot <= 270) rot -= 180;
  const lay = layoutText(text, pos.x, pos.y, c.refSize, rot, c.side === 'bottom');
  return lay.strokes.map((pts) => ({ pts, w: lay.stroke }));
}

export function graphicStrokes(g: Graphic): Pt[][] {
  if (g.t === 'line') return [g.pts];
  if (g.t === 'circle') return [arcPts(g.x, g.y, g.r, 0, 360)];
  return [arcPts(g.x, g.y, g.r, g.a0, g.a1)];
}

export function arcPts(cx: number, cy: number, r: number, a0: number, a1: number): Pt[] {
  const span = a1 - a0;
  const n = Math.max(8, Math.ceil(Math.abs(span) / 10));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + (span * i) / n) * Math.PI) / 180;
    out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return out;
}

export function padBox(p: PadDef, b: BBox = emptyBox()): BBox {
  const r = Math.hypot(p.w, p.h) / 2;
  const rot = ((p.rot ?? 0) % 180 + 180) % 180;
  if (rot === 0) return boxAdd(boxAdd(b, p.x - p.w / 2, p.y - p.h / 2), p.x + p.w / 2, p.y + p.h / 2);
  if (rot === 90) return boxAdd(boxAdd(b, p.x - p.h / 2, p.y - p.w / 2), p.x + p.h / 2, p.y + p.w / 2);
  return boxAdd(b, p.x, p.y, r);
}

/** Bounding box of an item in component-local (for components) or world coordinates. */
export function itemBox(it: Item): BBox {
  const b = emptyBox();
  switch (it.type) {
    case 'component': {
      for (const p of worldPads(it)) padBox(p, b);
      for (const s of componentSilk(it)) for (const p of s.pts) boxAdd(b, p.x, p.y, s.w / 2);
      return b;
    }
    case 'track':
    case 'fill':
      for (const p of it.pts) boxAdd(b, p.x, p.y, it.type === 'track' ? it.width / 2 : 0);
      return b;
    case 'via':
      return boxAdd(b, it.x, it.y, it.d / 2);
    case 'pad':
      return padBox(it, b);
    case 'text': {
      const m = measureText(it.text, it.size);
      const corners = [
        { x: -m.w / 2, y: -m.h / 2 },
        { x: m.w / 2, y: -m.h / 2 },
        { x: m.w / 2, y: m.h / 2 },
        { x: -m.w / 2, y: m.h / 2 },
      ];
      for (const c of corners) {
        const r = rotatePt(c, it.rot);
        boxAdd(b, it.x + r.x, it.y + r.y, 0.2);
      }
      return b;
    }
  }
}

/** Reference point used for snapping when moving an item. */
export function anchorOf(it: Item): Pt {
  if (it.type === 'track' || it.type === 'fill') return it.pts[0];
  return { x: it.x, y: it.y };
}

export function translateItem(it: Item, dx: number, dy: number): void {
  if (it.type === 'track' || it.type === 'fill') {
    it.pts = it.pts.map((p) => ({ x: round6(p.x + dx), y: round6(p.y + dy) }));
  } else {
    it.x = round6(it.x + dx);
    it.y = round6(it.y + dy);
  }
}

export function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

export function isCopper(l: string): l is CopperLayer {
  return l === 'top' || l === 'bottom' || l === 'in1' || l === 'in2';
}

export function textLayoutOf(t: { text: string; x: number; y: number; size: number; rot: number; layer: DrawLayer; width?: number }) {
  const mirror = t.layer === 'silkBottom' || t.layer === 'bottom';
  return layoutText(t.text, t.x, t.y, t.size, t.rot, mirror, t.width);
}
