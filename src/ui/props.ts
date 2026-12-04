import type { Editor } from '../editor/editor';
import { copperLayers, itemBox } from '../model/doc';
import { boxAdd, dist, emptyBox } from '../model/geometry';
import type { Component, CopperLayer, DrawLayer, FreePad, Item, PadShape, TextItem, Track, Via } from '../model/types';
import { LAYER_NAMES } from '../model/types';
import { h, prompt, toast } from './dialogs';
import { addUserParts } from './library';
import { backAnnotate, netNames } from '../sch/link';
import { parseLen, toUnits, unitLabel } from './units';

type Opt = [string, string];

export class PropsPanel {
  el: HTMLElement;
  private body: HTMLElement;
  private title: HTMLElement;

  constructor(private ed: Editor, private onPartsChanged: () => void, private onEditFootprint?: (c: Component) => void) {
    this.title = h('div', { class: 'panel-title' }, 'Board');
    this.body = h('div', { class: 'props-body' });
    this.el = h('section', { class: 'panel props' }, this.title, this.body);
    ed.on((w) => {
      if (w === 'selection' || w === 'doc' || w === 'tool') this.refresh();
    });
    this.refresh();
  }

  // ---------------------------------------------------------------- field helpers

  private row(label: string, control: Node, hint?: string) {
    return h('label', { class: 'prop-row', title: hint }, h('span', {}, label), control);
  }

  private len(label: string, mm: number, set: (v: number) => void, opts: { min?: number; hint?: string } = {}) {
    const units = this.ed.doc.settings.units;
    const input = h('input', { type: 'text', value: toUnits(mm, units), class: 'num' });
    const commit = () => {
      const v = parseLen(input.value, units);
      if (v === null || (opts.min !== undefined && v < opts.min)) {
        input.classList.add('bad');
        return;
      }
      input.classList.remove('bad');
      if (Math.abs(v - mm) > 1e-9) set(v);
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
    return this.row(label, h('div', { class: 'with-unit' }, input, h('em', {}, unitLabel(units))), opts.hint);
  }

  private num(label: string, v: number, set: (v: number) => void, suffix = '') {
    const input = h('input', { type: 'text', value: String(v), class: 'num' });
    input.addEventListener('change', () => {
      const n = parseFloat(input.value);
      if (isNaN(n)) return input.classList.add('bad');
      if (n !== v) set(n);
    });
    input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
    return this.row(label, h('div', { class: 'with-unit' }, input, h('em', {}, suffix)));
  }

  private text(label: string, v: string, set: (v: string) => void) {
    const input = h('input', { type: 'text', value: v });
    input.addEventListener('change', () => input.value !== v && set(input.value));
    input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
    return this.row(label, input);
  }

  private select(label: string, v: string, options: Opt[], set: (v: string) => void) {
    const sel = h('select', { onchange: () => set(sel.value) }, ...options.map(([val, txt]) => h('option', { value: val, selected: val === v }, txt)));
    return this.row(label, sel);
  }

  private check(label: string, v: boolean, set: (v: boolean) => void, hint?: string) {
    const cb = h('input', { type: 'checkbox', checked: v, onchange: () => set(cb.checked) });
    return h('label', { class: 'prop-check', title: hint }, cb, h('span', {}, label));
  }

  private section(title: string, ...children: (Node | null)[]) {
    return h('div', { class: 'prop-section' }, h('h3', {}, title), ...children);
  }

  private buttons(...btns: [string, () => void, string?][]) {
    return h('div', { class: 'prop-buttons' }, ...btns.map(([l, fn, cls]) => h('button', { class: 'btn small ' + (cls ?? ''), onclick: fn }, l)));
  }

  private layerOptions(copperOnly = false): Opt[] {
    const cu: Opt[] = copperLayers(this.ed.doc).map((l) => [l, LAYER_NAMES[l]]);
    return copperOnly ? cu : [...cu, ['silkTop', LAYER_NAMES.silkTop], ['silkBottom', LAYER_NAMES.silkBottom]];
  }

  private upd<T extends Item>(id: string, fn: (it: T) => void) {
    this.ed.updateItem<T>(id, fn);
  }

  // ---------------------------------------------------------------- views

  refresh() {
    const active = document.activeElement;
    if (active && this.body.contains(active) && active instanceof HTMLInputElement && active.type === 'text') {
      // Do not rebuild under the user's cursor; refresh once they leave the field.
      active.addEventListener('blur', () => setTimeout(() => this.refresh(), 0), { once: true });
      return;
    }
    const sel = this.ed.selectedItems();
    let content: Node[];
    if (sel.length === 1) content = this.single(sel[0]);
    else if (sel.length > 1) content = this.multi(sel);
    else content = [...this.toolSettings(), ...this.board()];
    this.body.replaceChildren(...content);
  }

  private toolSettings(): Node[] {
    const ed = this.ed;
    const s = ed.doc.settings;
    const set = (fn: () => void) => {
      fn();
      ed.changed(false);
    };
    switch (ed.tool) {
      case 'trace':
        return [
          this.section(
            'Trace / line tool',
            this.select('Layer', ed.layer, this.layerOptions(), (v) => ed.setLayer(v as DrawLayer)),
            this.len('Trace width', s.traceWidth, (v) => set(() => (s.traceWidth = v)), { min: 0.05 }),
            h('p', { class: 'muted' }, 'Choose a silkscreen layer to draw silkscreen lines instead of copper traces.'),
          ),
        ];
      case 'via':
        return [this.section('Via tool', this.len('Diameter', s.viaDiameter, (v) => set(() => (s.viaDiameter = v)), { min: 0.1 }), this.len('Drill', s.viaDrill, (v) => set(() => (s.viaDrill = v)), { min: 0.1 }))];
      case 'pad':
        return [
          this.section(
            'Pad tool',
            this.select('Shape', s.padShape, [['round', 'Round'], ['rect', 'Square'], ['roundrect', 'Rounded square'], ['oval', 'Oval'], ['octagon', 'Octagon']], (v) => set(() => (s.padShape = v as PadShape))),
            this.len('Size', s.padSize, (v) => set(() => (s.padSize = v)), { min: 0.1 }),
            this.len('Drill', s.padDrill, (v) => set(() => (s.padDrill = v)), { min: 0, hint: '0 = surface-mount pad on the active layer side' }),
            h('p', { class: 'muted' }, 'Drill 0 makes a surface-mount (SMD) pad.'),
          ),
        ];
      case 'text':
        return [this.section('Text tool', this.select('Layer', ed.layer, this.layerOptions(), (v) => ed.setLayer(v as DrawLayer)), this.len('Text height', s.textSize, (v) => set(() => (s.textSize = v)), { min: 0.3 }))];
      case 'fill':
        return [
          this.section(
            'Copper fill tool',
            this.select('Layer', ed.layer, this.layerOptions(true), (v) => ed.setLayer(v as DrawLayer)),
            this.check('Draw keep-out areas (no copper allowed)', ed.fillKeepout, (v) => {
              ed.fillKeepout = v;
              this.refresh();
            }),
            h('p', { class: 'muted' }, 'Click the corners of the area. Click the first point or double-click to finish. Right-click a pad to connect it to the fill.'),
          ),
        ];
      default:
        return [];
    }
  }

  private board(): Node[] {
    const ed = this.ed;
    const d = ed.doc;
    const s = d.settings;
    const r = s.rules;
    this.title.textContent = 'Board';
    const b = emptyBox();
    for (const p of d.board.outline) boxAdd(b, p.x, p.y);
    const W = b.x1 - b.x0;
    const H = b.y1 - b.y0;
    const isRect = d.board.outline.length === 4;
    const setSettings = (fn: () => void) => ed.edit(fn);
    return [
      this.section(
        'Board',
        this.text('Name', d.board.name, (v) => setSettings(() => (d.board.name = v))),
        this.len('Width', W, (v) => ed.setBoardRect(v, H, 0), { min: 1, hint: isRect ? '' : 'Changing the size resets the outline to a rectangle' }),
        this.len('Height', H, (v) => ed.setBoardRect(W, v, 0), { min: 1 }),
        this.select('Layers', String(d.board.layers), [['2', '2 layers (top + bottom)'], ['4', '4 layers (+ 2 inner planes)']], (v) => setSettings(() => (d.board.layers = +v as 2 | 4))),
        this.len('Thickness', d.board.thickness, (v) => setSettings(() => (d.board.thickness = v)), { min: 0.2 }),
        this.buttons(
          ['Round corners…', async () => {
            const v = await prompt('Corner radius', toUnits(2, s.units), `Corner radius (${unitLabel(s.units)})`);
            const mm = v === null ? null : parseLen(v, s.units);
            if (mm !== null) ed.setBoardRect(W, H, mm);
          }],
          ['Draw custom shape', () => ed.setTool('outline')],
          ['Add cut-out', () => ed.setTool('cutout')],
        ),
        h('p', { class: 'muted' }, 'Tip: right-click a trace, fill, outline or cut-out edge to round its corners.'),
      ),
      this.section(
        'Copper fill / ground plane',
        h('p', { class: 'muted' }, 'Fill the whole board with copper (e.g. GND). Right-click pads to connect them to the fill.'),
        this.buttons(...copperLayers(d).map((l): [string, () => void] => [`Fill ${LAYER_NAMES[l].replace(' copper', '')}`, () => ed.addGroundPlane(l)])),
      ),
      this.section(
        'Design rules',
        this.len('Clearance', r.clearance, (v) => setSettings(() => (r.clearance = v)), { min: 0 }),
        this.len('Min. trace', r.minTrace, (v) => setSettings(() => (r.minTrace = v)), { min: 0 }),
        this.len('Min. drill', r.minDrill, (v) => setSettings(() => (r.minDrill = v)), { min: 0 }),
        this.len('Min. annular ring', r.minAnnular, (v) => setSettings(() => (r.minAnnular = v)), { min: 0 }),
        this.len('Edge clearance', r.edgeClearance, (v) => setSettings(() => (r.edgeClearance = v)), { min: 0 }),
        this.len('Mask expansion', r.maskExpansion, (v) => setSettings(() => (r.maskExpansion = v)), { min: 0 }),
        this.check('Cover vias with solder mask (tented)', r.tentVias, (v) => setSettings(() => (r.tentVias = v))),
        this.check('Teardrops where traces meet pads and vias', !!r.teardrops, (v) => setSettings(() => (r.teardrops = v)), 'Strengthens the joint between thin traces and round pads'),
      ),
      this.section(
        'Defaults',
        this.len('Trace width', s.traceWidth, (v) => setSettings(() => (s.traceWidth = v)), { min: 0.05 }),
        this.len('Via diameter', s.viaDiameter, (v) => setSettings(() => (s.viaDiameter = v)), { min: 0.1 }),
        this.len('Via drill', s.viaDrill, (v) => setSettings(() => (s.viaDrill = v)), { min: 0.1 }),
      ),
    ];
  }

  private single(it: Item): Node[] {
    const ed = this.ed;
    switch (it.type) {
      case 'component':
        return this.component(it);
      case 'track':
        return this.track(it);
      case 'via':
        this.title.textContent = 'Via';
        return [
          this.section(
            'Via',
            this.len('X', it.x, (v) => this.upd<Via>(it.id, (o) => (o.x = v))),
            this.len('Y', it.y, (v) => this.upd<Via>(it.id, (o) => (o.y = v))),
            this.len('Diameter', it.d, (v) => this.upd<Via>(it.id, (o) => (o.d = v)), { min: 0.1 }),
            this.len('Drill', it.drill, (v) => this.upd<Via>(it.id, (o) => (o.drill = v)), { min: 0.1 }),
            this.check('Connect to copper fill', !!it.fill, (v) => this.upd<Via>(it.id, (o) => (o.fill = v))),
          ),
          this.actions(),
        ];
      case 'pad':
        return this.pad(it);
      case 'text':
        this.title.textContent = 'Text';
        return [
          this.section(
            'Text',
            this.text('Text', it.text, (v) => this.upd<TextItem>(it.id, (o) => (o.text = v))),
            this.select('Layer', it.layer, this.layerOptions(), (v) => this.upd<TextItem>(it.id, (o) => (o.layer = v as DrawLayer))),
            this.len('Height', it.size, (v) => this.upd<TextItem>(it.id, (o) => (o.size = v)), { min: 0.3 }),
            this.num('Rotation', it.rot, (v) => this.upd<TextItem>(it.id, (o) => (o.rot = v)), '°'),
            this.len('X', it.x, (v) => this.upd<TextItem>(it.id, (o) => (o.x = v))),
            this.len('Y', it.y, (v) => this.upd<TextItem>(it.id, (o) => (o.y = v))),
          ),
          this.actions(),
        ];
      case 'fill':
        this.title.textContent = it.keepout ? 'Keep-out area' : 'Copper fill';
        if (it.keepout)
          return [
            this.section(
              'Keep-out area',
              this.select('Layer', it.layer, this.layerOptions(true), (v) => this.upd(it.id, (o) => ((o as typeof it).layer = v as CopperLayer))),
              h('p', { class: 'muted' }, 'Copper fills stay out of this area, and Check reports any traces, pads or vias inside it.'),
              this.check('Keep-out area', true, (v) => this.upd(it.id, (o) => ((o as typeof it).keepout = v || undefined))),
            ),
            this.actions(),
          ];
        return [
          this.section(
            'Copper fill',
            this.select('Layer', it.layer, this.layerOptions(true), (v) => this.upd(it.id, (o) => ((o as typeof it).layer = v as CopperLayer))),
            this.len('Clearance', it.clearance, (v) => this.upd(it.id, (o) => ((o as typeof it).clearance = v)), { min: 0.05, hint: 'Gap kept between the fill and unconnected copper' }),
            this.select('Net', it.net ?? '', [['', '(none — connect pads by hand)'], ...netNames(ed.doc).map((n): Opt => [n, n])], (v) => this.upd(it.id, (o) => ((o as typeof it).net = v || undefined))),
            h('p', { class: 'muted' }, 'Pads on the chosen net join the fill automatically. You can also right-click any pad or via and choose "Connect to copper fill". Drag the corner handles to reshape.'),
            this.buttons(['Match board outline', () => this.upd(it.id, (o) => ((o as typeof it).pts = ed.doc.board.outline.map((p) => ({ ...p }))))]),
          ),
          this.actions(),
        ];
    }
  }

  private component(c: Component): Node[] {
    this.title.textContent = c.ref || 'Component';
    const up = (fn: (o: Component) => void) => this.upd<Component>(c.id, fn);
    return [
      this.section(
        'Component',
        this.text('Reference', c.ref, (v) => up((o) => {
          const old = o.ref;
          o.ref = v.trim();
          backAnnotate(this.ed.doc, o, old);
        })),
        this.text('Value', c.value, (v) => up((o) => {
          o.value = v;
          backAnnotate(this.ed.doc, o, o.ref);
        })),
        c.schId ? h('p', { class: 'muted' }, 'Linked to the schematic: reference and value changes are copied there too.') : null,
        this.row('Footprint', h('div', { class: 'readonly' }, c.footprint)),
        this.len('X', c.x, (v) => up((o) => (o.x = v))),
        this.len('Y', c.y, (v) => up((o) => (o.y = v))),
        this.num('Rotation', c.rot, (v) => up((o) => (o.rot = ((v % 360) + 360) % 360)), '°'),
        this.select('Side', c.side, [['top', 'Top'], ['bottom', 'Bottom']], (v) => up((o) => (o.side = v as 'top' | 'bottom'))),
        this.check('Show reference', c.showRef, (v) => up((o) => (o.showRef = v))),
        this.check('Show value', c.showValue, (v) => up((o) => (o.showValue = v))),
        this.len('Label height', c.refSize, (v) => up((o) => (o.refSize = v)), { min: 0.3 }),
      ),
      this.section(
        `Pads (${c.pads.length})`,
        h(
          'div',
          { class: 'pad-list' },
          ...c.pads.map((p, i) =>
            h(
              'label',
              { class: 'pad-chip' + (p.fill ? ' on' : ''), title: (p.net ? `Net ${p.net}. ` : '') + 'Tick to connect this pad to a copper fill (thermal relief)' },
              h('input', { type: 'checkbox', checked: !!p.fill, onchange: (e: Event) => up((o) => (o.pads[i].fill = (e.target as HTMLInputElement).checked)) }),
              p.num || '?',
            ),
          ),
        ),
        h('p', { class: 'muted' }, 'Tick pads to connect them to a copper fill.'),
        this.onEditFootprint ? this.buttons(['Edit footprint…', () => this.onEditFootprint!(c)]) : null,
      ),
      this.actions(),
    ];
  }

  private track(t: Track): Node[] {
    const copper = t.layer !== 'silkTop' && t.layer !== 'silkBottom';
    this.title.textContent = copper ? 'Trace' : 'Silkscreen line';
    let len = 0;
    for (let i = 1; i < t.pts.length; i++) len += dist(t.pts[i - 1], t.pts[i]);
    const units = this.ed.doc.settings.units;
    return [
      this.section(
        this.title.textContent,
        this.select('Layer', t.layer, this.layerOptions(), (v) => this.upd<Track>(t.id, (o) => (o.layer = v as DrawLayer))),
        this.len('Width', t.width, (v) => this.upd<Track>(t.id, (o) => (o.width = v)), { min: 0.05 }),
        this.row('Length', h('div', { class: 'readonly' }, `${toUnits(len, units)} ${unitLabel(units)}`)),
        this.row('Corners', h('div', { class: 'readonly' }, String(t.pts.length))),
        h('p', { class: 'muted' }, 'Drag the square handles to move corners, drag the round handles to add a corner.'),
      ),
      this.actions(),
    ];
  }

  private pad(p: FreePad): Node[] {
    this.title.textContent = 'Pad';
    const up = (fn: (o: FreePad) => void) => this.upd<FreePad>(p.id, fn);
    return [
      this.section(
        'Pad',
        this.text('Pin number', p.num, (v) => up((o) => (o.num = v))),
        this.select('Shape', p.shape, [['round', 'Round'], ['rect', 'Rectangle'], ['roundrect', 'Rounded rectangle'], ['oval', 'Oval'], ['octagon', 'Octagon']], (v) => up((o) => (o.shape = v as PadShape))),
        this.len('Width', p.w, (v) => up((o) => (o.w = v)), { min: 0.05 }),
        this.len('Height', p.h, (v) => up((o) => (o.h = v)), { min: 0.05 }),
        this.len('Drill', p.drill, (v) => up((o) => {
          o.drill = v;
          if (v === 0) o.side = o.side ?? 'top';
          else delete o.side;
        }), { min: 0, hint: '0 = surface-mount pad' }),
        p.drill > 0 ? this.len('Slot length', p.slot ?? 0, (v) => up((o) => (v > o.drill ? (o.slot = v) : delete o.slot)), { min: 0, hint: '0 = round hole. A slot runs along the pad width (rotate the pad to turn it).' }) : null,
        p.drill > 0 ? this.check('Plated hole', p.plated !== false, (v) => up((o) => (o.plated = v ? undefined : false))) : this.select('Side', p.side ?? 'top', [['top', 'Top'], ['bottom', 'Bottom']], (v) => up((o) => (o.side = v as 'top' | 'bottom'))),
        this.num('Rotation', p.rot ?? 0, (v) => up((o) => (o.rot = v)), '°'),
        this.len('X', p.x, (v) => up((o) => (o.x = v))),
        this.len('Y', p.y, (v) => up((o) => (o.y = v))),
        this.check('Connect to copper fill', !!p.fill, (v) => up((o) => (o.fill = v))),
      ),
      this.actions(),
    ];
  }

  private multi(items: Item[]): Node[] {
    this.title.textContent = `${items.length} selected`;
    const tracks = items.filter((i): i is Track => i.type === 'track');
    const pads = items.filter((i) => i.type === 'pad');
    const counts = new Map<string, number>();
    for (const i of items) counts.set(i.type, (counts.get(i.type) ?? 0) + 1);
    const ed = this.ed;
    const nodes: Node[] = [
      this.section('Selection', h('p', { class: 'muted' }, [...counts].map(([k, n]) => `${n} ${k}${n > 1 ? 's' : ''}`).join(', '))),
    ];
    if (tracks.length)
      nodes.push(
        this.section(
          'Traces',
          this.len('Set width', tracks[0].width, (v) => ed.edit(() => tracks.forEach((t) => ((ed.getItem(t.id) as Track).width = v))), { min: 0.05 }),
          this.select('Move to layer', tracks[0].layer, this.layerOptions(), (v) => ed.edit(() => tracks.forEach((t) => ((ed.getItem(t.id) as Track).layer = v as DrawLayer)))),
        ),
      );
    if (pads.length)
      nodes.push(
        this.section(
          'Make a part',
          h('p', { class: 'muted' }, 'Turn the selected pads and silkscreen lines into a reusable part in your library. Pad "1" becomes the origin.'),
          this.buttons(['Save as part…', () => void this.saveAsPart()]),
        ),
      );
    nodes.push(this.actions());
    return nodes;
  }

  private async saveAsPart() {
    const name = await prompt('Save as part', 'My part', 'Part name');
    if (!name) return;
    const prefix = (await prompt('Reference prefix', 'U', 'Reference designator prefix (R, C, U, J…)')) || 'U';
    const fp = this.ed.footprintFromSelection(name, prefix.toUpperCase());
    if (!fp) return toast('Select at least one pad');
    addUserParts([fp]);
    this.onPartsChanged();
    toast(`Saved "${name}" to My parts`);
  }

  private actions(): Node {
    const ed = this.ed;
    const sel = ed.selectedItems();
    const b = emptyBox();
    for (const it of sel) {
      const ib = itemBox(it);
      boxAdd(boxAdd(b, ib.x0, ib.y0), ib.x1, ib.y1);
    }
    return this.buttons(['Rotate', () => ed.rotateSelection(90)], ['Flip', () => ed.flipSelection()], ['Zoom to', () => ed.zoomToBox(b, 0.6)], ['Delete', () => ed.deleteSelection(), 'danger']);
  }
}
