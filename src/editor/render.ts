import { buildArtwork, drillPrim, padPrims, type Artwork, type Prim } from '../model/artwork';
import { componentSilk, isCopper, worldPads } from '../model/doc';
import type { CopperLayer, Doc, Item, Pt } from '../model/types';
import type { Editor } from './editor';

export const COLORS: Record<string, string> = {
  top: '#e5483f',
  in1: '#d9a520',
  in2: '#a46bd6',
  bottom: '#3fae5a',
  silkTop: '#f0dd4a',
  silkBottom: '#9f95ff',
  outline: '#d6dde4',
  board: '#13251d',
  bg: '#14171b',
  select: '#7fd4ff',
  hover: '#ffffff',
};

const offscreen = new Map<string, HTMLCanvasElement>();

function off(key: string, w: number, h: number): CanvasRenderingContext2D {
  let c = offscreen.get(key);
  if (!c) {
    c = document.createElement('canvas');
    offscreen.set(key, c);
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

export function drawPrim(ctx: CanvasRenderingContext2D, p: Prim) {
  switch (p.t) {
    case 'circle':
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.d / 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'seg':
      ctx.lineWidth = p.w;
      ctx.beginPath();
      ctx.moveTo(p.a.x, p.a.y);
      ctx.lineTo(p.b.x, p.b.y);
      ctx.stroke();
      break;
    case 'rect':
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rot * Math.PI) / 180);
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
      break;
    case 'poly':
      polyPath(ctx, p.pts);
      ctx.fill();
      break;
  }
}

function polyPath(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  ctx.beginPath();
  pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
  ctx.closePath();
}

function strokePrim(ctx: CanvasRenderingContext2D, p: Prim) {
  switch (p.t) {
    case 'circle':
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.d / 2, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'seg': {
      // Outline of a stadium shape
      const dx = p.b.x - p.a.x;
      const dy = p.b.y - p.a.y;
      const ang = Math.atan2(dy, dx);
      ctx.beginPath();
      ctx.arc(p.a.x, p.a.y, p.w / 2, ang + Math.PI / 2, ang + (3 * Math.PI) / 2);
      ctx.arc(p.b.x, p.b.y, p.w / 2, ang - Math.PI / 2, ang + Math.PI / 2);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case 'rect':
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rot * Math.PI) / 180);
      ctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
      break;
    case 'poly':
      polyPath(ctx, p.pts);
      ctx.stroke();
      break;
  }
}

function setWorld(ctx: CanvasRenderingContext2D, ed: Editor) {
  const { s, ox, oy } = ed.screenXform();
  const dpr = ed.dpr;
  ctx.setTransform(s * dpr, 0, 0, -s * dpr, ox * dpr, oy * dpr);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

export function itemArtwork(doc: Doc, item: Item): Artwork {
  return buildArtwork({ ...doc, items: [item] });
}

export function render(ed: Editor) {
  const ctx = ed.ctx;
  const W = ed.canvas.width;
  const H = ed.canvas.height;
  const doc = ed.doc;
  const art = ed.artwork();
  const px = 1 / ed.view.scale; // one screen pixel in mm

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);

  // Board substrate
  setWorld(ctx, ed);
  ctx.fillStyle = COLORS.board;
  polyPath(ctx, doc.board.outline);
  ctx.fill();

  drawGrid(ed);

  // Copper layers, active layer last so it is on top.
  const order: CopperLayer[] = ['bottom', 'in2', 'in1', 'top'].filter((l) => art.layers.includes(l as CopperLayer)) as CopperLayer[];
  const active = isCopper(ed.layer) ? ed.layer : null;
  const drawOrder = active ? [...order.filter((l) => l !== active), active] : order;
  for (const l of drawOrder) {
    if (!ed.visible[l]) continue;
    const o = off('cu-' + l, W, H);
    setWorld(o, ed);
    const L = art.copper[l];
    o.fillStyle = COLORS[l];
    o.strokeStyle = COLORS[l];
    for (const f of L.fills) {
      polyPath(o, f);
      o.fill();
    }
    if (L.clears.length) {
      o.globalCompositeOperation = 'destination-out';
      o.fillStyle = '#000';
      o.strokeStyle = '#000';
      for (const p of L.clears) drawPrim(o, p);
      o.globalCompositeOperation = 'source-over';
      o.fillStyle = COLORS[l];
      o.strokeStyle = COLORS[l];
    }
    for (const p of L.spokes) drawPrim(o, p);
    for (const p of L.items) drawPrim(o, p);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = l === active || !active ? 0.92 : 0.55;
    ctx.drawImage(o.canvas, 0, 0);
    ctx.globalAlpha = 1;
  }

  // Keep-out areas: hatched outline
  setWorld(ctx, ed);
  for (const it of doc.items) {
    if (it.type !== 'fill' || !it.keepout || !ed.visible[it.layer]) continue;
    ctx.save();
    polyPath(ctx, it.pts);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,80,80,0.45)';
    ctx.lineWidth = px;
    const b = ed.itemBoxCached(it);
    const step = 12 * px;
    ctx.beginPath();
    for (let x = b.x0 - (b.y1 - b.y0); x < b.x1; x += step) {
      ctx.moveTo(x, b.y0);
      ctx.lineTo(x + (b.y1 - b.y0), b.y1);
    }
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,80,80,0.9)';
    ctx.setLineDash([6 * px, 4 * px]);
    polyPath(ctx, it.pts);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Silkscreen
  setWorld(ctx, ed);
  for (const [k, side] of [
    ['silkBottom', 'bottom'],
    ['silkTop', 'top'],
  ] as const) {
    if (!ed.visible[k]) continue;
    ctx.fillStyle = ctx.strokeStyle = COLORS[k];
    ctx.globalAlpha = k === 'silkBottom' ? 0.7 : 0.95;
    for (const p of art.silk[side]) drawPrim(ctx, p);
  }
  ctx.globalAlpha = 1;

  // Drill holes (round and slotted) and board cut-outs
  if (ed.visible.drill) {
    ctx.fillStyle = COLORS.bg;
    ctx.strokeStyle = COLORS.bg;
    for (const d of art.drills) drawPrim(ctx, drillPrim(d));
  }
  ctx.fillStyle = COLORS.bg;
  for (const c of art.cutouts) {
    polyPath(ctx, c);
    ctx.fill();
  }

  // Board outline
  if (ed.visible.outline) {
    ctx.lineWidth = Math.max(0.1, 1.5 * px);
    ctx.strokeStyle = ed.selection.has('__outline') ? COLORS.select : COLORS.outline;
    polyPath(ctx, doc.board.outline);
    ctx.stroke();
    art.cutouts.forEach((c, i) => {
      ctx.strokeStyle = ed.selection.has('__cutout:' + i) ? COLORS.select : COLORS.outline;
      polyPath(ctx, c);
      ctx.stroke();
    });
  }

  // Ratsnest: straight lines showing connections still to be routed
  if (ed.visible.ratsnest) {
    const rats = ed.ratsnest();
    if (rats.length) {
      ctx.strokeStyle = 'rgba(255, 226, 120, 0.85)';
      ctx.lineWidth = Math.max(1.2 * px, 0.05);
      ctx.beginPath();
      for (const r of rats) {
        ctx.moveTo(r.a.x, r.a.y);
        ctx.lineTo(r.b.x, r.b.y);
      }
      ctx.stroke();
    }
  }

  if (ed.visible.padNumbers && ed.view.scale > 14) drawPadNumbers(ed);

  // Net highlight
  if (ed.highlight) {
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    for (const l of art.layers) for (const p of art.copper[l].items) if (p.o && ed.highlight.has(p.o + '|' + primKey(p))) drawPrim(ctx, p);
  }

  // Hover + selection
  if (ed.hover && !ed.selection.has(ed.hover)) {
    const it = doc.items.find((i) => i.type !== 'fill' && i.id === ed.hover);
    if (it) drawSelection(ed, it, 'rgba(255,255,255,0.55)', px, false);
  }
  for (const it of doc.items) if (ed.selection.has(it.id)) drawSelection(ed, it, COLORS.select, px, ed.selection.size === 1);
  if (ed.selection.has('__outline')) drawHandles(ctx, doc.board.outline, px, true);
  (doc.board.cutouts ?? []).forEach((c, i) => ed.selection.has('__cutout:' + i) && drawHandles(ctx, c, px, true));

  drawToolOverlay(ed, px);

  // DRC markers
  if (ed.violations.length) {
    ctx.strokeStyle = '#ff3df5';
    ctx.lineWidth = 2 * px;
    for (const v of ed.violations) {
      const r = 6 * px;
      ctx.beginPath();
      ctx.moveTo(v.x - r, v.y - r);
      ctx.lineTo(v.x + r, v.y + r);
      ctx.moveTo(v.x + r, v.y - r);
      ctx.lineTo(v.x - r, v.y + r);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(v.x, v.y, r * 1.6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Box selection
  const d = ed.drag;
  if (d && d.kind === 'box' && d.cur) {
    ctx.strokeStyle = COLORS.select;
    ctx.fillStyle = 'rgba(127,212,255,0.08)';
    ctx.lineWidth = px;
    ctx.setLineDash([4 * px, 4 * px]);
    const x0 = Math.min(d.start.x, d.cur.x);
    const y0 = Math.min(d.start.y, d.cur.y);
    ctx.fillRect(x0, y0, Math.abs(d.cur.x - d.start.x), Math.abs(d.cur.y - d.start.y));
    ctx.strokeRect(x0, y0, Math.abs(d.cur.x - d.start.x), Math.abs(d.cur.y - d.start.y));
    ctx.setLineDash([]);
  }

  // Cursor crosshair at snapped position
  if (ed.mouseInside && ed.tool !== 'select') {
    const s = ed.snapped;
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = px;
    const r = 10 * px;
    ctx.beginPath();
    ctx.moveTo(s.x - r, s.y);
    ctx.lineTo(s.x + r, s.y);
    ctx.moveTo(s.x, s.y - r);
    ctx.lineTo(s.x, s.y + r);
    ctx.stroke();
  }
}

export function primKey(p: Prim): string {
  if (p.t === 'seg') return `${p.a.x.toFixed(3)},${p.a.y.toFixed(3)}`;
  if (p.t === 'poly') return `${p.pts[0].x.toFixed(3)},${p.pts[0].y.toFixed(3)}`;
  return `${p.x.toFixed(3)},${p.y.toFixed(3)}`;
}

function drawGrid(ed: Editor) {
  const ctx = ed.ctx;
  let g = ed.doc.settings.grid;
  if (!g) return;
  while (g * ed.view.scale < 9) g *= 2;
  const b = ed.visibleBox();
  const x0 = Math.floor(b.x0 / g) * g;
  const y0 = Math.floor(b.y0 / g) * g;
  const px = 1 / ed.view.scale;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  const sz = 1.3 * px;
  let n = 0;
  for (let x = x0; x <= b.x1; x += g)
    for (let y = y0; y <= b.y1; y += g) {
      ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      if (++n > 60000) return;
    }
  // Origin marker
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = px;
  ctx.beginPath();
  ctx.moveTo(-8 * px, 0);
  ctx.lineTo(8 * px, 0);
  ctx.moveTo(0, -8 * px);
  ctx.lineTo(0, 8 * px);
  ctx.stroke();
}

function drawPadNumbers(ed: Editor) {
  const ctx = ed.ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const b = ed.visibleBox();
  for (const it of ed.doc.items) {
    if (it.type !== 'component') continue;
    for (const p of worldPads(it)) {
      if (p.x < b.x0 || p.x > b.x1 || p.y < b.y0 || p.y > b.y1 || !p.num || p.plated === false) continue;
      const sz = Math.min(p.w, p.h) * ed.view.scale * 0.55;
      if (sz < 7) continue;
      ctx.font = `${Math.min(14, sz) * ed.dpr}px system-ui, sans-serif`;
      const s = ed.toScreen(p);
      ctx.fillText(p.num, s.x * ed.dpr, s.y * ed.dpr);
    }
  }
  setWorld(ctx, ed);
}

function drawHandles(ctx: CanvasRenderingContext2D, pts: Pt[], px: number, closed: boolean) {
  const r = 4 * px;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#1d6fa5';
  ctx.lineWidth = px;
  pts.forEach((p) => {
    ctx.fillRect(p.x - r, p.y - r, 2 * r, 2 * r);
    ctx.strokeRect(p.x - r, p.y - r, 2 * r, 2 * r);
  });
  // midpoint handles (drag to insert a vertex)
  ctx.fillStyle = 'rgba(127,212,255,0.8)';
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    ctx.beginPath();
    ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, r * 0.75, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSelection(ed: Editor, it: Item, color: string, px: number, handles: boolean) {
  const ctx = ed.ctx;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.6 * px;
  if (it.type === 'fill') {
    ctx.setLineDash([6 * px, 4 * px]);
    polyPath(ctx, it.pts);
    ctx.stroke();
    ctx.setLineDash([]);
    if (handles) drawHandles(ctx, it.pts, px, true);
    return;
  }
  const art = itemArtwork(ed.doc, it);
  for (const l of art.layers) for (const p of art.copper[l].items) strokePrim(ctx, p);
  for (const s of ['top', 'bottom'] as const) for (const p of art.silk[s]) strokePrim(ctx, p);
  if (it.type === 'component') {
    const b = ed.itemBoxCached(it);
    ctx.setLineDash([5 * px, 4 * px]);
    ctx.lineWidth = px;
    ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    ctx.setLineDash([]);
    // origin marker
    const r = 5 * px;
    ctx.beginPath();
    ctx.moveTo(it.x - r, it.y);
    ctx.lineTo(it.x + r, it.y);
    ctx.moveTo(it.x, it.y - r);
    ctx.lineTo(it.x, it.y + r);
    ctx.stroke();
  }
  if (it.type === 'track' && handles) drawHandles(ctx, it.pts, px, false);
}

function drawToolOverlay(ed: Editor, px: number) {
  const ctx = ed.ctx;
  const s = ed.snapped;
  const set = ed.doc.settings;
  ctx.globalAlpha = 0.75;
  if (ed.tool === 'place' && ed.placing && ed.mouseInside) {
    const c = ed.ghostComponent(s);
    for (const p of worldPads(c)) {
      ctx.fillStyle = p.drill > 0 ? '#c8c8c8' : COLORS[p.side === 'bottom' ? 'bottom' : 'top'];
      for (const pr of padPrims(p)) {
        ctx.strokeStyle = ctx.fillStyle;
        drawPrim(ctx, pr);
      }
    }
    ctx.strokeStyle = COLORS[c.side === 'top' ? 'silkTop' : 'silkBottom'];
    for (const st of componentSilk(c)) {
      ctx.lineWidth = st.w;
      ctx.beginPath();
      st.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.stroke();
    }
  }
  if (ed.tool === 'via' && ed.mouseInside) {
    ctx.fillStyle = '#c8c8c8';
    drawPrim(ctx, { t: 'circle', x: s.x, y: s.y, d: set.viaDiameter });
  }
  if (ed.tool === 'pad' && ed.mouseInside) {
    ctx.fillStyle = set.padDrill > 0 ? '#c8c8c8' : COLORS[ed.layer === 'bottom' ? 'bottom' : 'top'];
    ctx.strokeStyle = ctx.fillStyle;
    for (const p of padPrims({ num: '', x: s.x, y: s.y, shape: set.padShape, w: set.padSize, h: set.padSize, drill: set.padDrill })) drawPrim(ctx, p);
  }
  if (ed.drawing) {
    const pts = [...ed.drawing, ed.drawCursor()];
    const color = ed.tool === 'outline' || ed.tool === 'cutout' ? COLORS.outline : COLORS[ed.drawLayer()] ?? '#fff';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    if (ed.tool === 'trace') {
      ctx.lineWidth = ed.drawWidth();
      ctx.beginPath();
      pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.stroke();
    } else {
      ctx.lineWidth = 1.5 * px;
      ctx.setLineDash([6 * px, 4 * px]);
      polyPath(ctx, pts);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.15;
      ctx.fill();
      ctx.globalAlpha = 0.75;
    }
  }
  if (ed.measure) {
    const { a, b } = ed.measure;
    ctx.strokeStyle = '#7fffd4';
    ctx.lineWidth = 1.5 * px;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#7fffd4';
    ctx.font = `${12 * ed.dpr}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    const sp = ed.toScreen(b);
    ctx.fillText(ed.measureLabel(), (sp.x + 10) * ed.dpr, (sp.y - 6) * ed.dpr);
    setWorld(ctx, ed);
  }
  ctx.globalAlpha = 1;
}
