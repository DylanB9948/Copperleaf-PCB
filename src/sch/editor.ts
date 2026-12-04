import type { Editor, EditorUI } from '../editor/editor';
import { cloneDoc, newId, round6 } from '../model/doc';
import { boxAdd, boxValid, dist, distPtSeg, emptyBox, normAngle, rotatePt, snap, type BBox } from '../model/geometry';
import type { Pt } from '../model/types';
import { connectivity, nextSchRef, symbolPins, symLocalBox, symWorldBox, worldToSym, type ErcIssue } from './netlist';
import { CanvasPainter } from './painter';
import { drawSchematic, drawSymbol, SCH_COLORS } from './render';
import { emptySchematic, type SchItem, type SchLabel, type Schematic, type SchSymbol, type SchText, type SchWire, type SymbolDef } from './types';

export type SchTool = 'select' | 'wire' | 'label' | 'text' | 'place';

interface Drag {
  kind: 'move' | 'box' | 'vertex' | 'pan';
  start: Pt;
  startScreen: Pt;
  cur?: Pt;
  moved: boolean;
  snapshot?: string;
  orig?: Map<string, SchItem>;
  anchor?: Pt;
  attached?: { id: string; idx: number; orig: Pt; neighbour?: { idx: number; orig: Pt; axis: 'x' | 'y' } }[];
  vertex?: { id: string; idx: number };
  view?: { cx: number; cy: number };
  additive?: boolean;
}

type Listener = (what: 'selection' | 'tool' | 'view' | 'cursor') => void;

export class SchEditor {
  tool: SchTool = 'select';
  view = { cx: 60, cy: 40, scale: 6 };
  selection = new Set<string>();
  hover: string | null = null;
  placing: { def: SymbolDef; rot: number; mirror: boolean } | null = null;
  drawing: Pt[] | null = null;
  drag: Drag | null = null;
  mouse: Pt = { x: 0, y: 0 };
  mouseScreen: Pt = { x: 0, y: 0 };
  snapped: Pt = { x: 0, y: 0 };
  mouseInside = false;
  shiftKey = false;
  spaceDown = false;
  erc: ErcIssue[] = [];
  dpr = 1;
  grid = 1.27;
  readonly ctx: CanvasRenderingContext2D;
  private listeners: Listener[] = [];
  private raf = 0;
  private fitted = false;
  private clipboard: SchItem[] = [];
  private junctionCache: { key: string; pts: Pt[] } | null = null;

  constructor(public canvas: HTMLCanvasElement, public host: Editor, public ui: EditorUI) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    host.on((w) => {
      if (w === 'doc') {
        const ids = new Set(this.sch.items.map((i) => i.id));
        for (const id of [...this.selection]) if (!ids.has(id)) this.selection.delete(id);
        this.erc = [];
        this.requestRender();
      }
    });
    this.bind();
    this.resize();
  }

  get sch(): Schematic {
    if (!this.host.doc.schematic) this.host.doc.schematic = emptySchematic();
    return this.host.doc.schematic;
  }

  on(l: Listener) {
    this.listeners.push(l);
  }

  emit(w: Parameters<Listener>[0]) {
    for (const l of this.listeners) l(w);
  }

  /** Called inside every schematic edit (same undo step), e.g. to sync the PCB. */
  afterEdit?: () => void;

  edit(fn: () => void) {
    this.sch; // make sure it exists before the snapshot
    this.host.edit(() => {
      fn();
      this.afterEdit?.();
    });
  }

  item(id: string) {
    return this.sch.items.find((i) => i.id === id);
  }

  selectedItems() {
    return this.sch.items.filter((i) => this.selection.has(i.id));
  }

  select(ids: string[], additive = false) {
    if (!additive) this.selection.clear();
    for (const id of ids) this.selection.add(id);
    this.requestRender();
    this.emit('selection');
  }

  // ------------------------------------------------------------ view

  resize() {
    const parent = this.canvas.parentElement!;
    if (parent.clientWidth < 2) return;
    this.dpr = window.devicePixelRatio || 1;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    if (!this.fitted && w > 100 && h > 100) {
      this.fitted = true;
      this.zoomFit();
    }
    this.requestRender();
  }

  get cssW() {
    return this.canvas.width / this.dpr;
  }
  get cssH() {
    return this.canvas.height / this.dpr;
  }

  toWorld(x: number, y: number): Pt {
    const s = this.view.scale;
    return { x: (x - this.cssW / 2) / s + this.view.cx, y: (this.cssH / 2 - y) / s + this.view.cy };
  }

  toScreen(p: Pt): Pt {
    const s = this.view.scale;
    return { x: this.cssW / 2 + (p.x - this.view.cx) * s, y: this.cssH / 2 - (p.y - this.view.cy) * s };
  }

  zoomAt(f: number, sx = this.cssW / 2, sy = this.cssH / 2) {
    const before = this.toWorld(sx, sy);
    this.view.scale = Math.min(200, Math.max(0.5, this.view.scale * f));
    const after = this.toWorld(sx, sy);
    this.view.cx += before.x - after.x;
    this.view.cy += before.y - after.y;
    this.requestRender();
    this.emit('view');
  }

  zoomFit() {
    const b = this.contentBox();
    if (!boxValid(b)) {
      this.view = { cx: 60, cy: 40, scale: Math.max(2, Math.min(this.cssW / 160, this.cssH / 110)) };
    } else {
      const w = Math.max(20, b.x1 - b.x0);
      const h = Math.max(20, b.y1 - b.y0);
      this.view.cx = (b.x0 + b.x1) / 2;
      this.view.cy = (b.y0 + b.y1) / 2;
      this.view.scale = Math.max(0.5, Math.min(40, Math.min(this.cssW / (w * 1.15), this.cssH / (h * 1.15))));
    }
    this.requestRender();
    this.emit('view');
  }

  contentBox(): BBox {
    const b = emptyBox();
    for (const it of this.sch.items) {
      const ib = this.itemBox(it);
      if (boxValid(ib)) boxAdd(boxAdd(b, ib.x0, ib.y0), ib.x1, ib.y1);
    }
    return b;
  }

  itemBox(it: SchItem): BBox {
    const b = emptyBox();
    switch (it.type) {
      case 'symbol':
        return symWorldBox(it);
      case 'wire':
        for (const p of it.pts) boxAdd(b, p.x, p.y, 0.3);
        return b;
      case 'label': {
        const w = it.text.length * 0.8 + 0.6;
        const vertical = it.rot === 90 || it.rot === 270;
        const dir = it.rot === 180 || it.rot === 270 ? -1 : 1;
        if (vertical) {
          boxAdd(b, it.x - 1.6, it.y);
          boxAdd(b, it.x + 0.3, it.y + dir * w);
        } else {
          boxAdd(b, it.x, it.y - 0.3);
          boxAdd(b, it.x + dir * w, it.y + 1.8);
        }
        return b;
      }
      case 'stext':
        boxAdd(b, it.x, it.y - it.size / 2);
        boxAdd(b, it.x + it.text.length * it.size * 0.6, it.y + it.size / 2);
        return b;
    }
  }

  // ------------------------------------------------------------ rendering

  requestRender() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  private setWorld() {
    const s = this.view.scale * this.dpr;
    this.ctx.setTransform(s, 0, 0, -s, (this.cssW / 2 - this.view.cx * this.view.scale) * this.dpr, (this.cssH / 2 + this.view.cy * this.view.scale) * this.dpr);
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
  }

  render() {
    const c = this.ctx;
    if (this.canvas.offsetParent === null) return; // hidden tab
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = SCH_COLORS.paper;
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.setWorld();
    const px = 1 / this.view.scale;
    // grid
    let g = 2.54;
    while (g * this.view.scale < 8) g *= 2;
    const a = this.toWorld(0, this.cssH);
    const b = this.toWorld(this.cssW, 0);
    c.fillStyle = SCH_COLORS.grid;
    const sz = 1.4 * px;
    for (let x = Math.floor(a.x / g) * g; x <= b.x; x += g) for (let y = Math.floor(a.y / g) * g; y <= b.y; y += g) c.fillRect(x - sz / 2, y - sz / 2, sz, sz);

    const p = new CanvasPainter(c);
    drawSchematic(p, this.sch, { selection: this.selection, hover: this.hover });

    // wire vertex handles for a single selected wire
    if (this.selection.size === 1) {
      const it = this.item([...this.selection][0]);
      if (it?.type === 'wire') {
        c.fillStyle = '#fff';
        c.strokeStyle = SCH_COLORS.select;
        c.lineWidth = px;
        const r = 4 * px;
        for (const q of it.pts) {
          c.fillRect(q.x - r, q.y - r, 2 * r, 2 * r);
          c.strokeRect(q.x - r, q.y - r, 2 * r, 2 * r);
        }
      }
    }

    // tool previews
    c.globalAlpha = 0.6;
    if (this.tool === 'place' && this.placing && this.mouseInside) {
      const s = this.snapped;
      drawSymbol(p, { def: this.placing.def, x: s.x, y: s.y, rot: this.placing.rot, mirror: this.placing.mirror, ref: this.placing.def.prefix + '?', value: this.placing.def.value }, {});
    }
    c.globalAlpha = 1;
    if (this.drawing) {
      p.line([...this.drawing, ...this.routeTo(this.drawing[this.drawing.length - 1], this.snapped)], 0.25, SCH_COLORS.wire);
    }
    // ERC markers
    for (const e of this.erc) {
      const r = 6 * px;
      c.strokeStyle = e.severity === 'error' ? '#d0021b' : '#e89b00';
      c.lineWidth = 2 * px;
      c.beginPath();
      c.arc(e.at.x, e.at.y, r, 0, Math.PI * 2);
      c.stroke();
    }
    // box select
    const d = this.drag;
    if (d?.kind === 'box' && d.cur) {
      c.strokeStyle = SCH_COLORS.select;
      c.fillStyle = 'rgba(232,115,26,0.07)';
      c.lineWidth = px;
      c.setLineDash([4 * px, 4 * px]);
      const x0 = Math.min(d.start.x, d.cur.x);
      const y0 = Math.min(d.start.y, d.cur.y);
      c.fillRect(x0, y0, Math.abs(d.cur.x - d.start.x), Math.abs(d.cur.y - d.start.y));
      c.strokeRect(x0, y0, Math.abs(d.cur.x - d.start.x), Math.abs(d.cur.y - d.start.y));
      c.setLineDash([]);
    }
    if (this.mouseInside && this.tool !== 'select') {
      const s = this.snapped;
      c.strokeStyle = 'rgba(0,0,0,0.45)';
      c.lineWidth = px;
      c.beginPath();
      c.moveTo(s.x - 8 * px, s.y);
      c.lineTo(s.x + 8 * px, s.y);
      c.moveTo(s.x, s.y - 8 * px);
      c.lineTo(s.x, s.y + 8 * px);
      c.stroke();
    }
  }

  // ------------------------------------------------------------ snapping & hits

  private connectionPoints(): Pt[] {
    const pts: Pt[] = [];
    for (const it of this.sch.items) {
      if (it.type === 'symbol') for (const p of symbolPins(it)) pts.push(p.at);
      else if (it.type === 'wire') pts.push(...it.pts);
    }
    return pts;
  }

  snapPoint(p: Pt): { pt: Pt; target: boolean } {
    if (this.tool === 'wire' || this.tool === 'label') {
      const tol = 8 / this.view.scale;
      let best: Pt | null = null;
      let bd = tol;
      for (const q of this.connectionPoints()) {
        const d = dist(p, q);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
      if (best) return { pt: { ...best }, target: true };
    }
    return { pt: { x: snap(p.x, this.grid), y: snap(p.y, this.grid) }, target: false };
  }

  hitTest(p: Pt): SchItem | null {
    const tol = 5 / this.view.scale;
    const items = [...this.sch.items].reverse();
    for (const it of items) {
      if (it.type === 'label' || it.type === 'stext') {
        const b = this.itemBox(it);
        if (p.x >= b.x0 - tol && p.x <= b.x1 + tol && p.y >= b.y0 - tol && p.y <= b.y1 + tol) return it;
      }
    }
    for (const it of items) {
      if (it.type !== 'symbol') continue;
      const l = worldToSym(it, p);
      const b = symLocalBox(it);
      if (l.x >= b.x0 - tol && l.x <= b.x1 + tol && l.y >= b.y0 - tol && l.y <= b.y1 + tol) return it;
    }
    for (const it of items) if (it.type === 'wire' && it.pts.some((q, i) => i > 0 && distPtSeg(p, it.pts[i - 1], q) <= tol)) return it;
    return null;
  }

  private vertexAt(p: Pt): { id: string; idx: number } | null {
    if (this.selection.size !== 1) return null;
    const it = this.item([...this.selection][0]);
    if (it?.type !== 'wire') return null;
    const tol = 6 / this.view.scale;
    const idx = it.pts.findIndex((q) => dist(q, p) <= tol);
    return idx >= 0 ? { id: it.id, idx } : null;
  }

  /** Orthogonal route from a to b: horizontal first, then vertical (Shift = straight line). */
  routeTo(a: Pt, b: Pt): Pt[] {
    if (this.shiftKey || a.x === b.x || a.y === b.y) return [b];
    return [{ x: b.x, y: a.y }, b];
  }

  // ------------------------------------------------------------ input

  private bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerup', (e) => this.onUp(e));
    c.addEventListener('pointerleave', () => {
      this.mouseInside = false;
      this.hover = null;
      this.requestRender();
    });
    c.addEventListener('dblclick', (e) => this.onDbl(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = c.getBoundingClientRect();
        if (!e.ctrlKey && (Math.abs(e.deltaX) > 0.5 || e.shiftKey)) {
          const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
          const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
          this.view.cx += dx / this.view.scale;
          this.view.cy -= dy / this.view.scale;
          this.requestRender();
        } else {
          const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
          const amount = Math.max(-200, Math.min(200, e.deltaY * k));
          this.zoomAt(Math.exp(-amount * (e.ctrlKey ? 0.01 : 0.0022)), e.clientX - r.left, e.clientY - r.top);
        }
      },
      { passive: false },
    );
  }

  private track(e: { clientX: number; clientY: number; shiftKey: boolean }) {
    const r = this.canvas.getBoundingClientRect();
    this.mouseScreen = { x: e.clientX - r.left, y: e.clientY - r.top };
    this.mouse = this.toWorld(this.mouseScreen.x, this.mouseScreen.y);
    this.shiftKey = e.shiftKey;
    this.snapped = this.snapPoint(this.mouse).pt;
    this.mouseInside = true;
    this.emit('cursor');
  }

  private onDown(e: PointerEvent) {
    this.canvas.focus();
    this.track(e);
    this.canvas.setPointerCapture(e.pointerId);
    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      this.drag = { kind: 'pan', start: this.mouse, startScreen: this.mouseScreen, moved: false, view: { cx: this.view.cx, cy: this.view.cy } };
      return;
    }
    if (e.button === 2) return this.onRight(e);
    if (e.button !== 0) return;
    switch (this.tool) {
      case 'place':
        return this.placeSymbol();
      case 'wire':
        return this.wireClick();
      case 'label':
        void this.addLabel();
        return;
      case 'text':
        void this.addText();
        return;
      case 'select':
        return this.selectDown(e);
    }
  }

  private selectDown(e: PointerEvent) {
    const p = this.mouse;
    const v = this.vertexAt(p);
    if (v) {
      this.drag = { kind: 'vertex', start: p, startScreen: this.mouseScreen, moved: false, snapshot: JSON.stringify(this.host.doc), vertex: v };
      return;
    }
    const hit = this.hitTest(p);
    if (!hit) {
      if (!e.shiftKey) this.select([]);
      this.drag = { kind: 'box', start: p, startScreen: this.mouseScreen, moved: false, additive: e.shiftKey };
      return;
    }
    if (e.shiftKey) {
      if (this.selection.has(hit.id)) this.selection.delete(hit.id);
      else this.selection.add(hit.id);
      this.select([...this.selection]);
    } else if (!this.selection.has(hit.id)) this.select([hit.id]);
    const orig = new Map<string, SchItem>();
    for (const it of this.selectedItems()) orig.set(it.id, cloneDoc(it));
    // Wires whose ends touch moving pins follow along (rubber-banding).
    const pinPts: Pt[] = [];
    for (const it of orig.values()) if (it.type === 'symbol') pinPts.push(...symbolPins(it).map((x) => x.at));
    const attached: NonNullable<Drag['attached']> = [];
    for (const w of this.sch.items) {
      if (w.type !== 'wire' || this.selection.has(w.id)) continue;
      const ends = [0, w.pts.length - 1];
      for (const idx of ends) {
        if (!pinPts.some((q) => dist(q, w.pts[idx]) < 1e-3)) continue;
        const nIdx = idx === 0 ? 1 : w.pts.length - 2;
        const n = w.pts[nIdx];
        const me = w.pts[idx];
        let neighbour: { idx: number; orig: Pt; axis: 'x' | 'y' } | undefined;
        // Keep the wire orthogonal by sliding the neighbouring corner too.
        if (w.pts.length > 2 && nIdx !== 0 && nIdx !== w.pts.length - 1) {
          if (Math.abs(n.y - me.y) < 1e-6) neighbour = { idx: nIdx, orig: { ...n }, axis: 'y' };
          else if (Math.abs(n.x - me.x) < 1e-6) neighbour = { idx: nIdx, orig: { ...n }, axis: 'x' };
        }
        attached.push({ id: w.id, idx, orig: { ...me }, neighbour });
      }
    }
    const anchor = hit.type === 'wire' ? hit.pts[0] : { x: hit.x, y: hit.y };
    this.drag = { kind: 'move', start: p, startScreen: this.mouseScreen, moved: false, snapshot: JSON.stringify(this.host.doc), orig, anchor: { ...anchor }, attached };
  }

  private onMove(e: PointerEvent) {
    this.track(e);
    const d = this.drag;
    if (!d) {
      if (this.tool === 'select') {
        const h = this.hitTest(this.mouse);
        this.hover = h?.id ?? null;
        this.canvas.style.cursor = this.spaceDown ? 'grab' : this.vertexAt(this.mouse) ? 'move' : h ? 'pointer' : 'default';
      }
      this.requestRender();
      return;
    }
    if (Math.hypot(this.mouseScreen.x - d.startScreen.x, this.mouseScreen.y - d.startScreen.y) > 3) d.moved = true;
    if (d.kind === 'pan') {
      this.view.cx = d.view!.cx - (this.mouseScreen.x - d.startScreen.x) / this.view.scale;
      this.view.cy = d.view!.cy + (this.mouseScreen.y - d.startScreen.y) / this.view.scale;
    } else if (d.kind === 'box') d.cur = this.mouse;
    else if (d.kind === 'vertex' && d.moved) {
      const w = this.item(d.vertex!.id) as SchWire | undefined;
      if (w) w.pts[d.vertex!.idx] = this.snapped;
    } else if (d.kind === 'move' && d.moved) {
      const a = d.anchor!;
      const dx = snap(a.x + this.mouse.x - d.start.x, this.grid) - a.x;
      const dy = snap(a.y + this.mouse.y - d.start.y, this.grid) - a.y;
      for (const [id, o] of d.orig!) {
        const idx = this.sch.items.findIndex((i) => i.id === id);
        if (idx < 0) continue;
        const c = cloneDoc(o);
        moveItem(c, dx, dy);
        this.sch.items[idx] = c;
      }
      for (const at of d.attached!) {
        const w = this.item(at.id) as SchWire | undefined;
        if (!w) continue;
        w.pts[at.idx] = { x: round6(at.orig.x + dx), y: round6(at.orig.y + dy) };
        if (at.neighbour) {
          const n = { ...at.neighbour.orig };
          if (at.neighbour.axis === 'y') n.y = round6(n.y + dy);
          else n.x = round6(n.x + dx);
          w.pts[at.neighbour.idx] = n;
        }
      }
    }
    this.requestRender();
  }

  private onUp(e: PointerEvent) {
    this.track(e);
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === 'box' && d.moved && d.cur) {
      const x0 = Math.min(d.start.x, d.cur.x);
      const x1 = Math.max(d.start.x, d.cur.x);
      const y0 = Math.min(d.start.y, d.cur.y);
      const y1 = Math.max(d.start.y, d.cur.y);
      const crossing = d.cur.x < d.start.x;
      const ids = this.sch.items
        .filter((it) => {
          const b = this.itemBox(it);
          return crossing ? b.x0 <= x1 && b.x1 >= x0 && b.y0 <= y1 && b.y1 >= y0 : b.x0 >= x0 && b.x1 <= x1 && b.y0 >= y0 && b.y1 <= y1;
        })
        .map((i) => i.id);
      this.select(ids, d.additive);
    } else if ((d.kind === 'move' || d.kind === 'vertex') && d.moved) {
      // Commit as one undo step: restore the snapshot, then redo the change through edit().
      const after = JSON.stringify(this.sch.items);
      this.host.doc = JSON.parse(d.snapshot!);
      this.edit(() => {
        this.sch.items = JSON.parse(after);
        for (const it of this.sch.items) if (it.type === 'wire') it.pts = simplify(it.pts);
      });
    }
    this.requestRender();
  }

  private onDbl(e: MouseEvent) {
    if (this.drawing) {
      this.finishWire();
      return;
    }
    const hit = this.hitTest(this.toWorld(e.offsetX, e.offsetY));
    if (hit?.type === 'label' || hit?.type === 'stext') void this.editText(hit);
    else if (hit?.type === 'symbol') this.emit('selection');
  }

  private onRight(e: PointerEvent) {
    if (this.drawing) return this.finishWire();
    if (this.tool === 'place' && this.placing) {
      this.placing.rot = normAngle(this.placing.rot + 90);
      this.requestRender();
      return;
    }
    const hit = this.hitTest(this.mouse);
    if (hit && !this.selection.has(hit.id)) this.select([hit.id]);
    const items: { label: string; action?: () => void; disabled?: boolean; sep?: boolean }[] = [];
    if (hit) {
      items.push({ label: 'Rotate 90°   R', action: () => this.rotate(90) });
      items.push({ label: 'Mirror   F', action: () => this.mirror() });
      items.push({ label: 'Duplicate   Ctrl+D', action: () => this.duplicate() });
      items.push({ label: 'Delete   Del', action: () => this.deleteSelection() });
      if (hit.type === 'label' || hit.type === 'stext') items.push({ label: 'Edit text…', action: () => void this.editText(hit) });
    } else {
      items.push({ label: 'Paste   Ctrl+V', action: () => this.paste(), disabled: !this.clipboard.length });
      items.push({ label: 'Zoom to fit   Home', action: () => this.zoomFit() });
    }
    this.ui.contextMenu(e.clientX, e.clientY, items);
  }

  // ------------------------------------------------------------ tools & actions

  setTool(t: SchTool) {
    if (this.drawing) this.finishWire();
    this.tool = t;
    if (t !== 'place') this.placing = null;
    this.canvas.style.cursor = t === 'select' ? 'default' : 'crosshair';
    this.requestRender();
    this.emit('tool');
  }

  startPlacing(def: SymbolDef) {
    this.setTool('place');
    this.placing = { def, rot: 0, mirror: false };
    this.emit('tool');
  }

  cancel() {
    if (this.drawing) return this.finishWire();
    if (this.tool !== 'select') return this.setTool('select');
    if (this.selection.size) this.select([]);
    if (this.erc.length) {
      this.erc = [];
      this.requestRender();
    }
  }

  private placeSymbol() {
    const pl = this.placing;
    if (!pl) return;
    const s = this.snapped;
    let ref = '';
    this.edit(() => {
      const sym: SchSymbol = { type: 'symbol', id: newId(this.host.doc), def: cloneDoc(pl.def), ref: nextSchRef(this.sch, pl.def.prefix), value: pl.def.value, footprint: pl.def.footprint, x: s.x, y: s.y, rot: pl.rot, mirror: pl.mirror };
      ref = sym.ref;
      this.sch.items.push(sym);
    });
    if (!pl.def.power) this.ui.toast(`Placed ${ref} — click to place another, Esc to stop`);
  }

  private wireClick() {
    const { pt, target } = this.snapPoint(this.mouse);
    if (!this.drawing) {
      this.drawing = [pt];
      this.emit('tool');
      return;
    }
    const last = this.drawing[this.drawing.length - 1];
    for (const q of this.routeTo(last, pt)) if (dist(q, this.drawing[this.drawing.length - 1]) > 1e-6) this.drawing.push(q);
    // Clicking on a pin or wire finishes the wire.
    if (target && this.drawing.length > 1) this.finishWire();
    this.requestRender();
  }

  finishWire() {
    const pts = this.drawing ? simplify(this.drawing) : null;
    this.drawing = null;
    if (pts && pts.length >= 2) this.edit(() => this.sch.items.push({ type: 'wire', id: newId(this.host.doc), pts }));
    this.requestRender();
    this.emit('tool');
  }

  undoLastPoint(): boolean {
    if (!this.drawing) return false;
    this.drawing.pop();
    if (!this.drawing.length) this.drawing = null;
    this.requestRender();
    return true;
  }

  private async addLabel() {
    const at = this.snapped;
    const name = await this.ui.prompt('Net label', '');
    if (!name) return;
    this.edit(() => this.sch.items.push({ type: 'label', id: newId(this.host.doc), x: at.x, y: at.y, text: name.trim(), rot: 0 }));
  }

  private async addText() {
    const at = this.snapped;
    const t = await this.ui.prompt('Text', '');
    if (!t) return;
    this.edit(() => this.sch.items.push({ type: 'stext', id: newId(this.host.doc), x: at.x, y: at.y, text: t, size: 1.6 }));
  }

  async editText(it: SchLabel | SchText) {
    const t = await this.ui.prompt(it.type === 'label' ? 'Net label' : 'Text', it.text);
    if (t === null || t === it.text) return;
    this.edit(() => ((this.item(it.id) as SchLabel | SchText).text = t));
  }

  update<T extends SchItem>(id: string, fn: (it: T) => void) {
    this.edit(() => {
      const it = this.item(id) as T | undefined;
      if (it) fn(it);
    });
  }

  deleteSelection() {
    const ids = new Set(this.selection);
    if (!ids.size) return;
    this.edit(() => (this.sch.items = this.sch.items.filter((i) => !ids.has(i.id))));
    this.select([]);
  }

  selectAll() {
    this.select(this.sch.items.map((i) => i.id));
  }

  rotate(deg: number) {
    if (this.tool === 'place' && this.placing) {
      this.placing.rot = normAngle(this.placing.rot + deg);
      this.requestRender();
      return;
    }
    const items = this.selectedItems();
    if (!items.length) return;
    const single = items.length === 1 && items[0].type !== 'wire';
    let c: Pt;
    if (single) c = { x: (items[0] as SchSymbol).x, y: (items[0] as SchSymbol).y };
    else {
      const b = emptyBox();
      for (const it of items) {
        const ib = this.itemBox(it);
        boxAdd(boxAdd(b, ib.x0, ib.y0), ib.x1, ib.y1);
      }
      c = { x: snap((b.x0 + b.x1) / 2, this.grid), y: snap((b.y0 + b.y1) / 2, this.grid) };
    }
    const rot = (p: Pt) => {
      const r = rotatePt({ x: p.x - c.x, y: p.y - c.y }, deg);
      return { x: round6(r.x + c.x), y: round6(r.y + c.y) };
    };
    this.edit(() => {
      for (const o of items) {
        const it = this.item(o.id)!;
        if (it.type === 'wire') it.pts = it.pts.map(rot);
        else {
          const np = rot(it);
          it.x = np.x;
          it.y = np.y;
          if (it.type === 'symbol' || it.type === 'label') it.rot = normAngle(it.rot + deg);
        }
      }
    });
  }

  mirror() {
    if (this.tool === 'place' && this.placing) {
      this.placing.mirror = !this.placing.mirror;
      this.requestRender();
      return;
    }
    const items = this.selectedItems().filter((i) => i.type === 'symbol' || i.type === 'label');
    if (!items.length) return;
    this.edit(() => {
      for (const o of items) {
        const it = this.item(o.id)!;
        if (it.type === 'symbol') it.mirror = !it.mirror;
        else if (it.type === 'label') it.rot = normAngle(it.rot + 180);
      }
    });
  }

  nudge(dx: number, dy: number) {
    const items = this.selectedItems();
    if (!items.length) return;
    this.edit(() => items.forEach((o) => moveItem(this.item(o.id)!, dx, dy)));
  }

  copy() {
    this.clipboard = cloneDoc(this.selectedItems());
    if (this.clipboard.length) this.ui.toast(`Copied ${this.clipboard.length} item(s)`);
  }

  cut() {
    this.copy();
    this.deleteSelection();
  }

  paste(items = this.clipboard, offset = 5.08) {
    if (!items.length) return;
    const ids: string[] = [];
    this.edit(() => {
      for (const src of cloneDoc(items)) {
        src.id = newId(this.host.doc);
        if (src.type === 'symbol' && !src.def.power) src.ref = nextSchRef(this.sch, src.def.prefix);
        moveItem(src, offset, -offset);
        this.sch.items.push(src);
        ids.push(src.id);
      }
    });
    this.select(ids);
  }

  duplicate() {
    this.paste(cloneDoc(this.selectedItems()));
  }

  junctions(): Pt[] {
    const key = JSON.stringify(this.sch.items.length) + this.host.doc.nextId;
    if (this.junctionCache?.key !== key) this.junctionCache = { key, pts: connectivity(this.sch).junctions };
    return this.junctionCache.pts;
  }
}

export function moveItem(it: SchItem, dx: number, dy: number) {
  if (it.type === 'wire') it.pts = it.pts.map((p) => ({ x: round6(p.x + dx), y: round6(p.y + dy) }));
  else {
    it.x = round6(it.x + dx);
    it.y = round6(it.y + dy);
  }
}

/** Remove repeated and collinear points from a wire. */
export function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) if (!out.length || dist(out[out.length - 1], p) > 1e-6) out.push(p);
  for (let i = out.length - 2; i > 0; i--) {
    const a = out[i - 1];
    const b = out[i];
    const c = out[i + 1];
    if (Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) < 1e-9) out.splice(i, 1);
  }
  return out;
}
