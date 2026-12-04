import { boxAdd } from '../model/geometry';
import { symLocalBox } from '../sch/netlist';
import { CanvasPainter } from '../sch/painter';
import { drawSymbol, SCH_COLORS } from '../sch/render';
import { SYMBOLS } from '../sch/symbols';
import type { SchEditor } from '../sch/editor';
import type { SchLabel, SchSymbol, SchText, SymbolDef } from '../sch/types';
import { confirm, h } from './dialogs';
import { ICONS } from './icons';
import { allParts } from './library';

const STORE = 'copperleaf.userSymbols';

export function loadUserSymbols(): SymbolDef[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveUserSymbols(list: SymbolDef[]) {
  localStorage.setItem(STORE, JSON.stringify(list));
}

export function addUserSymbols(list: SymbolDef[]) {
  const cur = loadUserSymbols();
  for (const s of list) {
    const i = cur.findIndex((c) => c.name === s.name && c.category === s.category);
    if (i >= 0) cur[i] = s;
    else cur.push(s);
  }
  saveUserSymbols(cur);
}

export function allSymbols(): SymbolDef[] {
  return [...loadUserSymbols(), ...SYMBOLS];
}

export function drawSymbolPreview(canvas: HTMLCanvasElement, def: SymbolDef | null) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 200;
  const H = canvas.clientHeight || 140;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = SCH_COLORS.paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!def) return;
  const inst = { def, x: 0, y: 0, rot: 0, mirror: false, ref: def.power ? '' : def.prefix + '?', value: def.value, type: 'symbol' as const, id: '', footprint: '' };
  const b = symLocalBox(inst as SchSymbol);
  boxAdd(b, def.refPos.x, def.refPos.y, 1);
  boxAdd(b, def.valuePos.x, def.valuePos.y, 1);
  const s = Math.min((W - 16) / (b.x1 - b.x0), (H - 16) / (b.y1 - b.y0), 22);
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  ctx.setTransform(s * dpr, 0, 0, -s * dpr, (W / 2 - cx * s) * dpr, (H / 2 + cy * s) * dpr);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawSymbol(new CanvasPainter(ctx), inst, {});
}

export class SymbolPanel {
  el: HTMLElement;
  private list: HTMLElement;
  private search: HTMLInputElement;
  private preview: HTMLCanvasElement;
  private info: HTMLElement;
  private open = new Set<string>(['Passives', 'Power', 'My symbols']);
  private selected: SymbolDef | null = null;

  constructor(private onPick: (d: SymbolDef) => void, actions: Node[]) {
    this.search = h('input', { type: 'search', placeholder: 'Search symbols…  (e.g. resistor, 555)', oninput: () => this.refresh() });
    this.list = h('div', { class: 'lib-list' });
    this.preview = h('canvas', { class: 'lib-preview' });
    this.info = h('div', { class: 'lib-info' }, 'Pick a symbol, then click on the sheet to place it.');
    this.el = h('section', { class: 'panel library' }, h('div', { class: 'panel-title' }, 'Symbols'), h('div', { class: 'search-row', html: ICONS.search }, this.search), this.list, this.preview, this.info, h('div', { class: 'lib-actions' }, ...actions));
    this.refresh();
    requestAnimationFrame(() => drawSymbolPreview(this.preview, null));
  }

  focusSearch() {
    this.search.focus();
    this.search.select();
  }

  refresh() {
    const q = this.search.value.trim().toLowerCase();
    const syms = allSymbols().filter((s) => !q || [s.name, s.description, s.category, s.value, s.footprint].some((t) => t.toLowerCase().includes(q)));
    const cats = new Map<string, SymbolDef[]>();
    for (const s of syms) {
      if (!cats.has(s.category)) cats.set(s.category, []);
      cats.get(s.category)!.push(s);
    }
    this.list.replaceChildren(
      ...[...cats.entries()].map(([cat, defs]) => {
        const det = h(
          'details',
          { open: !!q || this.open.has(cat) },
          h('summary', {}, cat, h('span', { class: 'count' }, String(defs.length))),
          ...defs.map((d) => {
            const user = loadUserSymbols().some((u) => u.name === d.name && u.category === d.category);
            return h(
              'div',
              { class: 'lib-item' + (this.selected?.name === d.name ? ' active' : ''), title: d.description },
              h('button', { class: 'lib-name', onclick: () => this.pick(d), onmouseenter: () => this.show(d), onmouseleave: () => this.show(this.selected) }, d.name),
              user ? h('button', { class: 'lib-del', title: 'Remove from my symbols', onclick: () => this.remove(d), html: '&times;' }) : null,
            );
          }),
        );
        det.addEventListener('toggle', () => (det.open ? this.open.add(cat) : this.open.delete(cat)));
        return det;
      }),
    );
    if (!syms.length) this.list.append(h('p', { class: 'muted' }, 'No symbols match.'));
  }

  private show(d: SymbolDef | null) {
    drawSymbolPreview(this.preview, d);
    this.info.textContent = d ? `${d.name} — ${d.pins.length} pin${d.pins.length === 1 ? '' : 's'}${d.footprint ? ` · PCB: ${d.footprint}` : ''}` : 'Pick a symbol, then click on the sheet to place it.';
  }

  pick(d: SymbolDef) {
    this.selected = d;
    this.show(d);
    this.refresh();
    this.onPick(d);
  }

  current(): SymbolDef | null {
    return this.selected;
  }

  clearSelection() {
    if (!this.selected) return;
    this.selected = null;
    this.refresh();
    this.show(null);
  }

  private async remove(d: SymbolDef) {
    if (!(await confirm('Remove symbol', `Remove "${d.name}" from your symbols?`, 'Remove', true))) return;
    saveUserSymbols(loadUserSymbols().filter((u) => !(u.name === d.name && u.category === d.category)));
    this.refresh();
  }
}

export interface SchActions {
  annotate(): void;
  erc(): void;
  updatePcb(): void;
  exportNetlist(): void;
  importFile(): void;
  editSymbol(s: SchSymbol): void;
  showOnPcb(ref: string): void;
  fromPcb(): void;
  pcbConnections(): void;
}

export class SchPropsPanel {
  el: HTMLElement;
  private title: HTMLElement;
  private body: HTMLElement;
  private fpList: HTMLDataListElement;

  constructor(private ed: SchEditor, private actions: SchActions) {
    this.title = h('div', { class: 'panel-title' }, 'Schematic');
    this.body = h('div', { class: 'props-body' });
    this.fpList = h('datalist', { id: 'fp-names' });
    this.el = h('section', { class: 'panel props' }, this.title, this.body, this.fpList);
    ed.on((w) => (w === 'selection' || w === 'tool') && this.refresh());
    ed.host.on((w) => w === 'doc' && this.refresh());
    this.refresh();
  }

  private row(label: string, control: Node) {
    return h('label', { class: 'prop-row' }, h('span', {}, label), control);
  }

  private text(label: string, v: string, set: (v: string) => void, list?: string) {
    const input = h('input', { type: 'text', value: v, list });
    input.addEventListener('change', () => input.value !== v && set(input.value));
    input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
    return this.row(label, input);
  }

  private section(title: string, ...children: (Node | null)[]) {
    return h('div', { class: 'prop-section' }, h('h3', {}, title), ...children);
  }

  private buttons(...btns: [string, () => void, string?][]) {
    return h('div', { class: 'prop-buttons' }, ...btns.map(([l, fn, cls]) => h('button', { class: 'btn small ' + (cls ?? ''), onclick: fn }, l)));
  }

  refresh() {
    const active = document.activeElement;
    if (active && this.body.contains(active) && active instanceof HTMLInputElement) {
      active.addEventListener('blur', () => setTimeout(() => this.refresh(), 0), { once: true });
      return;
    }
    const sel = this.ed.selectedItems();
    let nodes: Node[];
    if (sel.length === 1) nodes = this.single(sel[0]);
    else if (sel.length > 1) {
      this.title.textContent = `${sel.length} selected`;
      nodes = [this.section('Selection', h('p', { class: 'muted' }, `${sel.length} items`), this.buttons(['Rotate', () => this.ed.rotate(90)], ['Mirror', () => this.ed.mirror()], ['Delete', () => this.ed.deleteSelection(), 'danger']))];
    } else nodes = this.sheet();
    this.body.replaceChildren(...nodes);
  }

  private sheet(): Node[] {
    this.title.textContent = 'Schematic';
    const ed = this.ed;
    const hint: Record<string, string> = {
      wire: 'Click a pin to start, click to add corners, click another pin to finish. Shift draws straight lines.',
      label: 'Click on a wire to name its net. Wires with the same label are connected.',
      text: 'Click to add a note.',
      place: 'Click to place. R rotates, F mirrors, right-click rotates.',
    };
    const nodes: (Node | null)[] = [
      hint[ed.tool] ? this.section('Tool', h('p', { class: 'muted' }, hint[ed.tool])) : null,
      this.section(
        'Sheet',
        this.text('Title', ed.sch.title, (v) => ed.edit(() => (ed.sch.title = v))),
        h('p', { class: 'muted' }, `${ed.sch.items.filter((i) => i.type === 'symbol' && !i.def.power).length} parts, ${ed.sch.items.filter((i) => i.type === 'wire').length} wires`),
      ),
      this.section(
        'Workflow',
        h('ol', { class: 'steps' }, h('li', {}, 'Place symbols from the list on the left.'), h('li', {}, 'Connect pins with wires (W). Add GND (G) and power (V).'), h('li', {}, 'Switch to the PCB tab: your parts and connections are already there.')),
        this.buttons(['Number parts', () => this.actions.annotate()], ['Check', () => this.actions.erc()]),
        h(
          'label',
          { class: 'prop-check', title: 'New parts, value and footprint changes, wiring and deletions are copied to the PCB as you work' },
          h('input', { type: 'checkbox', checked: ed.sch.autoSync !== false, onchange: (e: Event) => ed.edit(() => (ed.sch.autoSync = (e.target as HTMLInputElement).checked)) }),
          h('span', {}, 'Keep the PCB in sync automatically'),
        ),
        h('div', { class: 'prop-buttons' }, h('button', { class: 'btn primary', onclick: () => this.actions.updatePcb() }, ed.sch.autoSync !== false ? 'Sync now & show report →' : 'Update PCB from schematic →')),
      ),
      this.section(
        'From the PCB',
        h('p', { class: 'muted' }, 'Parts placed straight onto the PCB get a symbol here automatically. Connections drawn on the PCB can be copied in as net labels.'),
        this.buttons(['Create symbols for PCB parts', () => this.actions.fromPcb()], ['Add PCB connections', () => this.actions.pcbConnections()]),
      ),
      this.section('Files', this.buttons(['Import schematic…', () => this.actions.importFile()], ['Export netlist…', () => this.actions.exportNetlist()])),
    ];
    return nodes.filter((n): n is Node => n !== null);
  }

  private single(it: SchSymbol | SchLabel | SchText | { type: 'wire'; id: string; pts: { x: number; y: number }[] }): Node[] {
    const ed = this.ed;
    if (it.type === 'symbol') {
      const s = it;
      this.title.textContent = s.def.power ? 'Power port' : s.ref;
      if (!this.fpList.childElementCount) this.fpList.replaceChildren(...allParts().map((f) => h('option', { value: f.name })));
      const fpOk = !s.footprint || allParts().some((f) => f.name === s.footprint);
      const up = (fn: (o: SchSymbol) => void) => ed.update<SchSymbol>(s.id, fn);
      if (s.def.power)
        return [
          this.section('Power port', this.text('Net name', s.value, (v) => up((o) => (o.value = v.trim()))), h('p', { class: 'muted' }, 'Every power port with the same name is connected.')),
          this.buttons(['Rotate', () => ed.rotate(90)], ['Delete', () => ed.deleteSelection(), 'danger']),
        ];
      return [
        this.section(
          s.def.name,
          this.text('Reference', s.ref, (v) => up((o) => (o.ref = v.trim()))),
          this.text('Value', s.value, (v) => up((o) => (o.value = v))),
          this.text('PCB footprint', s.footprint, (v) => up((o) => (o.footprint = v.trim())), 'fp-names'),
          fpOk ? null : h('p', { class: 'warn' }, 'This footprint is not in the parts library. Pick one from the list.'),
          this.row(
            'Rotation',
            h('select', { onchange: (e: Event) => up((o) => (o.rot = +(e.target as HTMLSelectElement).value)) }, ...[0, 90, 180, 270].map((r) => h('option', { value: String(r), selected: s.rot === r }, `${r}°`))),
          ),
          h('label', { class: 'prop-check' }, h('input', { type: 'checkbox', checked: s.mirror, onchange: (e: Event) => up((o) => (o.mirror = (e.target as HTMLInputElement).checked)) }), h('span', {}, 'Mirrored')),
          h('p', { class: 'muted' }, s.def.description),
        ),
        this.section('Pins', h('p', { class: 'muted pins' }, s.def.pins.map((p) => (p.name && p.name !== p.num ? `${p.num} ${p.name}` : p.num)).join(' · '))),
        this.buttons(['Rotate', () => ed.rotate(90)], ['Mirror', () => ed.mirror()], ['Edit symbol…', () => this.actions.editSymbol(s)], ['Show on PCB', () => this.actions.showOnPcb(s.ref)], ['Delete', () => ed.deleteSelection(), 'danger']),
      ];
    }
    if (it.type === 'label') {
      this.title.textContent = 'Net label';
      return [this.section('Net label', this.text('Net name', it.text, (v) => ed.update<SchLabel>(it.id, (o) => (o.text = v.trim()))), h('p', { class: 'muted' }, 'Wires carrying the same label are connected, even without a wire between them.')), this.buttons(['Rotate', () => ed.rotate(90)], ['Delete', () => ed.deleteSelection(), 'danger'])];
    }
    if (it.type === 'stext') {
      this.title.textContent = 'Text';
      return [this.section('Text', this.text('Text', it.text, (v) => ed.update<SchText>(it.id, (o) => (o.text = v))), this.text('Size (mm)', String(it.size), (v) => +v > 0 && ed.update<SchText>(it.id, (o) => (o.size = +v)))), this.buttons(['Delete', () => ed.deleteSelection(), 'danger'])];
    }
    this.title.textContent = 'Wire';
    return [this.section('Wire', h('p', { class: 'muted' }, `${it.pts.length} points. Drag the square handles to reshape.`)), this.buttons(['Delete', () => ed.deleteSelection(), 'danger'])];
  }
}
