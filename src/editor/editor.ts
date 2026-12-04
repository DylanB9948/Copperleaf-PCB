import { allPads, buildArtwork, padPrims, type Artwork } from '../model/artwork';
import {
  anchorOf,
  cloneDoc,
  compToWorld,
  componentFromFootprint,
  copperLayers,
  graphicStrokes,
  isCopper,
  itemBox,
  newDoc,
  newId,
  nextRef,
  padBox,
  round6,
  translateItem,
  worldPads,
  worldToComp,
} from '../model/doc';
import { computeConnectivity, ratsnest, shapeGap, type RatLine, type Violation } from '../model/drc';
import type { Footprint } from '../model/footprints';
import { boxAdd, boxValid, clean, constrain45, dist, distPtSeg, emptyBox, fillet, normAngle, pointInPoly, rectPoly, rotatePt, snap, snapPt, type BBox } from '../model/geometry';
import { measureText } from '../model/font';
import type { Component, CopperLayer, Doc, DrawLayer, FreePad, Item, PadDef, Pt, Side, TextItem, Track } from '../model/types';
import { fmtLen } from '../ui/units';
import { primKey, render } from './render';

export type Tool = 'select' | 'trace' | 'via' | 'pad' | 'text' | 'fill' | 'outline' | 'cutout' | 'measure' | 'place';

export interface Drag {
  kind: 'move' | 'box' | 'vertex' | 'pan' | 'measure';
  start: Pt;
  startScreen: Pt;
  cur?: Pt;
  moved: boolean;
  snapshot?: string;
  orig?: Map<string, Item>;
  anchor?: Pt;
  attached?: { id: string; idx: number; orig: Pt }[];
  vertex?: { id: string; idx: number };
  view?: { cx: number; cy: number };
  additive?: boolean;
}

export interface EditorUI {
  prompt(title: string, value: string): Promise<string | null>;
  contextMenu(x: number, y: number, items: { label: string; action?: () => void; disabled?: boolean; sep?: boolean }[]): void;
  toast(msg: string): void;
}

type Listener = (what: 'doc' | 'selection' | 'tool' | 'view' | 'cursor') => void;

const OUTLINE = '__outline';

export class Editor {
  doc: Doc = newDoc();
  selection = new Set<string>();
  tool: Tool = 'select';
  layer: DrawLayer = 'top';
  view = { cx: 50, cy: 40, scale: 8 };
  visible: Record<string, boolean> = { top: true, in1: true, in2: true, bottom: true, silkTop: true, silkBottom: true, outline: true, drill: true, padNumbers: true, ratsnest: true };
  modified = false;
  fileName = 'Untitled.clpcb';
  filePath: string | undefined;
  mouse: Pt = { x: 0, y: 0 };
  mouseScreen: Pt = { x: 0, y: 0 };
  snapped: Pt = { x: 0, y: 0 };
  mouseInside = false;
  placing: { fp: Footprint; rot: number; side: Side } | null = null;
  drawing: Pt[] | null = null;
  measure: { a: Pt; b: Pt } | null = null;
  drag: Drag | null = null;
  hover: string | null = null;
  highlight: Set<string> | null = null;
  violations: Violation[] = [];
  dpr = 1;
  shiftKey = false;
  spaceDown = false;
  /** Called inside the edit when components are deleted (to keep the schematic in sync). */
  onComponentsDeleted?: (cs: Component[]) => void;
  /** Fill tool draws keep-out areas instead of copper. */
  fillKeepout = false;

  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private art: Artwork | null = null;
  private rats: RatLine[] | null = null;
  private boxCache = new Map<string, BBox>();
  private listeners: Listener[] = [];
  private raf = 0;
  private fitted = false;
  private clipboard: Item[] = [];
  private pasteCount = 0;

  readonly ctx: CanvasRenderingContext2D;

  constructor(public canvas: HTMLCanvasElement, public ui: EditorUI) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.bindEvents();
    this.resize();
  }

  // ------------------------------------------------------------ events/state

  on(l: Listener) {
    this.listeners.push(l);
  }

  emit(what: Parameters<Listener>[0]) {
    for (const l of this.listeners) l(what);
  }

  requestRender() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      render(this);
    });
  }

  artwork(): Artwork {
    if (!this.art) this.art = buildArtwork(this.doc);
    return this.art;
  }

  ratsnest(): RatLine[] {
    if (!this.rats) this.rats = ratsnest(this.doc);
    return this.rats;
  }

  /** Description of the pad under the cursor (for the status bar). */
  padInfo(): string {
    const hit = this.padAt(this.mouse);
    if (!hit) return '';
    const pad = hit.comp ? hit.comp.pads[hit.index] : hit.pad!;
    const who = hit.comp ? `${hit.comp.ref} pin ${pad.num}` : 'Pad';
    return pad.net ? `${who} · net ${pad.net}` : who;
  }

  itemBoxCached(it: Item): BBox {
    let b = this.boxCache.get(it.id);
    if (!b) {
      b = itemBox(it);
      this.boxCache.set(it.id, b);
    }
    return b;
  }

  /** Call after any document mutation. */
  changed(markModified = true) {
    this.art = null;
    this.rats = null;
    this.boxCache.clear();
    this.highlight = null;
    if (this.violations.length) this.violations = [];
    if (markModified) this.modified = true;
    this.requestRender();
    this.emit('doc');
  }

  /** Save an undo point. */
  checkpoint() {
    this.undoStack.push(JSON.stringify(this.doc));
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Called inside every edit, after the change (used to keep the schematic in sync). */
  afterEdit?: () => void;

  edit(fn: () => void) {
    this.checkpoint();
    fn();
    this.afterEdit?.();
    this.changed();
  }

  canUndo() {
    return this.undoStack.length > 0;
  }
  canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push(JSON.stringify(this.doc));
    this.doc = JSON.parse(s);
    this.pruneSelection();
    this.changed();
  }

  redo() {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(JSON.stringify(this.doc));
    this.doc = JSON.parse(s);
    this.pruneSelection();
    this.changed();
  }

  setDoc(doc: Doc, fileName?: string, filePath?: string) {
    this.doc = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.selection.clear();
    this.fileName = fileName ?? 'Untitled.clpcb';
    this.filePath = filePath;
    this.cancelTool();
    if (!copperLayers(doc).includes(this.layer as CopperLayer) && isCopper(this.layer)) this.layer = 'top';
    this.changed(false);
    this.modified = false;
    this.zoomFit();
    this.emit('selection');
    this.emit('doc');
  }

  private pruneSelection() {
    const ids = new Set(this.doc.items.map((i) => i.id));
    for (const id of [...this.selection]) if (id !== OUTLINE && !ids.has(id)) this.selection.delete(id);
    this.emit('selection');
  }

  getItem(id: string): Item | undefined {
    return this.doc.items.find((i) => i.id === id);
  }

  selectedItems(): Item[] {
    return this.doc.items.filter((i) => this.selection.has(i.id));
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
    this.dpr = window.devicePixelRatio || 1;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.canvas.width = Math.max(1, Math.round(w * this.dpr));
    this.canvas.height = Math.max(1, Math.round(h * this.dpr));
    // Fit the board once the canvas has its real size for the first time.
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

  screenXform() {
    const s = this.view.scale;
    return { s, ox: this.cssW / 2 - this.view.cx * s, oy: this.cssH / 2 + this.view.cy * s };
  }

  toScreen(p: Pt): Pt {
    const { s, ox, oy } = this.screenXform();
    return { x: ox + p.x * s, y: oy - p.y * s };
  }

  toWorld(x: number, y: number): Pt {
    const { s, ox, oy } = this.screenXform();
    return { x: (x - ox) / s, y: (oy - y) / s };
  }

  visibleBox(): BBox {
    const a = this.toWorld(0, this.cssH);
    const b = this.toWorld(this.cssW, 0);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  }

  zoomAt(factor: number, sx = this.cssW / 2, sy = this.cssH / 2) {
    const before = this.toWorld(sx, sy);
    this.view.scale = Math.min(400, Math.max(0.5, this.view.scale * factor));
    const after = this.toWorld(sx, sy);
    this.view.cx += before.x - after.x;
    this.view.cy += before.y - after.y;
    this.requestRender();
    this.emit('view');
  }

  zoomFit() {
    const b = emptyBox();
    for (const p of this.doc.board.outline) boxAdd(b, p.x, p.y);
    for (const it of this.doc.items) {
      const ib = this.itemBoxCached(it);
      if (boxValid(ib)) {
        boxAdd(b, ib.x0, ib.y0);
        boxAdd(b, ib.x1, ib.y1);
      }
    }
    if (!boxValid(b)) return;
    this.zoomToBox(b);
  }

  zoomToBox(b: BBox, margin = 0.08) {
    const w = Math.max(1, b.x1 - b.x0);
    const h = Math.max(1, b.y1 - b.y0);
    this.view.cx = (b.x0 + b.x1) / 2;
    this.view.cy = (b.y0 + b.y1) / 2;
    this.view.scale = Math.max(0.5, Math.min(400, Math.min(this.cssW / (w * (1 + 2 * margin)), this.cssH / (h * (1 + 2 * margin)))));
    this.requestRender();
    this.emit('view');
  }

  // ------------------------------------------------------------ tools

  setTool(t: Tool) {
    if (this.drawing && this.tool === 'trace') this.finishDrawing();
    this.drawing = null;
    this.measure = null;
    if (t !== 'place') this.placing = null;
    this.tool = t;
    if (t === 'fill' && !isCopper(this.layer)) this.layer = 'top';
    this.canvas.style.cursor = t === 'select' ? 'default' : 'crosshair';
    this.requestRender();
    this.emit('tool');
  }

  startPlacing(fp: Footprint) {
    this.setTool('place');
    this.placing = { fp, rot: 0, side: this.layer === 'bottom' || this.layer === 'silkBottom' ? 'bottom' : 'top' };
    this.requestRender();
    this.emit('tool');
  }

  cancelTool() {
    if (this.drawing) {
      this.drawing = null;
      this.requestRender();
      this.emit('tool');
      return;
    }
    if (this.measure) {
      this.measure = null;
      this.requestRender();
      return;
    }
    if (this.tool !== 'select') {
      this.setTool('select');
      return;
    }
    if (this.selection.size) this.select([]);
    if (this.violations.length || this.highlight) {
      this.violations = [];
      this.highlight = null;
      this.requestRender();
    }
  }

  setLayer(l: DrawLayer) {
    this.layer = l;
    if (this.placing) this.placing.side = l === 'bottom' || l === 'silkBottom' ? 'bottom' : 'top';
    this.requestRender();
    this.emit('tool');
  }

  ghostComponent(at: Pt): Component {
    const p = this.placing!;
    const c = componentFromFootprint(this.doc, p.fp, at.x, at.y, p.rot, p.side);
    this.doc.nextId--; // ghost does not consume an id
    return c;
  }

  drawLayer(): DrawLayer {
    return this.layer;
  }

  drawWidth(): number {
    return isCopper(this.layer) ? this.doc.settings.traceWidth : 0.2;
  }

  drawCursor(): Pt {
    const last = this.drawing?.[this.drawing.length - 1];
    if (last && this.shiftKey) return constrain45(last, this.snapped);
    return this.snapped;
  }

  measureLabel(): string {
    if (!this.measure) return '';
    const u = this.doc.settings.units;
    const { a, b } = this.measure;
    return `${fmtLen(dist(a, b), u)}   (dx ${fmtLen(b.x - a.x, u)}, dy ${fmtLen(b.y - a.y, u)})`;
  }

  // ------------------------------------------------------------ snapping & hit testing

  /** Snap to grid, or to nearby pads / vias / track ends when routing. */
  snapPoint(p: Pt): { pt: Pt; target?: 'pad' | 'via' | 'track' } {
    const g = this.doc.settings.grid;
    if (this.tool === 'trace' || this.tool === 'via' || this.tool === 'measure') {
      const tol = 10 / this.view.scale;
      let best: { pt: Pt; target: 'pad' | 'via' | 'track'; d: number } | null = null;
      const consider = (q: Pt, r: number, target: 'pad' | 'via' | 'track') => {
        const d = dist(p, q);
        if (d <= Math.max(tol, r) && (!best || d < best.d)) best = { pt: { x: q.x, y: q.y }, target, d };
      };
      for (const pad of allPads(this.doc)) consider(pad, Math.min(pad.w, pad.h) / 2, 'pad');
      for (const it of this.doc.items) {
        if (it.type === 'via') consider(it, it.d / 2, 'via');
        else if (it.type === 'track' && isCopper(it.layer)) for (const q of it.pts) consider(q, it.width / 2, 'track');
      }
      if (best) return best;
    }
    return { pt: snapPt(p, g) };
  }

  private tol(): number {
    return 5 / this.view.scale;
  }

  private layerVisible(l: string) {
    return this.visible[l] !== false;
  }

  /** Item under the point, honoring layer visibility and priorities. */
  hitTest(p: Pt): Item | null {
    const tol = this.tol();
    const probe = { kind: 'cap' as const, a: p, b: p, r: tol };
    const items = this.doc.items;
    const activeFirst = (l: string) => (l === this.layer ? 0 : 1);
    // 1. vias and free pads
    for (const it of [...items].reverse()) {
      if (it.type === 'via' && dist(p, it) <= it.d / 2 + tol) return it;
      if (it.type === 'pad' && this.padVisible(it) && padPrims(it).some((pr) => shapeGap(probe, primShape(pr)) <= 0)) return it;
    }
    // 2. tracks on the active layer, then components, texts, other tracks
    const tracks = items.filter((i): i is Track => i.type === 'track' && this.layerVisible(i.layer)).sort((a, b) => activeFirst(a.layer) - activeFirst(b.layer));
    const hitTrack = (t: Track) => t.pts.some((q, i) => (i === 0 && t.pts.length === 1 ? dist(p, q) : i > 0 ? distPtSeg(p, t.pts[i - 1], q) : Infinity) <= t.width / 2 + tol);
    for (const t of tracks) if (t.layer === this.layer && hitTrack(t)) return t;
    const comps = items.filter((i): i is Component => i.type === 'component').sort((a, b) => (a.side === b.side ? 0 : a.side === (this.layer === 'bottom' ? 'bottom' : 'top') ? -1 : 1));
    for (const c of comps.reverse()) {
      if (!this.layerVisible(c.side === 'top' ? 'silkTop' : 'silkBottom') && !this.layerVisible(c.side)) continue;
      const local = worldToComp(c, p);
      const b = this.localBox(c);
      if (local.x >= b.x0 - tol && local.x <= b.x1 + tol && local.y >= b.y0 - tol && local.y <= b.y1 + tol) return c;
    }
    for (const it of [...items].reverse()) {
      if (it.type !== 'text' || !this.layerVisible(it.layer)) continue;
      const m = measureText(it.text, it.size);
      const l = rotatePt({ x: p.x - it.x, y: p.y - it.y }, -it.rot);
      if (Math.abs(l.x) <= m.w / 2 + tol && Math.abs(l.y) <= m.h / 2 + tol) return it;
    }
    for (const t of tracks) if (hitTrack(t)) return t;
    // 3. fills (inside or on edge)
    for (const it of [...items].reverse()) {
      if (it.type !== 'fill' || !this.layerVisible(it.layer)) continue;
      if (pointInPoly(p, it.pts) || it.pts.some((q, i) => distPtSeg(p, q, it.pts[(i + 1) % it.pts.length]) <= tol)) return it;
    }
    return null;
  }

  private padVisible(p: FreePad) {
    return p.drill > 0 ? true : this.layerVisible(p.side ?? 'top');
  }

  /** Bounding box of a component in its local coordinates (for hit testing). */
  localBox(c: Component): BBox {
    const b = emptyBox();
    for (const p of c.pads) padBox({ ...p }, b);
    for (const g of c.graphics) for (const s of graphicStrokes(g)) for (const q of s) boxAdd(b, q.x, q.y, g.w / 2);
    if (!boxValid(b)) boxAdd(b, 0, 0, 1);
    return b;
  }

  /** Which pad (of any component or free pad) is at p. */
  padAt(p: Pt): { comp?: Component; index: number; pad?: FreePad } | null {
    const probe = { kind: 'cap' as const, a: p, b: p, r: this.tol() * 0.5 };
    for (const it of [...this.doc.items].reverse()) {
      if (it.type === 'component') {
        const pads = worldPads(it);
        for (let i = 0; i < pads.length; i++) if (padPrims(pads[i]).some((pr) => shapeGap(probe, primShape(pr)) <= 0)) return { comp: it, index: i };
      } else if (it.type === 'pad' && padPrims(it).some((pr) => shapeGap(probe, primShape(pr)) <= 0)) return { pad: it, index: -1 };
    }
    return null;
  }

  private vertexAt(p: Pt): { id: string; idx: number; mid: boolean } | null {
    if (this.selection.size !== 1) return null;
    const id = [...this.selection][0];
    const tol = 6 / this.view.scale;
    let pts: Pt[] | null = null;
    let closed = false;
    if (id === OUTLINE || id.startsWith('__cutout:')) {
      pts = this.pointsOf(id);
      closed = true;
    } else {
      const it = this.getItem(id);
      if (it?.type === 'track') pts = it.pts;
      else if (it?.type === 'fill') {
        pts = it.pts;
        closed = true;
      }
    }
    if (!pts) return null;
    for (let i = 0; i < pts.length; i++) if (dist(p, pts[i]) <= tol) return { id, idx: i, mid: false };
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (dist(p, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) <= tol) return { id, idx: i + 1, mid: true };
    }
    return null;
  }

  /** Board outline or cut-out edge under the point. */
  private outlineHit(p: Pt): string | null {
    if (!this.visible.outline) return null;
    const tol = this.tol();
    const near = (o: Pt[]) => o.some((q, i) => distPtSeg(p, q, o[(i + 1) % o.length]) <= tol);
    const cut = this.doc.board.cutouts ?? [];
    for (let i = 0; i < cut.length; i++) if (near(cut[i]) || pointInPoly(p, cut[i])) return '__cutout:' + i;
    return near(this.doc.board.outline) ? OUTLINE : null;
  }

  private pointsOf(id: string): Pt[] | null {
    if (id === OUTLINE) return this.doc.board.outline;
    if (id.startsWith('__cutout:')) return this.doc.board.cutouts?.[+id.slice(9)] ?? null;
    const it = this.getItem(id);
    return it && (it.type === 'track' || it.type === 'fill') ? it.pts : null;
  }

  // ------------------------------------------------------------ mouse

  private bindEvents() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerup', (e) => this.onUp(e));
    c.addEventListener('pointerleave', () => {
      this.mouseInside = false;
      this.hover = null;
      this.requestRender();
    });
    c.addEventListener('pointerenter', () => (this.mouseInside = true));
    c.addEventListener('dblclick', (e) => this.onDblClick(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = c.getBoundingClientRect();
        const sx = e.clientX - r.left;
        const sy = e.clientY - r.top;
        const trackpadPan = !e.ctrlKey && (Math.abs(e.deltaX) > 0.5 || e.shiftKey);
        if (trackpadPan) {
          const k = e.deltaMode === 1 ? 16 : 1;
          const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
          const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
          this.view.cx += (dx * k) / this.view.scale;
          this.view.cy -= (dy * k) / this.view.scale;
          this.requestRender();
          this.emit('view');
        } else {
          const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
          const amount = Math.max(-200, Math.min(200, e.deltaY * k));
          this.zoomAt(Math.exp(-amount * (e.ctrlKey ? 0.01 : 0.0022)), sx, sy);
        }
        this.updateMouse(e);
      },
      { passive: false },
    );
  }

  private updateMouse(e: { clientX: number; clientY: number; shiftKey: boolean }) {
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
    this.updateMouse(e);
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.mouse;
    // Pan: middle button, or space + left, or right-drag in select tool
    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      this.drag = { kind: 'pan', start: p, startScreen: this.mouseScreen, moved: false, view: { cx: this.view.cx, cy: this.view.cy } };
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button === 2) {
      this.onRightClick(e);
      return;
    }
    if (e.button !== 0) return;

    switch (this.tool) {
      case 'select':
        return this.selectDown(e);
      case 'place':
        return this.placeComponent();
      case 'via':
        return this.addVia(this.snapped);
      case 'pad':
        return this.addPad(this.snapped);
      case 'text':
        void this.addText(this.snapped);
        return;
      case 'measure':
        this.measure = { a: this.snapped, b: this.snapped };
        this.drag = { kind: 'measure', start: this.snapped, startScreen: this.mouseScreen, moved: false };
        this.requestRender();
        return;
      case 'trace':
      case 'fill':
      case 'outline':
      case 'cutout':
        return this.drawClick();
    }
  }

  private selectDown(e: PointerEvent) {
    const p = this.mouse;
    // Vertex / midpoint handles of a single selected track, fill or outline
    const v = this.vertexAt(p);
    if (v) {
      const snapshot = JSON.stringify(this.doc);
      const pts = this.pointsOf(v.id)!;
      if (v.mid) pts.splice(v.idx, 0, snapPt(p, this.doc.settings.grid));
      this.drag = { kind: 'vertex', start: p, startScreen: this.mouseScreen, moved: v.mid, snapshot, vertex: { id: v.id, idx: v.idx } };
      return;
    }
    const hit = this.hitTest(p);
    const id = hit?.id ?? this.outlineHit(p);
    if (!id) {
      if (!e.shiftKey) this.select([]);
      this.drag = { kind: 'box', start: p, startScreen: this.mouseScreen, moved: false, additive: e.shiftKey };
      return;
    }
    if (e.shiftKey) {
      if (this.selection.has(id)) this.selection.delete(id);
      else this.selection.add(id);
      this.select([...this.selection]);
    } else if (!this.selection.has(id)) this.select([id]);
    if (id.startsWith('__')) return;
    // Start moving the selection
    const orig = new Map<string, Item>();
    for (const it of this.selectedItems()) orig.set(it.id, cloneDoc(it));
    const anchor = anchorOf(hit!);
    // Rubber-band: tracks whose vertices sit on a moving pad/via follow along.
    const attached: { id: string; idx: number; orig: Pt }[] = [];
    const anchors: Pt[] = [];
    for (const it of orig.values()) {
      if (it.type === 'component') anchors.push(...worldPads(it));
      else if (it.type === 'via' || it.type === 'pad') anchors.push(it);
    }
    if (anchors.length)
      for (const t of this.doc.items) {
        if (t.type !== 'track' || this.selection.has(t.id)) continue;
        t.pts.forEach((q, idx) => {
          if (anchors.some((a) => Math.abs(a.x - q.x) < 1e-3 && Math.abs(a.y - q.y) < 1e-3)) attached.push({ id: t.id, idx, orig: { ...q } });
        });
      }
    this.drag = { kind: 'move', start: p, startScreen: this.mouseScreen, moved: false, snapshot: JSON.stringify(this.doc), orig, anchor: { ...anchor }, attached };
  }

  private onMove(e: PointerEvent) {
    this.updateMouse(e);
    const d = this.drag;
    const p = this.mouse;
    if (!d) {
      if (this.tool === 'select') {
        const h = this.hitTest(p);
        const id = h?.id ?? null;
        if (id !== this.hover) this.hover = id;
        const v = this.vertexAt(p);
        this.canvas.style.cursor = this.spaceDown ? 'grab' : v ? 'move' : h ? 'pointer' : 'default';
      }
      this.requestRender();
      return;
    }
    const movedPx = Math.hypot(this.mouseScreen.x - d.startScreen.x, this.mouseScreen.y - d.startScreen.y);
    if (movedPx > 3) d.moved = true;
    switch (d.kind) {
      case 'pan':
        this.view.cx = d.view!.cx - (this.mouseScreen.x - d.startScreen.x) / this.view.scale;
        this.view.cy = d.view!.cy + (this.mouseScreen.y - d.startScreen.y) / this.view.scale;
        this.emit('view');
        break;
      case 'box':
        d.cur = p;
        break;
      case 'measure':
        this.measure = { a: d.start, b: this.snapped };
        break;
      case 'vertex': {
        if (!d.moved) break;
        const pts = this.pointsOf(d.vertex!.id);
        if (!pts) break;
        let np = this.snapped;
        if (this.shiftKey && d.vertex!.idx > 0) np = constrain45(pts[d.vertex!.idx - 1], np);
        pts[d.vertex!.idx] = np;
        this.art = null;
    this.rats = null;
        this.boxCache.clear();
        break;
      }
      case 'move': {
        if (!d.moved) break;
        const g = this.doc.settings.grid;
        const a = d.anchor!;
        const target = { x: snap(a.x + p.x - d.start.x, g), y: snap(a.y + p.y - d.start.y, g) };
        const dx = target.x - a.x;
        const dy = target.y - a.y;
        for (const [id, o] of d.orig!) {
          const idx = this.doc.items.findIndex((i) => i.id === id);
          if (idx < 0) continue;
          const copy = cloneDoc(o);
          translateItem(copy, dx, dy);
          this.doc.items[idx] = copy;
        }
        for (const at of d.attached!) {
          const t = this.getItem(at.id) as Track | undefined;
          if (t) t.pts[at.idx] = { x: round6(at.orig.x + dx), y: round6(at.orig.y + dy) };
        }
        this.art = null;
    this.rats = null;
        this.boxCache.clear();
        this.emit('cursor');
        break;
      }
    }
    this.requestRender();
  }

  private onUp(e: PointerEvent) {
    this.updateMouse(e);
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    switch (d.kind) {
      case 'pan':
        this.canvas.style.cursor = this.tool === 'select' ? 'default' : 'crosshair';
        break;
      case 'box': {
        if (!d.moved || !d.cur) break;
        const x0 = Math.min(d.start.x, d.cur.x);
        const x1 = Math.max(d.start.x, d.cur.x);
        const y0 = Math.min(d.start.y, d.cur.y);
        const y1 = Math.max(d.start.y, d.cur.y);
        // Left-to-right selects fully enclosed items; right-to-left selects anything touched.
        const crossing = d.cur.x < d.start.x;
        const ids = this.doc.items
          .filter((it) => {
            if (!this.itemVisible(it)) return false;
            const b = this.itemBoxCached(it);
            return crossing ? b.x0 <= x1 && b.x1 >= x0 && b.y0 <= y1 && b.y1 >= y0 : b.x0 >= x0 && b.x1 <= x1 && b.y0 >= y0 && b.y1 <= y1;
          })
          .map((i) => i.id);
        this.select(ids, d.additive);
        break;
      }
      case 'measure':
        if (!d.moved) this.measure = null;
        break;
      case 'vertex':
      case 'move':
        if (d.moved) {
          this.undoStack.push(d.snapshot!);
          this.redoStack = [];
          // Remove consecutive duplicate points created by vertex dragging.
          if (d.kind === 'vertex') {
            const pts = this.pointsOf(d.vertex!.id);
            if (pts) for (let i = pts.length - 1; i > 0; i--) if (dist(pts[i], pts[i - 1]) < 1e-6) pts.splice(i, 1);
          }
          this.changed();
        }
        break;
    }
    this.requestRender();
  }

  private itemVisible(it: Item): boolean {
    switch (it.type) {
      case 'track':
      case 'text':
      case 'fill':
        return this.layerVisible(it.layer);
      case 'component':
        return this.layerVisible(it.side) || this.layerVisible(it.side === 'top' ? 'silkTop' : 'silkBottom');
      default:
        return true;
    }
  }

  private onDblClick(e: MouseEvent) {
    if (this.drawing) {
      // the second click of the double-click already added a duplicate point
      const pts = this.drawing;
      if (pts.length > 1 && dist(pts[pts.length - 1], pts[pts.length - 2]) < 1e-6) pts.pop();
      this.finishDrawing();
      return;
    }
    if (this.tool === 'select') {
      const hit = this.hitTest(this.toWorld(e.offsetX, e.offsetY));
      if (hit?.type === 'text') void this.editText(hit);
      if (hit?.type === 'component') this.emit('selection');
    }
  }

  private onRightClick(e: PointerEvent) {
    if (this.drawing) {
      this.finishDrawing();
      return;
    }
    if (this.tool === 'place' && this.placing) {
      this.placing.rot = normAngle(this.placing.rot + 90);
      this.requestRender();
      return;
    }
    const p = this.mouse;
    const hit = this.hitTest(p);
    if (hit && !this.selection.has(hit.id)) this.select([hit.id]);
    const padHit = this.padAt(p);
    const items: { label: string; action?: () => void; disabled?: boolean; sep?: boolean }[] = [];
    if (hit || this.selection.size) {
      items.push({ label: 'Rotate 90°   R', action: () => this.rotateSelection(90) });
      items.push({ label: 'Flip to other side   F', action: () => this.flipSelection() });
      items.push({ label: 'Duplicate   Ctrl+D', action: () => this.duplicate() });
      items.push({ label: 'Delete   Del', action: () => this.deleteSelection() });
      items.push({ label: '', sep: true });
    }
    if (padHit) {
      const pad: PadDef = padHit.comp ? padHit.comp.pads[padHit.index] : padHit.pad!;
      const label = padHit.comp ? `${padHit.comp.ref} pin ${pad.num}` : 'pad';
      items.push({
        label: pad.fill ? `Disconnect ${label} from copper fill` : `Connect ${label} to copper fill`,
        action: () => this.edit(() => {
          const target = padHit.comp ? (this.getItem(padHit.comp.id) as Component).pads[padHit.index] : (this.getItem(padHit.pad!.id) as FreePad);
          target.fill = !target.fill;
        }),
      });
    }
    if (hit?.type === 'via') items.push({ label: hit.fill ? 'Disconnect via from copper fill' : 'Connect via to copper fill', action: () => this.edit(() => ((this.getItem(hit.id) as typeof hit).fill = !hit.fill)) });
    if (hit && hit.type !== 'fill' && hit.type !== 'text') items.push({ label: 'Highlight connected copper', action: () => this.highlightConnected(p) });
    if (hit?.type === 'component') items.push({ label: 'Ungroup into pads & lines', action: () => this.ungroup(hit) });
    const shapeId = hit?.type === 'track' || hit?.type === 'fill' ? hit.id : !hit ? this.outlineHit(p) : null;
    if (shapeId) {
      const pts = this.pointsOf(shapeId)!;
      const tol = 6 / this.view.scale;
      const corner = pts.findIndex((q) => dist(q, p) <= tol);
      const ask = async (only?: number) => {
        const v = await this.ui.prompt(only === undefined ? 'Round all corners — radius (mm)' : 'Round this corner — radius (mm)', '2');
        const r = v === null ? NaN : parseFloat(v);
        if (r > 0) this.roundCorners(shapeId, r, only);
      };
      if (corner >= 0) items.push({ label: 'Round this corner…', action: () => void ask(corner) });
      items.push({ label: 'Round all corners…', action: () => void ask() });
      if (shapeId.startsWith('__cutout:')) items.push({ label: 'Delete cut-out', action: () => {
        this.select([shapeId]);
        this.deleteSelection();
      } });
    }
    if (hit?.type === 'text') items.push({ label: 'Edit text…', action: () => void this.editText(hit) });
    if (!hit) {
      items.push({ label: 'Paste   Ctrl+V', action: () => this.paste(), disabled: !this.clipboard.length });
      items.push({ label: 'Zoom to fit   Home', action: () => this.zoomFit() });
    }
    this.ui.contextMenu(e.clientX, e.clientY, items.filter((i, idx, arr) => !(i.sep && (idx === 0 || idx === arr.length - 1))));
  }

  // ------------------------------------------------------------ actions

  private placeComponent() {
    if (!this.placing) return;
    const c = this.ghostComponent(this.snapped);
    this.edit(() => {
      c.id = newId(this.doc);
      c.ref = nextRef(this.doc, this.placing!.fp.prefix);
      this.doc.items.push(c);
    });
    this.ui.toast(`Placed ${c.ref} — click to place another, Esc to stop`);
  }

  addVia(p: Pt) {
    const s = this.doc.settings;
    this.edit(() => this.doc.items.push({ type: 'via', id: newId(this.doc), x: p.x, y: p.y, d: s.viaDiameter, drill: s.viaDrill }));
  }

  private addPad(p: Pt) {
    const s = this.doc.settings;
    const pad: FreePad = { type: 'pad', id: newId(this.doc), num: '', x: p.x, y: p.y, shape: s.padShape, w: s.padSize, h: s.padSize, drill: s.padDrill };
    if (s.padDrill === 0) pad.side = this.layer === 'bottom' || this.layer === 'silkBottom' ? 'bottom' : 'top';
    this.edit(() => this.doc.items.push(pad));
  }

  private async addText(p: Pt) {
    const txt = await this.ui.prompt('Text', '');
    if (!txt) return;
    const layer: DrawLayer = this.layer;
    this.edit(() => this.doc.items.push({ type: 'text', id: newId(this.doc), x: p.x, y: p.y, text: txt, size: this.doc.settings.textSize, rot: 0, layer }));
  }

  async editText(t: TextItem) {
    const txt = await this.ui.prompt('Edit text', t.text);
    if (txt === null || txt === t.text) return;
    this.edit(() => ((this.getItem(t.id) as TextItem).text = txt));
  }

  private drawClick() {
    const pt = this.drawCursor();
    const { target } = this.snapPoint(this.mouse);
    if (!this.drawing) {
      this.drawing = [pt];
      this.emit('tool');
    } else {
      const last = this.drawing[this.drawing.length - 1];
      if (dist(last, pt) > 1e-6) this.drawing.push(pt);
      // Clicking onto a pad or via finishes the trace.
      if (this.tool === 'trace' && (target === 'pad' || target === 'via') && this.drawing.length > 1 && !this.shiftKey) this.finishDrawing();
      // Clicking the first point closes a polygon.
      else if (this.tool !== 'trace' && this.drawing.length > 2 && dist(pt, this.drawing[0]) < 1e-6) {
        this.drawing.pop();
        this.finishDrawing();
      }
    }
    this.requestRender();
  }

  finishDrawing() {
    const pts = this.drawing;
    this.drawing = null;
    if (!pts) return;
    if (this.tool === 'trace' && pts.length >= 2) {
      const layer = this.layer;
      this.edit(() => this.doc.items.push({ type: 'track', id: newId(this.doc), layer, width: this.drawWidth(), pts }));
    } else if (this.tool === 'fill' && pts.length >= 3) {
      const layer = (isCopper(this.layer) ? this.layer : 'top') as CopperLayer;
      const keepout = this.fillKeepout || undefined;
      this.edit(() => this.doc.items.push({ type: 'fill', id: newId(this.doc), layer, pts, clearance: Math.max(0.3, this.doc.settings.rules.clearance * 1.5), keepout }));
    } else if (this.tool === 'outline' && pts.length >= 3) {
      this.edit(() => (this.doc.board.outline = pts));
      this.setTool('select');
    } else if (this.tool === 'cutout' && pts.length >= 3) {
      this.edit(() => (this.doc.board.cutouts = [...(this.doc.board.cutouts ?? []), pts]));
    }
    this.requestRender();
    this.emit('tool');
  }

  /** Tab while routing: drop a via and continue on the other copper layer. */
  switchLayerWithVia() {
    const layers = copperLayers(this.doc);
    if (!isCopper(this.layer)) return;
    const next = layers[(layers.indexOf(this.layer as CopperLayer) + 1) % layers.length];
    if (this.tool === 'trace' && this.drawing) {
      const pt = this.drawCursor();
      const pts = [...this.drawing];
      if (dist(pts[pts.length - 1], pt) > 1e-6) pts.push(pt);
      const s = this.doc.settings;
      const layer = this.layer;
      this.edit(() => {
        if (pts.length >= 2) this.doc.items.push({ type: 'track', id: newId(this.doc), layer, width: s.traceWidth, pts });
        this.doc.items.push({ type: 'via', id: newId(this.doc), x: pt.x, y: pt.y, d: s.viaDiameter, drill: s.viaDrill });
      });
      this.layer = next;
      this.drawing = [pt];
    } else this.layer = next;
    this.requestRender();
    this.emit('tool');
  }

  undoLastPoint() {
    if (!this.drawing) return false;
    this.drawing.pop();
    if (!this.drawing.length) this.drawing = null;
    this.requestRender();
    return true;
  }

  deleteSelection() {
    const ids = new Set(this.selection);
    ids.delete(OUTLINE);
    const cuts = [...ids].filter((i) => i.startsWith('__cutout:')).map((i) => +i.slice(9));
    if (!ids.size) return;
    this.edit(() => {
      const gone = this.doc.items.filter((i): i is Component => i.type === 'component' && ids.has(i.id));
      this.doc.items = this.doc.items.filter((i) => !ids.has(i.id));
      if (gone.length) this.onComponentsDeleted?.(gone);
      if (cuts.length) this.doc.board.cutouts = (this.doc.board.cutouts ?? []).filter((_, i) => !cuts.includes(i));
    });
    this.select([]);
  }

  /** Round the corners of a trace, fill, outline or cut-out (all corners, or one). */
  roundCorners(id: string, r: number, only?: number) {
    this.edit(() => {
      if (id === OUTLINE) this.doc.board.outline = fillet(this.doc.board.outline, r, true, only);
      else if (id.startsWith('__cutout:')) {
        const i = +id.slice(9);
        const c = this.doc.board.cutouts!;
        c[i] = fillet(c[i], r, true, only);
      } else {
        const it = this.getItem(id);
        if (it?.type === 'track') it.pts = fillet(it.pts, r, false, only);
        if (it?.type === 'fill') it.pts = fillet(it.pts, r, true, only);
      }
    });
  }

  selectAll() {
    this.select(this.doc.items.filter((i) => this.itemVisible(i)).map((i) => i.id));
  }

  private selectionCenter(items: Item[]): Pt {
    if (items.length === 1 && items[0].type !== 'track' && items[0].type !== 'fill') return anchorOf(items[0]);
    const b = emptyBox();
    for (const it of items) {
      const ib = this.itemBoxCached(it);
      boxAdd(boxAdd(b, ib.x0, ib.y0), ib.x1, ib.y1);
    }
    return snapPt({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, this.doc.settings.grid);
  }

  rotateSelection(deg: number) {
    if (this.tool === 'place' && this.placing) {
      this.placing.rot = normAngle(this.placing.rot + deg);
      this.requestRender();
      return;
    }
    const items = this.selectedItems();
    if (!items.length) return;
    const c = this.selectionCenter(items);
    const rot = (p: Pt): Pt => {
      const r = rotatePt({ x: p.x - c.x, y: p.y - c.y }, deg);
      return { x: clean(r.x + c.x), y: clean(r.y + c.y) };
    };
    this.edit(() => {
      for (const o of items) {
        const it = this.getItem(o.id)!;
        if (it.type === 'track' || it.type === 'fill') it.pts = it.pts.map(rot);
        else {
          const np = rot(it);
          it.x = np.x;
          it.y = np.y;
          if (it.type === 'component' || it.type === 'text') it.rot = normAngle(it.rot + deg);
          if (it.type === 'pad') it.rot = normAngle((it.rot ?? 0) + deg);
        }
      }
    });
  }

  flipSelection() {
    if (this.tool === 'place' && this.placing) {
      this.placing.side = this.placing.side === 'top' ? 'bottom' : 'top';
      this.requestRender();
      return;
    }
    const items = this.selectedItems();
    if (!items.length) return;
    const swap: Record<string, DrawLayer> = { top: 'bottom', bottom: 'top', silkTop: 'silkBottom', silkBottom: 'silkTop', in1: 'in2', in2: 'in1' };
    this.edit(() => {
      for (const o of items) {
        const it = this.getItem(o.id)!;
        if (it.type === 'component') {
          it.side = it.side === 'top' ? 'bottom' : 'top';
          it.rot = normAngle(-it.rot);
        } else if (it.type === 'track' || it.type === 'text') it.layer = swap[it.layer];
        else if (it.type === 'fill') it.layer = swap[it.layer] as CopperLayer;
        else if (it.type === 'pad' && it.drill === 0) it.side = it.side === 'bottom' ? 'top' : 'bottom';
      }
    });
  }

  nudge(dx: number, dy: number) {
    const items = this.selectedItems();
    if (!items.length) return;
    this.edit(() => {
      for (const o of items) translateItem(this.getItem(o.id)!, dx, dy);
    });
  }

  copy() {
    this.clipboard = cloneDoc(this.selectedItems());
    this.pasteCount = 0;
    if (this.clipboard.length) this.ui.toast(`Copied ${this.clipboard.length} item(s)`);
  }

  cut() {
    this.copy();
    this.deleteSelection();
  }

  paste(items = this.clipboard) {
    if (!items.length) return;
    this.pasteCount++;
    const g = this.doc.settings.grid || 1;
    const off = Math.max(g * 2, 2.54) * this.pasteCount;
    const ids: string[] = [];
    this.edit(() => {
      for (const src of cloneDoc(items)) {
        src.id = newId(this.doc);
        if (src.type === 'component') {
          src.ref = nextRef(this.doc, src.ref.replace(/\d+$/, '') || 'U');
          delete src.schId; // a copy is not linked to the schematic symbol
          for (const p of src.pads) delete p.net;
        }
        translateItem(src, off, -off);
        this.doc.items.push(src);
        ids.push(src.id);
      }
    });
    this.select(ids);
  }

  duplicate() {
    const items = cloneDoc(this.selectedItems());
    const saved = this.pasteCount;
    this.pasteCount = 0;
    this.paste(items);
    this.pasteCount = saved;
  }

  updateItem<T extends Item>(id: string, fn: (it: T) => void) {
    this.edit(() => {
      const it = this.getItem(id) as T | undefined;
      if (it) fn(it);
    });
  }

  highlightConnected(p: Pt) {
    const { perLayer, uf } = computeConnectivity(this.doc);
    const probe = { kind: 'cap' as const, a: p, b: p, r: this.tol() };
    let root: string | null = null;
    for (const elems of perLayer) {
      for (const e of elems) if (shapeGap(probe, e.shape) <= 0) root = uf.find(e.key);
      if (root) break;
    }
    if (!root) return;
    const set = new Set<string>();
    for (const elems of perLayer) for (const e of elems) if (uf.find(e.key) === root) set.add(e.owner + '|' + primKey(e.prim));
    this.highlight = set;
    this.requestRender();
    this.ui.toast('Connected copper highlighted — press Esc to clear');
  }

  /** Convert a component into free pads and silkscreen lines. */
  ungroup(c: Component) {
    const ids: string[] = [];
    this.edit(() => {
      const silk: DrawLayer = c.side === 'top' ? 'silkTop' : 'silkBottom';
      for (const p of worldPads(c)) {
        const { parent: _p, ownerId: _o, index: _i, ...pad } = p;
        const fp: FreePad = { ...pad, type: 'pad', id: newId(this.doc) };
        if (fp.drill > 0) delete fp.side;
        this.doc.items.push(fp);
        ids.push(fp.id);
      }
      for (const g of c.graphics)
        for (const s of graphicStrokes(g)) {
          const t: Track = { type: 'track', id: newId(this.doc), layer: silk, width: g.w, pts: s.map((q) => compToWorld(c, q)).map((q) => ({ x: round6(q.x), y: round6(q.y) })) };
          this.doc.items.push(t);
          ids.push(t.id);
        }
      this.doc.items = this.doc.items.filter((i) => i.id !== c.id);
    });
    this.select(ids);
  }

  /** Build a footprint from the selected free pads and silkscreen lines. */
  footprintFromSelection(name: string, prefix: string): Footprint | null {
    const items = this.selectedItems();
    const pads = items.filter((i): i is FreePad => i.type === 'pad');
    if (!pads.length) return null;
    const origin = pads.find((p) => p.num === '1') ?? pads[0];
    const o = { x: origin.x, y: origin.y };
    const fpPads: PadDef[] = pads.map((p, i) => {
      const { type: _t, id: _id, ...rest } = p;
      const pd: PadDef = { ...rest, num: p.num || String(i + 1), x: round6(p.x - o.x), y: round6(p.y - o.y) };
      if (pd.drill === 0) pd.side = 'top';
      return pd;
    });
    const graphics = items
      .filter((i): i is Track => i.type === 'track' && (i.layer === 'silkTop' || i.layer === 'silkBottom'))
      .map((t) => ({ t: 'line' as const, w: t.width, pts: t.pts.map((q) => ({ x: round6(q.x - o.x), y: round6(q.y - o.y) })) }));
    const b = emptyBox();
    for (const p of fpPads) padBox(p, b);
    return { name, category: 'My parts', prefix, description: 'Custom part', pads: fpPads, graphics, refPos: { x: round6((b.x0 + b.x1) / 2), y: round6(b.y1 + 1.2) } };
  }

  addGroundPlane(layer: CopperLayer) {
    const pts = this.doc.board.outline.map((p) => ({ ...p }));
    // If the design has a GND net (from the schematic), the plane joins it automatically.
    const hasGnd = this.doc.items.some((i) => i.type === 'component' && i.pads.some((p) => p.net === 'GND'));
    this.edit(() => this.doc.items.push({ type: 'fill', id: newId(this.doc), layer, pts, clearance: Math.max(0.3, this.doc.settings.rules.clearance * 1.5), net: hasGnd ? 'GND' : undefined }));
    if (hasGnd) this.ui.toast('Copper fill added and connected to the GND net');
  }

  setBoardRect(w: number, h: number, radius: number) {
    const rect: Pt[] = [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ];
    const pts = radius > 0 ? fillet(rect, radius, true).map((p) => ({ x: round6(p.x), y: round6(p.y) })) : rect;
    this.edit(() => {
      // Keep whole-board fills matching the outline
      const old = JSON.stringify(this.doc.board.outline);
      for (const it of this.doc.items) if (it.type === 'fill' && JSON.stringify(it.pts) === old) it.pts = pts.map((p) => ({ ...p }));
      this.doc.board.outline = pts;
    });
  }

  selectionBoxOfIds(ids: string[]): BBox {
    const b = emptyBox();
    for (const id of ids) {
      const it = this.getItem(id);
      if (!it) continue;
      const ib = this.itemBoxCached(it);
      boxAdd(boxAdd(b, ib.x0, ib.y0), ib.x1, ib.y1);
    }
    return b;
  }

  rectAround(p: Pt, r: number): Pt[] {
    return rectPoly(p.x, p.y, r, r, 0);
  }
}

function primShape(p: ReturnType<typeof padPrims>[number]) {
  switch (p.t) {
    case 'circle':
      return { kind: 'cap' as const, a: { x: p.x, y: p.y }, b: { x: p.x, y: p.y }, r: p.d / 2 };
    case 'seg':
      return { kind: 'cap' as const, a: p.a, b: p.b, r: p.w / 2 };
    case 'rect':
      return { kind: 'poly' as const, pts: rectPoly(p.x, p.y, p.w, p.h, p.rot) };
    case 'poly':
      return { kind: 'poly' as const, pts: p.pts };
  }
}
