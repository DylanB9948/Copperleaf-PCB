// Part editor: make or edit PCB footprints and schematic symbols.
import { padPrims, padDrill, drillPrim } from '../model/artwork';
import { graphicStrokes } from '../model/doc';
import type { Footprint } from '../model/footprints';
import { boxAdd, boxValid, dist, distPtSeg, emptyBox, snap, type BBox } from '../model/geometry';
import type { Graphic, PadDef, PadShape, Pt } from '../model/types';
import { CanvasPainter } from '../sch/painter';
import { drawSymbol, SCH_COLORS } from '../sch/render';
import { symLocalBox } from '../sch/netlist';
import type { SchSymbol, SymbolDef, SymGraphic, SymPin } from '../sch/types';
import { COLORS, drawPrim } from '../editor/render';
import { h, modal, prompt, toast } from './dialogs';
import { boxSymbol } from '../sch/boxsym';
export { boxSymbol };

type Num = number;

// ---------------------------------------------------------------- shared canvas view

class View {
  cx = 0;
  cy = 0;
  s = 20;
  dpr = 1;
  constructor(public canvas: HTMLCanvasElement) {}
  size() {
    this.dpr = window.devicePixelRatio || 1;
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    this.canvas.width = W * this.dpr;
    this.canvas.height = H * this.dpr;
    return { W, H };
  }
  world(ctx: CanvasRenderingContext2D) {
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    ctx.setTransform(this.s * this.dpr, 0, 0, -this.s * this.dpr, (W / 2 - this.cx * this.s) * this.dpr, (H / 2 + this.cy * this.s) * this.dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }
  toWorld(e: MouseEvent): Pt {
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left - r.width / 2) / this.s + this.cx, y: (r.height / 2 - (e.clientY - r.top)) / this.s + this.cy };
  }
  fit(b: BBox) {
    if (!boxValid(b)) return;
    const W = this.canvas.clientWidth || 600;
    const H = this.canvas.clientHeight || 400;
    this.cx = (b.x0 + b.x1) / 2;
    this.cy = (b.y0 + b.y1) / 2;
    this.s = Math.max(2, Math.min(80, Math.min(W / ((b.x1 - b.x0 + 4) * 1.3), H / ((b.y1 - b.y0 + 4) * 1.3))));
  }
}

function grid(ctx: CanvasRenderingContext2D, v: View, g: number, color: string) {
  const W = v.canvas.clientWidth;
  const H = v.canvas.clientHeight;
  let step = g;
  while (step * v.s < 8) step *= 2;
  const x0 = v.cx - W / 2 / v.s;
  const x1 = v.cx + W / 2 / v.s;
  const y0 = v.cy - H / 2 / v.s;
  const y1 = v.cy + H / 2 / v.s;
  ctx.fillStyle = color;
  const sz = 1.3 / v.s;
  for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) for (let y = Math.floor(y0 / step) * step; y <= y1; y += step) ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1 / v.s;
  ctx.beginPath();
  ctx.moveTo(-1, 0);
  ctx.lineTo(1, 0);
  ctx.moveTo(0, -1);
  ctx.lineTo(0, 1);
  ctx.stroke();
}

function field(label: string, input: HTMLElement, hint?: string) {
  return h('label', { class: 'prop-row', title: hint }, h('span', {}, label), input);
}

function numInput(v: number, on: (n: number) => void, step = 0.01) {
  const i = h('input', { type: 'number', step: String(step), value: String(Math.round(v * 10000) / 10000) });
  i.addEventListener('change', () => {
    const n = parseFloat(i.value);
    if (!isNaN(n)) on(n);
  });
  return i;
}

function textInput(v: string, on: (s: string) => void, list?: string) {
  const i = h('input', { type: 'text', value: v, list });
  i.addEventListener('input', () => on(i.value));
  return i;
}

function selectInput(v: string, opts: [string, string][], on: (s: string) => void) {
  const s = h('select', { onchange: () => on(s.value) }, ...opts.map(([k, l]) => h('option', { value: k, selected: k === v }, l)));
  return s;
}

function nextNum(nums: string[]): string {
  const ints = nums.map((n) => parseInt(n, 10)).filter((n) => !isNaN(n));
  return String(ints.length ? Math.max(...ints) + 1 : 1);
}

// ---------------------------------------------------------------- footprint editor

type FpMode = 'select' | 'tht' | 'smd' | 'line' | 'rect' | 'circle';

export async function editFootprint(initial: Footprint | null, existingNames: string[]): Promise<Footprint | null> {
  const fp: Footprint = initial
    ? JSON.parse(JSON.stringify(initial))
    : { name: 'My part', category: 'My parts', prefix: 'U', description: 'Custom part', pads: [], graphics: [], refPos: { x: 0, y: 2 } };
  if (initial && initial.category !== 'My parts' && initial.category !== 'Imported') {
    fp.name = `${initial.name} (custom)`;
    fp.category = 'My parts';
  }
  const padDef = { shape: 'round' as PadShape, w: 1.8, h: 1.8, drill: 1.0, slot: 0, smdW: 1.5, smdH: 0.6 };
  let mode: FpMode = 'select';
  let g = 0.635;
  let sel: { k: 'pad' | 'g'; i: number }[] = [];
  let drag: { start: Pt; orig: Pt[]; moved: boolean } | null = null;
  let draft: { a: Pt; b: Pt } | null = null;
  let cursor: Pt = { x: 0, y: 0 };

  const canvas = h('canvas', { class: 'pe-canvas', tabindex: '0' });
  const v = new View(canvas);
  const side = h('div', { class: 'pe-side' });
  const modes = h('div', { class: 'seg pe-modes' });

  const bbox = () => {
    const b = emptyBox();
    for (const p of fp.pads) boxAdd(b, p.x, p.y, Math.max(p.w, p.h) / 2);
    for (const gr of fp.graphics) for (const s of graphicStrokes(gr)) for (const q of s) boxAdd(b, q.x, q.y);
    if (!boxValid(b)) boxAdd(b, 0, 0, 6);
    return b;
  };

  const render = () => {
    v.size();
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.board;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    v.world(ctx);
    grid(ctx, v, g, 'rgba(255,255,255,0.15)');
    ctx.strokeStyle = COLORS.silkTop;
    fp.graphics.forEach((gr, i) => {
      ctx.strokeStyle = sel.some((s) => s.k === 'g' && s.i === i) ? COLORS.select : COLORS.silkTop;
      for (const st of graphicStrokes(gr)) {
        ctx.lineWidth = gr.w;
        ctx.beginPath();
        st.forEach((q, j) => (j ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.stroke();
      }
    });
    fp.pads.forEach((p, i) => {
      const on = sel.some((s) => s.k === 'pad' && s.i === i);
      ctx.fillStyle = ctx.strokeStyle = on ? COLORS.select : p.drill > 0 ? '#c9c9c9' : COLORS.top;
      for (const pr of padPrims(p)) drawPrim(ctx, pr);
      if (p.drill > 0) {
        ctx.fillStyle = ctx.strokeStyle = COLORS.board;
        drawPrim(ctx, drillPrim(padDrill(p)));
      }
    });
    // pad numbers
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    for (const p of fp.pads) {
      const sz = Math.min(p.w, p.h) * v.s * 0.55;
      if (sz < 6) continue;
      ctx.font = `${Math.min(16, sz) * v.dpr}px system-ui, sans-serif`;
      ctx.fillText(p.num, (W / 2 + (p.x - v.cx) * v.s) * v.dpr, (H / 2 - (p.y - v.cy) * v.s) * v.dpr);
    }
    v.world(ctx);
    if (draft) {
      ctx.strokeStyle = COLORS.silkTop;
      ctx.lineWidth = 0.15;
      const { a, b } = draft;
      ctx.beginPath();
      if (mode === 'line') {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      } else if (mode === 'rect') ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
      else ctx.arc(a.x, a.y, dist(a, b), 0, Math.PI * 2);
      ctx.stroke();
    }
    if (mode === 'tht' || mode === 'smd') {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = ctx.strokeStyle = mode === 'tht' ? '#c9c9c9' : COLORS.top;
      for (const pr of padPrims(newPad(cursor))) drawPrim(ctx, pr);
      ctx.globalAlpha = 1;
    }
  };

  const newPad = (at: Pt): PadDef => {
    const num = nextNum(fp.pads.map((p) => p.num));
    if (mode === 'smd') return { num, x: at.x, y: at.y, shape: 'roundrect', w: padDef.smdW, h: padDef.smdH, drill: 0, side: 'top' };
    const p: PadDef = { num, x: at.x, y: at.y, shape: fp.pads.length ? padDef.shape : 'rect', w: padDef.w, h: padDef.h, drill: padDef.drill };
    if (padDef.slot > padDef.drill) p.slot = padDef.slot;
    return p;
  };

  const snapPt = (p: Pt) => ({ x: snap(p.x, g), y: snap(p.y, g) });

  const hit = (p: Pt): { k: 'pad' | 'g'; i: number } | null => {
    for (let i = fp.pads.length - 1; i >= 0; i--) {
      const q = fp.pads[i];
      if (Math.abs(p.x - q.x) <= Math.max(q.w, q.h) / 2 && Math.abs(p.y - q.y) <= Math.max(q.w, q.h) / 2) return { k: 'pad', i };
    }
    const tol = 5 / v.s;
    for (let i = fp.graphics.length - 1; i >= 0; i--) for (const st of graphicStrokes(fp.graphics[i])) for (let j = 1; j < st.length; j++) if (distPtSeg(p, st[j - 1], st[j]) <= tol) return { k: 'g', i };
    return null;
  };

  const anchorOf = (s: { k: 'pad' | 'g'; i: number }): Pt[] => (s.k === 'pad' ? [{ x: fp.pads[s.i].x, y: fp.pads[s.i].y }] : graphicAnchors(fp.graphics[s.i]));

  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    const p = v.toWorld(e);
    const sp = snapPt(p);
    if (e.button === 1 || e.button === 2) {
      const st = { x: e.clientX, y: e.clientY, cx: v.cx, cy: v.cy };
      const move = (ev: PointerEvent) => {
        v.cx = st.cx - (ev.clientX - st.x) / v.s;
        v.cy = st.cy + (ev.clientY - st.y) / v.s;
        render();
      };
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', () => canvas.removeEventListener('pointermove', move), { once: true });
      return;
    }
    if (mode === 'tht' || mode === 'smd') {
      fp.pads.push(newPad(sp));
      sel = [{ k: 'pad', i: fp.pads.length - 1 }];
      refreshSide();
      render();
      return;
    }
    if (mode === 'line' || mode === 'rect' || mode === 'circle') {
      draft = { a: sp, b: sp };
      render();
      return;
    }
    const s = hit(p);
    if (!s) sel = [];
    else if (e.shiftKey) sel = sel.some((x) => x.k === s.k && x.i === s.i) ? sel.filter((x) => !(x.k === s.k && x.i === s.i)) : [...sel, s];
    else if (!sel.some((x) => x.k === s.k && x.i === s.i)) sel = [s];
    drag = sel.length ? { start: sp, orig: sel.flatMap(anchorOf), moved: false } : null;
    refreshSide();
    render();
  });
  canvas.addEventListener('pointermove', (e) => {
    cursor = snapPt(v.toWorld(e));
    if (draft) draft.b = cursor;
    else if (drag) {
      const dx = cursor.x - drag.start.x;
      const dy = cursor.y - drag.start.y;
      if (dx || dy) drag.moved = true;
      let k = 0;
      for (const s of sel) {
        if (s.k === 'pad') {
          const o = drag.orig[k++];
          fp.pads[s.i].x = round(o.x + dx);
          fp.pads[s.i].y = round(o.y + dy);
        } else {
          const n = graphicAnchors(fp.graphics[s.i]).length;
          setGraphicAnchors(fp.graphics[s.i], drag.orig.slice(k, k + n).map((o) => ({ x: round(o.x + dx), y: round(o.y + dy) })));
          k += n;
        }
      }
    }
    render();
  });
  canvas.addEventListener('pointerup', () => {
    if (draft) {
      const { a, b } = draft;
      if (dist(a, b) > 1e-6) {
        if (mode === 'line') fp.graphics.push({ t: 'line', w: 0.15, pts: [a, b] });
        else if (mode === 'rect') fp.graphics.push({ t: 'line', w: 0.15, pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a] });
        else fp.graphics.push({ t: 'circle', x: a.x, y: a.y, r: round(dist(a, b)), w: 0.15 });
      }
      draft = null;
    }
    if (drag?.moved) refreshSide();
    drag = null;
    render();
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    v.s = Math.max(2, Math.min(200, v.s * Math.exp(-Math.max(-200, Math.min(200, e.deltaY)) * 0.002)));
    render();
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
      const pads = new Set(sel.filter((s) => s.k === 'pad').map((s) => s.i));
      const gs = new Set(sel.filter((s) => s.k === 'g').map((s) => s.i));
      fp.pads = fp.pads.filter((_, i) => !pads.has(i));
      fp.graphics = fp.graphics.filter((_, i) => !gs.has(i));
      sel = [];
      refreshSide();
      render();
      e.preventDefault();
    }
  });

  const setMode = (m: FpMode) => {
    mode = m;
    modes.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.m === m));
    canvas.style.cursor = m === 'select' ? 'default' : 'crosshair';
    refreshSide();
    render();
  };
  for (const [m, l] of [
    ['select', 'Select / move'],
    ['tht', '+ Through-hole pad'],
    ['smd', '+ SMD pad'],
    ['line', 'Silk line'],
    ['rect', 'Silk box'],
    ['circle', 'Silk circle'],
  ] as [FpMode, string][])
    modes.append(h('button', { 'data-m': m, onclick: () => setMode(m) }, l));

  const generator = async () => {
    const f = { rows: '1', count: '8', pitch: '2.54', spacing: '7.62', start: nextNum(fp.pads.map((p) => p.num)), smd: 'no' };
    const inputs: Record<string, HTMLInputElement | HTMLSelectElement> = {
      rows: selectInput('1', [['1', '1 row'], ['2', '2 rows (DIP/SOIC numbering, counter-clockwise)'], ['2z', '2 rows (header numbering, zig-zag)']], () => {}),
      count: h('input', { type: 'number', value: f.count, min: '1' }),
      pitch: h('input', { type: 'number', value: f.pitch, step: '0.01' }),
      spacing: h('input', { type: 'number', value: f.spacing, step: '0.01' }),
      start: h('input', { type: 'text', value: f.start }),
      smd: selectInput('no', [['no', 'Through-hole (uses pad settings)'], ['yes', 'SMD (uses SMD size)']], () => {}),
    };
    const body = h('div', { class: 'form' }, field('Layout', inputs.rows), field('Pads per row', inputs.count), field('Pitch (mm)', inputs.pitch), field('Row spacing (mm)', inputs.spacing), field('First number', inputs.start), field('Pad type', inputs.smd));
    if ((await modal('Add a row of pads', body, [{ label: 'Cancel', value: 'c' }, { label: 'Add pads', value: 'ok', primary: true }])) !== 'ok') return;
    const rows = inputs.rows.value;
    const n = Math.max(1, parseInt(inputs.count.value, 10) || 1);
    const pitch = parseFloat(inputs.pitch.value) || 2.54;
    const sp = parseFloat(inputs.spacing.value) || 7.62;
    let num = parseInt(inputs.start.value, 10) || 1;
    const smd = inputs.smd.value === 'yes';
    const prevMode = mode;
    mode = smd ? 'smd' : 'tht';
    const add = (x: number, y: number) => {
      const p = newPad({ x: round(x), y: round(y) });
      p.num = String(num++);
      if (!smd) p.shape = fp.pads.length === 0 ? 'rect' : padDef.shape;
      fp.pads.push(p);
    };
    if (rows === '1') for (let i = 0; i < n; i++) add(i * pitch, 0);
    else if (rows === '2') {
      for (let i = 0; i < n; i++) add(0, -i * pitch);
      for (let i = n - 1; i >= 0; i--) add(sp, -i * pitch);
    } else for (let i = 0; i < n; i++) {
      add(0, -i * pitch);
      add(sp, -i * pitch);
    }
    mode = prevMode;
    v.fit(bbox());
    refreshSide();
    render();
  };

  const outlineBox = () => {
    const b = emptyBox();
    for (const p of fp.pads) boxAdd(b, p.x, p.y, Math.max(p.w, p.h) / 2 + 0.3);
    if (!boxValid(b)) return;
    fp.graphics.push({ t: 'line', w: 0.15, pts: [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }, { x: b.x0, y: b.y0 }].map((q) => ({ x: round(q.x), y: round(q.y) })) });
    render();
  };

  const refreshSide = () => {
    const meta = h(
      'div',
      { class: 'prop-section' },
      h('h3', {}, 'Footprint'),
      field('Name', textInput(fp.name, (s) => (fp.name = s))),
      field('Prefix', textInput(fp.prefix, (s) => (fp.prefix = s.toUpperCase())), 'Reference prefix, e.g. R, C, U, J'),
      field('Description', textInput(fp.description, (s) => (fp.description = s))),
      field('Grid', selectInput(String(g), [['0.05', '0.05 mm'], ['0.1', '0.1 mm'], ['0.127', '5 mil'], ['0.25', '0.25 mm'], ['0.5', '0.5 mm'], ['0.635', '25 mil'], ['1.27', '50 mil'], ['2.54', '100 mil']], (s) => ((g = +s), render()))),
    );
    const defaults = h(
      'div',
      { class: 'prop-section' },
      h('h3', {}, 'New pad settings'),
      field('TH shape', selectInput(padDef.shape, [['round', 'Round'], ['rect', 'Square'], ['oval', 'Oval'], ['octagon', 'Octagon'], ['roundrect', 'Rounded']], (s) => (padDef.shape = s as PadShape))),
      field('TH size W×H', h('div', { class: 'pair' }, numInput(padDef.w, (n) => (padDef.w = n)), numInput(padDef.h, (n) => (padDef.h = n)))),
      field('Drill', numInput(padDef.drill, (n) => (padDef.drill = n))),
      field('Slot length', numInput(padDef.slot, (n) => (padDef.slot = n)), '0 = round hole'),
      field('SMD size W×H', h('div', { class: 'pair' }, numInput(padDef.smdW, (n) => (padDef.smdW = n)), numInput(padDef.smdH, (n) => (padDef.smdH = n)))),
    );
    let selPanel: Node = h('p', { class: 'muted' }, 'Click a pad to edit it. Shift-click to select several. Drag to move. Del deletes. Right-drag pans.');
    if (sel.length === 1 && sel[0].k === 'pad') {
      const p = fp.pads[sel[0].i];
      const re = () => render();
      selPanel = h(
        'div',
        { class: 'prop-section' },
        h('h3', {}, `Pad ${p.num}`),
        field('Number', textInput(p.num, (s) => ((p.num = s), re()))),
        field('X / Y', h('div', { class: 'pair' }, numInput(p.x, (n) => ((p.x = n), re())), numInput(p.y, (n) => ((p.y = n), re())))),
        field('Shape', selectInput(p.shape, [['round', 'Round'], ['rect', 'Rectangle'], ['oval', 'Oval'], ['octagon', 'Octagon'], ['roundrect', 'Rounded']], (s) => ((p.shape = s as PadShape), re()))),
        field('W / H', h('div', { class: 'pair' }, numInput(p.w, (n) => ((p.w = n), re())), numInput(p.h, (n) => ((p.h = n), re())))),
        field('Rotation °', numInput(p.rot ?? 0, (n) => ((p.rot = n), re()), 1)),
        field('Drill (0=SMD)', numInput(p.drill, (n) => {
          p.drill = n;
          if (n === 0) p.side = 'top';
          else delete p.side;
          re();
        })),
        p.drill > 0 ? field('Slot length', numInput(p.slot ?? 0, (n) => ((n > p.drill ? (p.slot = n) : delete p.slot), re()))) : null,
        p.drill > 0 ? h('label', { class: 'prop-check' }, h('input', { type: 'checkbox', checked: p.plated !== false, onchange: (e: Event) => ((p.plated = (e.target as HTMLInputElement).checked ? undefined : false), re()) }), h('span', {}, 'Plated')) : null,
      );
    } else if (sel.length) selPanel = h('p', { class: 'muted' }, `${sel.length} items selected — drag to move, Del to delete.`);
    side.replaceChildren(
      meta,
      h('div', { class: 'prop-section' }, h('h3', {}, 'Quick build'), h('div', { class: 'prop-buttons' }, h('button', { class: 'btn small', onclick: () => void generator() }, 'Add row of pads…'), h('button', { class: 'btn small', onclick: outlineBox }, 'Silk box around pads'))),
      defaults,
      selPanel,
    );
  };

  refreshSide();
  setMode('select');
  const body = h('div', { class: 'part-editor' }, h('div', { class: 'pe-main' }, modes, canvas), side);
  while (true) {
    const r = await modal(initial ? `Edit footprint — ${initial.name}` : 'New footprint', body, [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Save to My parts', value: 'save', primary: true },
    ], {
      wide: true,
      onOpen: () => {
        v.fit(bbox());
        render();
      },
    });
    if (r !== 'save') return null;
    const err = !fp.name.trim() ? 'Give the footprint a name.' : !fp.pads.length ? 'Add at least one pad.' : null;
    if (err) {
      toast(err);
      continue;
    }
    if (existingNames.includes(fp.name) && fp.name !== initial?.name) {
      const n = await prompt('Name already used', fp.name + ' 2', 'A part with this name exists. Choose another name:');
      if (!n) continue;
      fp.name = n;
    }
    const b = bbox();
    if (!initial) fp.refPos = { x: round((b.x0 + b.x1) / 2), y: round(b.y1 + 1.2) };
    fp.category = fp.category === 'Imported' ? 'Imported' : 'My parts';
    return fp;
  }
}

function graphicAnchors(g: Graphic): Pt[] {
  if (g.t === 'line') return g.pts.map((p) => ({ ...p }));
  return [{ x: g.x, y: g.y }];
}

function setGraphicAnchors(g: Graphic, pts: Pt[]) {
  if (g.t === 'line') g.pts = pts;
  else {
    g.x = pts[0].x;
    g.y = pts[0].y;
  }
}

function round(v: Num) {
  return Math.round(v * 10000) / 10000;
}

// ---------------------------------------------------------------- symbol editor

type SymMode = 'select' | 'pin' | 'line' | 'rect' | 'circle';
const DIRS: [string, string][] = [
  ['0', 'Pin on the left (points right)'],
  ['180', 'Pin on the right (points left)'],
  ['270', 'Pin on top (points down)'],
  ['90', 'Pin on bottom (points up)'],
];

export async function editSymbol(initial: SymbolDef | null, footprintNames: string[], padsOf: (fp: string) => string[], existingNames: string[]): Promise<SymbolDef | null> {
  const def: SymbolDef = initial
    ? JSON.parse(JSON.stringify(initial))
    : { name: 'My symbol', category: 'My symbols', prefix: 'U', value: '', footprint: '', description: 'Custom symbol', graphics: [], pins: [], showPinNames: true, showPinNumbers: true, refPos: { x: 0, y: 4 }, valuePos: { x: 0, y: -4 } };
  if (initial && initial.category !== 'My symbols' && !initial.category.startsWith('Imported')) {
    def.name = `${initial.name} (custom)`;
    def.category = 'My symbols';
  }
  let mode: SymMode = 'select';
  let sel: { k: 'pin' | 'g'; i: number } | null = null;
  let drag: { start: Pt; orig: Pt[] } | null = null;
  let draft: { a: Pt; b: Pt } | null = null;
  let cursor: Pt = { x: 0, y: 0 };
  let newDir = 0;
  const G = 1.27;
  const canvas = h('canvas', { class: 'pe-canvas', tabindex: '0' });
  const v = new View(canvas);
  const side = h('div', { class: 'pe-side' });
  const modes = h('div', { class: 'seg pe-modes' });
  const inst = () => ({ def, x: 0, y: 0, rot: 0, mirror: false, ref: def.prefix + '?', value: def.value || def.name, type: 'symbol' as const, id: '', footprint: def.footprint });
  const bbox = () => {
    const b = symLocalBox(inst() as SchSymbol);
    boxAdd(b, def.refPos.x, def.refPos.y, 1);
    return b;
  };
  const render = () => {
    v.size();
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = SCH_COLORS.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    v.world(ctx);
    grid(ctx, v, 2.54, SCH_COLORS.grid);
    const p = new CanvasPainter(ctx);
    drawSymbol(p, inst(), {});
    if (sel?.k === 'pin') {
      const pin = def.pins[sel.i];
      p.circle(pin.x, pin.y, 0.6, 0.25, SCH_COLORS.select);
    } else if (sel?.k === 'g') {
      const b = emptyBox();
      for (const q of symGraphicAnchors(def.graphics[sel.i])) boxAdd(b, q.x, q.y, 0.5);
      p.line([{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }], 0.15, SCH_COLORS.select, true);
    }
    if (draft) {
      const { a, b } = draft;
      if (mode === 'line') p.line([a, b], 0.2, SCH_COLORS.select);
      else if (mode === 'rect') p.line([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], 0.2, SCH_COLORS.select, true);
      else p.circle(a.x, a.y, dist(a, b), 0.2, SCH_COLORS.select);
    }
    if (mode === 'pin') {
      const a = (newDir * Math.PI) / 180;
      ctx.globalAlpha = 0.5;
      p.line([cursor, { x: cursor.x + Math.cos(a) * 2.54, y: cursor.y + Math.sin(a) * 2.54 }], 0.2, SCH_COLORS.pin);
      p.circle(cursor.x, cursor.y, 0.4, 0.2, SCH_COLORS.pin);
      ctx.globalAlpha = 1;
    }
  };
  const sp = (q: Pt) => ({ x: snap(q.x, G), y: snap(q.y, G) });
  const hit = (q: Pt): { k: 'pin' | 'g'; i: number } | null => {
    const tol = 6 / v.s;
    for (let i = def.pins.length - 1; i >= 0; i--) {
      const pin = def.pins[i];
      const a = (pin.dir * Math.PI) / 180;
      if (distPtSeg(q, pin, { x: pin.x + Math.cos(a) * pin.len, y: pin.y + Math.sin(a) * pin.len }) <= tol) return { k: 'pin', i };
    }
    for (let i = def.graphics.length - 1; i >= 0; i--) {
      const g = def.graphics[i];
      const pts = g.t === 'rect' ? [{ x: g.x0, y: g.y0 }, { x: g.x1, y: g.y0 }, { x: g.x1, y: g.y1 }, { x: g.x0, y: g.y1 }, { x: g.x0, y: g.y0 }] : g.t === 'line' ? g.pts : [];
      for (let j = 1; j < pts.length; j++) if (distPtSeg(q, pts[j - 1], pts[j]) <= tol) return { k: 'g', i };
      if ((g.t === 'circle' || g.t === 'arc') && Math.abs(dist(q, g) - g.r) <= tol) return { k: 'g', i };
      if (g.t === 'text' && dist(q, g) <= g.size) return { k: 'g', i };
    }
    return null;
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    const q = v.toWorld(e);
    const s = sp(q);
    if (e.button === 1 || e.button === 2) {
      const st = { x: e.clientX, y: e.clientY, cx: v.cx, cy: v.cy };
      const move = (ev: PointerEvent) => {
        v.cx = st.cx - (ev.clientX - st.x) / v.s;
        v.cy = st.cy + (ev.clientY - st.y) / v.s;
        render();
      };
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', () => canvas.removeEventListener('pointermove', move), { once: true });
      return;
    }
    if (mode === 'pin') {
      const num = nextNum(def.pins.map((p) => p.num));
      def.pins.push({ num, name: num, x: s.x, y: s.y, dir: newDir, len: 2.54 });
      sel = { k: 'pin', i: def.pins.length - 1 };
      refreshSide();
      render();
      return;
    }
    if (mode !== 'select') {
      draft = { a: s, b: s };
      return;
    }
    sel = hit(q);
    drag = sel ? { start: s, orig: sel.k === 'pin' ? [{ x: def.pins[sel.i].x, y: def.pins[sel.i].y }] : symGraphicAnchors(def.graphics[sel.i]) } : null;
    refreshSide();
    render();
  });
  canvas.addEventListener('pointermove', (e) => {
    cursor = sp(v.toWorld(e));
    if (draft) draft.b = cursor;
    else if (drag && sel) {
      const dx = cursor.x - drag.start.x;
      const dy = cursor.y - drag.start.y;
      if (sel.k === 'pin') {
        def.pins[sel.i].x = round(drag.orig[0].x + dx);
        def.pins[sel.i].y = round(drag.orig[0].y + dy);
      } else setSymGraphicAnchors(def.graphics[sel.i], drag.orig.map((o) => ({ x: round(o.x + dx), y: round(o.y + dy) })));
    }
    render();
  });
  canvas.addEventListener('pointerup', () => {
    if (draft && dist(draft.a, draft.b) > 1e-6) {
      const { a, b } = draft;
      if (mode === 'line') def.graphics.push({ t: 'line', pts: [a, b] });
      else if (mode === 'rect') def.graphics.push({ t: 'rect', x0: a.x, y0: a.y, x1: b.x, y1: b.y });
      else def.graphics.push({ t: 'circle', x: a.x, y: a.y, r: round(dist(a, b)) });
    }
    draft = null;
    if (drag) refreshSide();
    drag = null;
    render();
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    v.s = Math.max(2, Math.min(200, v.s * Math.exp(-Math.max(-200, Math.min(200, e.deltaY)) * 0.002)));
    render();
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
      if (sel.k === 'pin') def.pins.splice(sel.i, 1);
      else def.graphics.splice(sel.i, 1);
      sel = null;
      refreshSide();
      render();
      e.preventDefault();
    }
  });
  const setMode = (m: SymMode) => {
    mode = m;
    modes.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.m === m));
    canvas.style.cursor = m === 'select' ? 'default' : 'crosshair';
    refreshSide();
    render();
  };
  for (const [m, l] of [
    ['select', 'Select / move'],
    ['pin', '+ Pin'],
    ['line', 'Line'],
    ['rect', 'Box'],
    ['circle', 'Circle'],
  ] as [SymMode, string][])
    modes.append(h('button', { 'data-m': m, onclick: () => setMode(m) }, l));

  const parsePins = (s: string, start: number): SymPin[] =>
    s
      .split(/[,\n]/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t, i) => {
        const m = /^([^:=]+)[:=](.+)$/.exec(t);
        const num = m ? m[1].trim() : String(start + i);
        const name = m ? m[2].trim() : t;
        return { num, name, x: 0, y: 0, dir: 0, len: 2.54 };
      });

  const boxWizard = async () => {
    const pads = def.footprint ? padsOf(def.footprint) : [];
    const half = Math.ceil(pads.length / 2);
    const left = h('textarea', { rows: '4', placeholder: '1:VCC, 2:GND, 3:SDA … or just names' }, pads.slice(0, half).join(', '));
    const right = h('textarea', { rows: '4', placeholder: 'pins on the right side' }, pads.slice(half).reverse().join(', '));
    const top = h('textarea', { rows: '2' });
    const bottom = h('textarea', { rows: '2' });
    const body = h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted' }, 'List the pins for each side as "number:name", separated by commas. Pin numbers must match the footprint pad numbers.' + (pads.length ? ` Pre-filled from ${def.footprint}.` : '')),
      field('Left side', left),
      field('Right side', right),
      field('Top', top),
      field('Bottom', bottom),
    );
    if ((await modal('Build a box symbol', body, [{ label: 'Cancel', value: 'c' }, { label: 'Build', value: 'ok', primary: true }], { wide: true })) !== 'ok') return;
    const L = parsePins(left.value, 1);
    const R = parsePins(right.value, L.length + 1);
    const T = parsePins(top.value, L.length + R.length + 1);
    const B = parsePins(bottom.value, L.length + R.length + T.length + 1);
    Object.assign(def, boxSymbol(L, R, T, B));
    def.showPinNames = true;
    def.showPinNumbers = true;
    sel = null;
    v.fit(bbox());
    refreshSide();
    render();
  };

  const fpList = h('datalist', { id: 'pe-fp-names' }, ...footprintNames.map((n) => h('option', { value: n })));
  const refreshSide = () => {
    let selPanel: Node = h('p', { class: 'muted' }, 'Click a pin or line to edit it, drag to move, Del deletes. Right-drag pans. Pins snap to a 1.27 mm grid; the round end is where wires connect.');
    if (sel?.k === 'pin') {
      const p = def.pins[sel.i];
      selPanel = h(
        'div',
        { class: 'prop-section' },
        h('h3', {}, `Pin ${p.num}`),
        field('Number', textInput(p.num, (s) => ((p.num = s), render())), 'Must match the footprint pad number'),
        field('Name', textInput(p.name, (s) => ((p.name = s), render()))),
        field('Direction', selectInput(String(p.dir), DIRS, (s) => ((p.dir = +s), render()))),
        field('Length', numInput(p.len, (n) => ((p.len = n), render()), 1.27)),
        h('label', { class: 'prop-check' }, h('input', { type: 'checkbox', checked: !!p.hidden, onchange: (e: Event) => ((p.hidden = (e.target as HTMLInputElement).checked || undefined), render()) }), h('span', {}, 'Hidden power pin (joins the net with its name)')),
      );
    } else if (sel?.k === 'g' && def.graphics[sel.i].t === 'text') {
      const g = def.graphics[sel.i] as Extract<SymGraphic, { t: 'text' }>;
      selPanel = h('div', { class: 'prop-section' }, h('h3', {}, 'Text'), field('Text', textInput(g.text, (s) => ((g.text = s), render()))));
    }
    side.replaceChildren(
      h(
        'div',
        { class: 'prop-section' },
        h('h3', {}, 'Symbol'),
        field('Name', textInput(def.name, (s) => (def.name = s))),
        field('Prefix', textInput(def.prefix, (s) => ((def.prefix = s.toUpperCase()), render())), 'Reference prefix, e.g. R, C, U'),
        field('Default value', textInput(def.value, (s) => ((def.value = s), render()))),
        field('PCB footprint', textInput(def.footprint, (s) => ((def.footprint = s), refreshWarn()), 'pe-fp-names')),
        h('div', { class: 'pe-warn' }),
        field('Description', textInput(def.description, (s) => (def.description = s))),
        h('label', { class: 'prop-check' }, h('input', { type: 'checkbox', checked: !!def.showPinNames, onchange: (e: Event) => ((def.showPinNames = (e.target as HTMLInputElement).checked), render()) }), h('span', {}, 'Show pin names')),
        h('label', { class: 'prop-check' }, h('input', { type: 'checkbox', checked: def.showPinNumbers !== false, onchange: (e: Event) => ((def.showPinNumbers = (e.target as HTMLInputElement).checked), render()) }), h('span', {}, 'Show pin numbers')),
      ),
      h('div', { class: 'prop-section' }, h('h3', {}, 'Quick build'), h('div', { class: 'prop-buttons' }, h('button', { class: 'btn small', onclick: () => void boxWizard() }, 'Box symbol from pin list…'))),
      mode === 'pin' ? h('div', { class: 'prop-section' }, h('h3', {}, 'New pins'), field('Direction', selectInput(String(newDir), DIRS, (s) => ((newDir = +s), render())))) : h('span'),
      selPanel,
      fpList,
    );
    const refreshWarn = () => {
      const w = side.querySelector('.pe-warn')!;
      const ok = !def.footprint || footprintNames.includes(def.footprint);
      const miss = ok && def.footprint ? def.pins.filter((p) => !padsOf(def.footprint).includes(p.num)).map((p) => p.num) : [];
      w.textContent = !ok ? 'Not in the parts library.' : miss.length ? `Footprint has no pad for pin(s): ${miss.join(', ')}` : '';
      w.className = 'pe-warn warn';
    };
    refreshWarn();
  };
  refreshSide();
  setMode('select');
  const body = h('div', { class: 'part-editor' }, h('div', { class: 'pe-main' }, modes, canvas), side);
  while (true) {
    const r = await modal(initial ? `Edit symbol — ${initial.name}` : 'New symbol', body, [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Save to My symbols', value: 'save', primary: true },
    ], {
      wide: true,
      onOpen: () => {
        v.fit(bbox());
        render();
      },
    });
    if (r !== 'save') return null;
    const err = !def.name.trim() ? 'Give the symbol a name.' : !def.pins.length ? 'Add at least one pin.' : null;
    if (err) {
      toast(err);
      continue;
    }
    if (existingNames.includes(def.name) && def.name !== initial?.name) {
      const n = await prompt('Name already used', def.name + ' 2', 'A symbol with this name exists. Choose another name:');
      if (!n) continue;
      def.name = n;
    }
    if (def.category !== 'My symbols' && !def.category.startsWith('Imported')) def.category = 'My symbols';
    return def;
  }
}

function symGraphicAnchors(g: SymGraphic): Pt[] {
  switch (g.t) {
    case 'line':
      return g.pts.map((p) => ({ ...p }));
    case 'rect':
      return [
        { x: g.x0, y: g.y0 },
        { x: g.x1, y: g.y1 },
      ];
    default:
      return [{ x: g.x, y: g.y }];
  }
}

function setSymGraphicAnchors(g: SymGraphic, pts: Pt[]) {
  switch (g.t) {
    case 'line':
      g.pts = pts;
      break;
    case 'rect':
      g.x0 = pts[0].x;
      g.y0 = pts[0].y;
      g.x1 = pts[1].x;
      g.y1 = pts[1].y;
      break;
    default:
      g.x = pts[0].x;
      g.y = pts[0].y;
  }
}
