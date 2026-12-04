import { padPrims } from '../model/artwork';
import { graphicStrokes } from '../model/doc';
import { boxAdd, emptyBox } from '../model/geometry';
import { LIBRARY, type Footprint } from '../model/footprints';
import { importKicadMod } from '../io/kicad';
import { openFiles, saveFile } from '../io/platform';
import { drawPrim, COLORS } from '../editor/render';
import { h, toast, confirm } from './dialogs';
import { ICONS } from './icons';

const STORE = 'copperleaf.userParts';

export function loadUserParts(): Footprint[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveUserParts(parts: Footprint[]) {
  localStorage.setItem(STORE, JSON.stringify(parts));
}

export function addUserParts(parts: Footprint[]) {
  const existing = loadUserParts();
  for (const p of parts) {
    const i = existing.findIndex((e) => e.name === p.name && e.category === p.category);
    if (i >= 0) existing[i] = p;
    else existing.push(p);
  }
  saveUserParts(existing);
}

export function allParts(): Footprint[] {
  return [...loadUserParts(), ...LIBRARY];
}

export function findFootprint(name: string): Footprint | undefined {
  return allParts().find((f) => f.name === name);
}

/** Draws a footprint preview into a canvas. */
export function drawPreview(canvas: HTMLCanvasElement, fp: Footprint | null) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 200;
  const H = canvas.clientHeight || 140;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = COLORS.board;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!fp) return;
  const b = emptyBox();
  for (const p of fp.pads) boxAdd(b, p.x, p.y, Math.max(p.w, p.h) / 2);
  for (const g of fp.graphics) for (const s of graphicStrokes(g)) for (const q of s) boxAdd(b, q.x, q.y, g.w);
  const w = b.x1 - b.x0;
  const hh = b.y1 - b.y0;
  const s = Math.min((W - 20) / w, (H - 20) / hh, 40);
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  ctx.setTransform(s * dpr, 0, 0, -s * dpr, (W / 2 - cx * s) * dpr, (H / 2 + cy * s) * dpr);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COLORS.silkTop;
  for (const g of fp.graphics)
    for (const st of graphicStrokes(g)) {
      ctx.lineWidth = g.w;
      ctx.beginPath();
      st.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.stroke();
    }
  for (const p of fp.pads) {
    ctx.fillStyle = ctx.strokeStyle = p.drill > 0 ? '#c9c9c9' : p.side === 'bottom' ? COLORS.bottom : COLORS.top;
    for (const pr of padPrims(p)) drawPrim(ctx, pr);
    if (p.drill > 0) {
      ctx.fillStyle = COLORS.board;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.drill / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export class LibraryPanel {
  el: HTMLElement;
  private list: HTMLElement;
  private search: HTMLInputElement;
  private preview: HTMLCanvasElement;
  private info: HTMLElement;
  private open = new Set<string>(['Resistors', 'Capacitors', 'My parts', 'Imported']);
  private selected: Footprint | null = null;

  constructor(private onPick: (fp: Footprint) => void, actions?: Node[]) {
    this.search = h('input', { type: 'search', placeholder: 'Search parts…  (e.g. 0805, DIP-8)', oninput: () => this.refresh() });
    this.list = h('div', { class: 'lib-list' });
    this.preview = h('canvas', { class: 'lib-preview' });
    this.info = h('div', { class: 'lib-info' }, 'Pick a part, then click on the board to place it.');
    this.el = h(
      'section',
      { class: 'panel library' },
      h('div', { class: 'panel-title' }, 'Parts'),
      h('div', { class: 'search-row', html: ICONS.search }, this.search),
      this.list,
      this.preview,
      this.info,
      h(
        'div',
        { class: 'lib-actions' },
        ...(actions ?? [
          h('button', { class: 'btn small', onclick: () => this.importKicad(), title: 'Import one or more KiCad .kicad_mod footprint files' }, 'Import KiCad…'),
          h('button', { class: 'btn small', onclick: () => this.importParts(), title: 'Import a parts library shared by someone else' }, 'Import parts…'),
          h('button', { class: 'btn small', onclick: () => this.exportParts(), title: 'Export your custom parts to share them' }, 'Export my parts'),
        ]),
      ),
    );
    this.refresh();
    requestAnimationFrame(() => drawPreview(this.preview, null));
  }

  focusSearch() {
    this.search.focus();
    this.search.select();
  }

  refresh() {
    const q = this.search.value.trim().toLowerCase();
    const parts = allParts().filter((f) => !q || f.name.toLowerCase().includes(q) || f.description.toLowerCase().includes(q) || f.category.toLowerCase().includes(q));
    const cats = new Map<string, Footprint[]>();
    for (const f of parts) {
      if (!cats.has(f.category)) cats.set(f.category, []);
      cats.get(f.category)!.push(f);
    }
    this.list.replaceChildren(
      ...[...cats.entries()].map(([cat, fps]) => {
        const det = h(
          'details',
          { open: !!q || this.open.has(cat) },
          h('summary', {}, cat, h('span', { class: 'count' }, String(fps.length))),
          ...fps.map((fp) => {
            const user = fp.category === 'My parts' || fp.category === 'Imported';
            return h(
              'div',
              { class: 'lib-item' + (this.selected?.name === fp.name ? ' active' : ''), title: fp.description },
              h('button', { class: 'lib-name', onclick: () => this.pick(fp), onmouseenter: () => this.show(fp), onmouseleave: () => this.show(this.selected) }, fp.name),
              user ? h('button', { class: 'lib-del', title: 'Remove from my parts', onclick: () => this.remove(fp), html: '&times;' }) : null,
            );
          }),
        );
        det.addEventListener('toggle', () => (det.open ? this.open.add(cat) : this.open.delete(cat)));
        return det;
      }),
    );
    if (!parts.length) this.list.append(h('p', { class: 'muted' }, 'No parts match.'));
  }

  private show(fp: Footprint | null) {
    drawPreview(this.preview, fp);
    this.info.textContent = fp ? `${fp.name} — ${fp.pads.length} pad${fp.pads.length === 1 ? '' : 's'}. ${fp.description}` : 'Pick a part, then click on the board to place it.';
  }

  pick(fp: Footprint) {
    this.selected = fp;
    this.show(fp);
    this.refresh();
    this.onPick(fp);
  }

  current(): Footprint | null {
    return this.selected;
  }

  clearSelection() {
    if (!this.selected) return;
    this.selected = null;
    this.refresh();
    this.show(null);
  }

  private async remove(fp: Footprint) {
    if (!(await confirm('Remove part', `Remove "${fp.name}" from your parts?`, 'Remove', true))) return;
    saveUserParts(loadUserParts().filter((p) => !(p.name === fp.name && p.category === fp.category)));
    this.refresh();
  }

  async importKicad() {
    const files = await openFiles([{ name: 'KiCad footprint', extensions: ['kicad_mod'] }], true);
    const ok: Footprint[] = [];
    const errs: string[] = [];
    for (const f of files) {
      try {
        ok.push(importKicadMod(f.text));
      } catch (e) {
        errs.push(`${f.name}: ${(e as Error).message}`);
      }
    }
    if (ok.length) {
      addUserParts(ok);
      this.open.add('Imported');
      this.refresh();
      toast(`Imported ${ok.length} footprint(s) into "Imported"`);
    }
    if (errs.length) toast(errs.join('; '));
  }

  async importParts() {
    const files = await openFiles([{ name: 'Copperleaf parts', extensions: ['clparts', 'json'] }], true);
    let n = 0;
    for (const f of files) {
      try {
        const v = JSON.parse(f.text);
        const parts: Footprint[] = Array.isArray(v) ? v : v.parts;
        if (!Array.isArray(parts)) throw new Error('bad file');
        addUserParts(parts.filter((p) => p && p.name && Array.isArray(p.pads)));
        n += parts.length;
      } catch {
        toast(`Could not read ${f.name}`);
      }
    }
    if (n) {
      this.refresh();
      toast(`Imported ${n} part(s)`);
    }
  }

  async exportParts() {
    const parts = loadUserParts();
    if (!parts.length) {
      toast('You have no custom parts yet. Select pads + silkscreen lines and choose "Save as part".');
      return;
    }
    await saveFile('my-parts.clparts', JSON.stringify({ format: 'copperleaf-parts', version: 1, parts }, null, 1), [{ name: 'Copperleaf parts', extensions: ['clparts'] }]);
  }
}
