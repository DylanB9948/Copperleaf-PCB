// Realistic preview of manufacturing files (Gerber + Excellon), read back from
// the exported files themselves.
import { unzipSync, strFromU8 } from 'fflate';
import { drawGerber, identifyLayer, outlinePolygons, parseExcellon, parseGerber, type ExHole, type GerberLayer, type LayerRole } from '../io/gerber_read';
import { boxAdd, emptyBox, boxValid } from '../model/geometry';
import type { Pt } from '../model/types';
import { h, modal, toast } from './dialogs';

interface Loaded {
  layers: Partial<Record<LayerRole, GerberLayer[]>>;
  holes: ExHole[];
  outline: Pt[][];
  names: string[];
}

function load(files: { name: string; content: string }[]): Loaded {
  const out: Loaded = { layers: {}, holes: [], outline: [], names: [] };
  for (const f of files) {
    const role = identifyLayer(f.name, f.content);
    if (role === 'unknown') continue;
    out.names.push(`${f.name} → ${role}`);
    if (role === 'drill') out.holes.push(...parseExcellon(f.content));
    else (out.layers[role] ??= []).push(parseGerber(f.content));
  }
  for (const o of out.layers.outline ?? []) out.outline.push(...outlinePolygons(o));
  return out;
}

const MASKS: Record<string, string> = { Green: '#1d6b3c', Black: '#151515', Blue: '#1b3f8f', Red: '#9c1f1f', White: '#e9e9e4', Purple: '#4f2a7a' };
const FINISH: Record<string, string> = { 'Gold (ENIG)': '#d8b04a', 'Silver (HASL)': '#c9ccd1' };

export async function showPreview(files: { name: string; content: string }[], onExport?: () => void) {
  let data = load(files);
  let side: 'top' | 'bottom' = 'top';
  let mask = 'Green';
  let finish = 'Gold (ENIG)';
  const canvas = h('canvas', { class: 'preview-canvas' });
  const info = h('div', { class: 'muted preview-info' });
  const view = { cx: 0, cy: 0, s: 5 };

  const bounds = () => {
    const b = emptyBox();
    for (const poly of data.outline) for (const p of poly) boxAdd(b, p.x, p.y);
    if (!boxValid(b)) for (const l of Object.values(data.layers)) for (const g of l!) for (const op of g.ops) if (op.k === 'flash') boxAdd(b, op.x, op.y, 2);
    return b;
  };
  const fit = () => {
    const b = bounds();
    if (!boxValid(b)) return;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    view.cx = (b.x0 + b.x1) / 2;
    view.cy = (b.y0 + b.y1) / 2;
    view.s = Math.min(W / ((b.x1 - b.x0) * 1.1), H / ((b.y1 - b.y0) * 1.1));
  };

  const render = () => {
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d')!;
    const mirror = side === 'bottom' ? -1 : 1;
    const xf = (c: CanvasRenderingContext2D) => c.setTransform(view.s * dpr * mirror, 0, 0, -view.s * dpr, (W / 2 - mirror * view.cx * view.s) * dpr, (H / 2 + view.cy * view.s) * dpr);
    const layer = () => {
      const c = document.createElement('canvas');
      c.width = canvas.width;
      c.height = canvas.height;
      const x = c.getContext('2d')!;
      xf(x);
      return x;
    };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#2a2d31';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const boardPath = (c: CanvasRenderingContext2D) => {
      c.beginPath();
      for (const poly of data.outline) poly.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
    };
    const cu = side === 'top' ? 'copperTop' : 'copperBottom';
    const mk = side === 'top' ? 'maskTop' : 'maskBottom';
    const sk = side === 'top' ? 'silkTop' : 'silkBottom';
    const draw = (role: LayerRole, c: CanvasRenderingContext2D, color: string) => (data.layers[role] ?? []).forEach((g) => drawGerber(c, g, color));

    // 1. substrate
    xf(ctx);
    ctx.fillStyle = '#c8b47a';
    boardPath(ctx);
    ctx.fill('evenodd');
    // 2. copper under the mask
    const copper = layer();
    draw(cu, copper, '#000');
    const copperUnder = layer();
    copperUnder.setTransform(1, 0, 0, 1, 0, 0);
    copperUnder.drawImage(copper.canvas, 0, 0);
    copperUnder.globalCompositeOperation = 'source-in';
    copperUnder.fillStyle = '#b87a3a';
    copperUnder.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(copperUnder.canvas, 0, 0);
    // 3. solder mask with openings
    const openings = layer();
    draw(mk, openings, '#000');
    const m = layer();
    m.fillStyle = MASKS[mask];
    boardPath(m);
    m.fill('evenodd');
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = 'destination-out';
    m.drawImage(openings.canvas, 0, 0);
    ctx.globalAlpha = 0.88;
    ctx.drawImage(m.canvas, 0, 0);
    ctx.globalAlpha = 1;
    // 4. exposed copper (plated finish)
    const exposed = layer();
    exposed.setTransform(1, 0, 0, 1, 0, 0);
    exposed.drawImage(copper.canvas, 0, 0);
    exposed.globalCompositeOperation = 'source-in';
    exposed.fillStyle = FINISH[finish];
    exposed.fillRect(0, 0, canvas.width, canvas.height);
    exposed.globalCompositeOperation = 'destination-in';
    exposed.drawImage(openings.canvas, 0, 0);
    ctx.drawImage(exposed.canvas, 0, 0);
    // 5. silkscreen (fabs remove it over openings)
    const silk = layer();
    draw(sk, silk, mask === 'White' ? '#111' : '#f4f4f0');
    silk.setTransform(1, 0, 0, 1, 0, 0);
    silk.globalCompositeOperation = 'destination-out';
    silk.drawImage(openings.canvas, 0, 0);
    ctx.drawImage(silk.canvas, 0, 0);
    // 6. holes
    xf(ctx);
    ctx.fillStyle = '#2a2d31';
    ctx.strokeStyle = '#2a2d31';
    ctx.lineCap = 'round';
    for (const hole of data.holes) {
      if (hole.slot) {
        ctx.lineWidth = hole.d;
        ctx.beginPath();
        ctx.moveTo(hole.slot.a.x, hole.slot.a.y);
        ctx.lineTo(hole.slot.b.x, hole.slot.b.y);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(hole.x, hole.y, hole.d / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const b = bounds();
    info.textContent = boxValid(b) ? `${side === 'top' ? 'Top' : 'Bottom'} view · board ${(b.x1 - b.x0).toFixed(2)} × ${(b.y1 - b.y0).toFixed(2)} mm · ${data.holes.length} holes · ${data.names.length} files read` : 'No board outline found in these files.';
  };

  const seg = (opts: string[], get: () => string, set: (v: string) => void) => {
    const wrap = h('div', { class: 'seg' });
    const paint = () => wrap.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.textContent === get()));
    for (const o of opts)
      wrap.append(
        h('button', {
          onclick: () => {
            set(o);
            paint();
            render();
          },
        }, o),
      );
    paint();
    return wrap;
  };

  const controls = h(
    'div',
    { class: 'preview-controls' },
    seg(['Top', 'Bottom'], () => (side === 'top' ? 'Top' : 'Bottom'), (v) => (side = v === 'Top' ? 'top' : 'bottom')),
    h('label', {}, 'Mask ', h('select', { onchange: (e: Event) => ((mask = (e.target as HTMLSelectElement).value), render()) }, ...Object.keys(MASKS).map((k) => h('option', {}, k)))),
    h('label', {}, 'Finish ', h('select', { onchange: (e: Event) => ((finish = (e.target as HTMLSelectElement).value), render()) }, ...Object.keys(FINISH).map((k) => h('option', {}, k)))),
    h('button', {
      class: 'btn small',
      title: 'Open a Gerber .zip made by any PCB program',
      onclick: async () => {
        const [f] = await openFilesBinary();
        if (!f) return;
        try {
          const entries = unzipSync(f.data);
          const list = Object.entries(entries).filter(([n]) => !n.endsWith('/')).map(([name, d]) => ({ name: name.split('/').pop()!, content: strFromU8(d) }));
          data = load(list);
          fit();
          render();
        } catch {
          toast('Could not read that zip file');
        }
      },
    }, 'Open other Gerbers…'),
    info,
  );

  // pan & zoom
  let drag: { x: number; y: number; cx: number; cy: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const mirror = side === 'bottom' ? -1 : 1;
    view.cx = drag.cx - (mirror * (e.clientX - drag.x)) / view.s;
    view.cy = drag.cy + (e.clientY - drag.y) / view.s;
    render();
  });
  canvas.addEventListener('pointerup', () => (drag = null));
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      view.s = Math.max(0.5, Math.min(200, view.s * Math.exp(-Math.max(-200, Math.min(200, e.deltaY)) * 0.002)));
      render();
    },
    { passive: false },
  );

  const body = h('div', { class: 'preview' }, controls, canvas, h('p', { class: 'muted' }, 'This picture is drawn from the Gerber and drill files themselves — it is what the factory will make. Drag to pan, scroll to zoom.'));
  const buttons = [{ label: 'Close', value: 'close' }, ...(onExport ? [{ label: 'Export Gerbers…', value: 'export', primary: true }] : [])];
  const p = modal('Manufacturing preview', body, buttons, {
    wide: true,
    onOpen: () => {
      fit();
      render();
    },
  });
  const r = await p;
  if (r === 'export') onExport?.();
}

async function openFilesBinary(): Promise<{ name: string; data: Uint8Array }[]> {
  // Read as binary via the browser file picker (works in the desktop app too).
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip';
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? [{ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }] : []);
    };
    input.click();
  });
}
