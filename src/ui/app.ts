import { Editor, type Tool } from '../editor/editor';
import { SchEditor, type SchTool } from '../sch/editor';
import { annotate, buildNetlist, runErc } from '../sch/netlist';
import { applyNetlist, backAnnotate, labelCopperConnections, mirrorPcbToSchematic, netlistText, removeSymbolsFor, syncBack } from '../sch/link';
import type { SchSymbol, SymbolDef } from '../sch/types';
import { SchPropsPanel, SymbolPanel, addUserSymbols, allSymbols } from './sch_panels';
import { cloneDoc, copperLayers, newDoc } from '../model/doc';
import { runDrc } from '../model/drc';
import type { Component, Doc, DrawLayer } from '../model/types';
import { LAYER_NAMES } from '../model/types';
import { bomCsv, boardSvg, gerberZip, pickPlaceCsv } from '../io/exports';
import { exportGerbers } from '../io/gerber';
import { schematicSvg } from '../sch/svg';
import { showPreview } from './preview';
import { printSvg } from './print';
import { showManual } from './manual';
import { importDesign, importLibraries, shareLibrary, type DesignImport } from './importers';
import { exportKicadNet } from '../io/kicad_sch';
import { isDesktop, native, openExternal, openFiles, saveFile } from '../io/platform';
import { COLORS } from '../editor/render';
import { alertBox, closeMenu, confirm, contextMenu, h, modal, modalOpen, prompt, toast } from './dialogs';
import { ICONS } from './icons';
import { LibraryPanel, addUserParts, allParts, findFootprint } from './library';
import { editFootprint, editSymbol } from './part_editor';
import type { Footprint } from '../model/footprints';
import { PropsPanel } from './props';
import { fmtLen, type Units } from './units';

const AUTOSAVE = 'copperleaf.autosave';
const FILE_FILTER = [{ name: 'Copperleaf PCB', extensions: ['clpcb'] }];
export const REPO_URL = 'https://github.com/your-username/copperleaf-pcb';

const TOOLS: { id: Tool; label: string; key: string; tip: string }[] = [
  { id: 'select', label: 'Select', key: 'S', tip: 'Select & move (S or Esc)' },
  { id: 'trace', label: 'Trace', key: 'T', tip: 'Draw traces / lines (T)' },
  { id: 'via', label: 'Via', key: 'V', tip: 'Place vias (V)' },
  { id: 'pad', label: 'Pad', key: 'P', tip: 'Place single pads (P)' },
  { id: 'text', label: 'Text', key: 'X', tip: 'Add text (X)' },
  { id: 'fill', label: 'Fill', key: 'G', tip: 'Copper fill / ground plane (G)' },
  { id: 'outline', label: 'Outline', key: 'O', tip: 'Draw a custom board outline (O)' },
  { id: 'cutout', label: 'Cut-out', key: 'K', tip: 'Cut a hole or slot out of the board (K)' },
  { id: 'measure', label: 'Measure', key: 'M', tip: 'Measure distance (M)' },
];

const GRIDS: [number, string][] = [
  [0.1, '0.1 mm'],
  [0.25, '0.25 mm'],
  [0.5, '0.5 mm'],
  [1, '1 mm'],
  [0.127, '5 mil'],
  [0.254, '10 mil'],
  [0.635, '25 mil'],
  [1.27, '50 mil (1.27 mm)'],
  [2.54, '100 mil (2.54 mm)'],
  [0, 'Off'],
];

const WIDTHS = [0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0, 1.5, 2.0, 2.5];

const HINTS: Record<Tool, string> = {
  select: 'Click to select · drag to move · drag on empty space to box-select · right-click for options · Space+drag or middle-drag to pan',
  place: 'Click to place · R rotate · F flip to bottom · Esc to finish',
  trace: 'Click to start, click to add corners · double-click / right-click / Enter to finish · Tab = via + change layer · Shift = 45° · Backspace = undo corner',
  via: 'Click to place vias · Esc to finish',
  pad: 'Click to place pads (set size/drill on the right) · Esc to finish',
  text: 'Click where the text should go',
  fill: 'Click the corners of the copper area · click the first point or double-click to finish',
  outline: 'Click the corners of the new board outline · click the first point or double-click to finish',
  cutout: 'Click the corners of a hole to cut out of the board · click the first point or double-click to finish · right-click a cut-out edge to round or delete it',
  measure: 'Drag to measure a distance',
};

const SCH_TOOLS: { id: SchTool; label: string; key: string; tip: string; icon: string }[] = [
  { id: 'select', label: 'Select', key: 'S', tip: 'Select & move (S or Esc)', icon: 'select' },
  { id: 'wire', label: 'Wire', key: 'W', tip: 'Draw wires between pins (W)', icon: 'trace' },
  { id: 'label', label: 'Label', key: 'N', tip: 'Name a net with a label (N)', icon: 'label' },
  { id: 'text', label: 'Text', key: 'T', tip: 'Add a note (T)', icon: 'text' },
];

const SCH_HINTS: Record<SchTool, string> = {
  select: 'Click to select · drag to move (wires follow) · right-click for options · double-click a label to rename',
  place: 'Click to place · R rotate · F mirror · Esc to finish',
  wire: 'Click a pin, click to add corners, click a pin to finish · double-click / right-click to stop · Shift = straight line',
  label: 'Click on a wire to give its net a name',
  text: 'Click to add a note',
};

export type Mode = 'sch' | 'pcb';

export class App {
  ed: Editor;
  sch: SchEditor;
  lib: LibraryPanel;
  symLib: SymbolPanel;
  props: PropsPanel;
  schProps: SchPropsPanel;
  mode: Mode = 'pcb';
  private schToolBtns = new Map<SchTool, HTMLButtonElement>();
  /** Part/Symbol button pressed with nothing chosen yet: highlight the library. */
  private choosing: Mode | null = null;
  private schEmpty: HTMLElement;
  private lastPart: Footprint | null = null;
  private lastSymbol: SymbolDef | null = null;
  private tabs = new Map<Mode, HTMLButtonElement>();
  private toolBtns = new Map<Tool, HTMLButtonElement>();
  private layerSel!: HTMLSelectElement;
  private gridSel!: HTMLSelectElement;
  private widthSel!: HTMLSelectElement;
  private unitsSel!: HTMLSelectElement;
  private status: Record<string, HTMLElement> = {};
  private layersPanel!: HTMLElement;
  private drcPanel!: HTMLElement;
  private autosaveTimer = 0;

  constructor(root: HTMLElement) {
    const canvas = h('canvas', { id: 'board', tabindex: '0' });
    const schCanvas = h('canvas', { id: 'sheet', tabindex: '0' });
    this.schEmpty = h('div', { class: 'sch-empty hidden' });
    const canvasWrap = h('main', { class: 'canvas-wrap' }, h('div', { class: 'canvas-host pcb-only' }, canvas), h('div', { class: 'canvas-host sch-only' }, schCanvas, this.schEmpty));
    this.ed = new Editor(canvas, { prompt, contextMenu, toast });
    this.sch = new SchEditor(schCanvas, this.ed, { prompt, contextMenu, toast });
    this.symLib = new SymbolPanel(
      (d) => {
        this.lastSymbol = d;
        this.choosing = null;
        this.sch.startPlacing(d);
        schCanvas.focus();
      },
      [
        h('button', { class: 'btn small', onclick: () => this.command('import-symbols'), title: 'Import symbols from KiCad (.kicad_sym), Eagle (.lbr) or EasyEDA/LCSC (.json)' }, 'Import symbols…'),
        h('button', { class: 'btn small', onclick: () => this.command('new-symbol'), title: 'Draw your own symbol' }, 'New symbol…'),
        h('button', { class: 'btn small', onclick: () => this.command('edit-library-symbol'), title: 'Edit a copy of the selected symbol' }, 'Edit symbol…'),
      ],
    );
    this.schProps = new SchPropsPanel(this.sch, {
      annotate: () => this.annotate(),
      erc: () => this.erc(),
      updatePcb: () => this.updatePcb(),
      exportNetlist: () => void this.exportNetlist(),
      importFile: () => this.command('import-schematic'),
      editSymbol: (s) => this.editSymbol(s),
      showOnPcb: (ref) => this.showOnPcb(ref),
      fromPcb: () => this.schematicFromPcb(),
      pcbConnections: () => this.pcbConnectionsToSchematic(),
    });
    this.lib = new LibraryPanel(
      (fp) => {
        this.lastPart = fp;
        this.choosing = null;
        this.ed.startPlacing(fp);
        canvas.focus();
      },
      [
        h('button', { class: 'btn small', onclick: () => this.command('new-footprint'), title: 'Draw your own footprint' }, 'New part…'),
        h('button', { class: 'btn small', onclick: () => this.command('edit-footprint'), title: 'Edit a copy of the selected part' }, 'Edit part…'),
        h('button', { class: 'btn small', onclick: () => this.command('import-footprints'), title: 'Import footprints from KiCad (.kicad_mod), Eagle (.lbr), EasyEDA/LCSC (.json) or a Copperleaf parts file' }, 'Import…'),
        h('button', { class: 'btn small', onclick: () => void shareLibrary(), title: 'Save your own parts and symbols to a file to share' }, 'Share my parts'),
      ],
    );
    this.props = new PropsPanel(this.ed, () => this.lib.refresh(), (c) => void this.editComponentFootprint(c));
    this.sch.afterEdit = () => this.autoSync();
    this.ed.onComponentsDeleted = (cs) => removeSymbolsFor(this.ed.doc, cs);
    this.ed.afterEdit = () => this.pcbChanged();
    this.layersPanel = h('section', { class: 'panel layers' });
    this.drcPanel = h('div', { class: 'drc-panel hidden' });
    canvasWrap.append(this.drcPanel);

    root.append(
      this.topbar(),
      h(
        'div',
        { class: 'workspace' },
        this.toolbar(),
        h('aside', { class: 'left' }, h('div', { class: 'pcb-only fill' }, this.lib.el), h('div', { class: 'sch-only fill' }, this.symLib.el)),
        canvasWrap,
        h('aside', { class: 'right' }, h('div', { class: 'pcb-only' }, this.props.el, this.layersPanel), h('div', { class: 'sch-only' }, this.schProps.el)),
      ),
      this.statusbar(),
    );

    this.ed.on((w) => {
      if (w === 'tool') this.syncTool();
      if (w === 'doc') {
        this.syncDoc();
        this.syncSchEmpty();
        this.scheduleAutosave();
      }
      if (w === 'cursor' || w === 'view' || w === 'doc') this.syncStatus();
    });
    this.sch.on((w) => {
      if (w === 'tool') this.syncTool();
      if (w === 'cursor' || w === 'view') this.syncStatus();
    });
    document.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.ed.spaceDown = false;
        this.sch.spaceDown = false;
        canvas.style.cursor = this.ed.tool === 'select' ? 'default' : 'crosshair';
      }
      if (e.key === 'Shift') this.ed.shiftKey = this.sch.shiftKey = false;
    });
    window.addEventListener('beforeunload', (e) => {
      if (!isDesktop && this.ed.modified) e.preventDefault();
    });
    native?.onMenu((cmd) => this.command(cmd));
    native?.onOpenFile(async (f) => {
      if (await this.confirmDiscard()) this.loadText(f.text, f.name, f.path);
    });

    let startMode: Mode = 'pcb';
    try {
      if (localStorage.getItem('copperleaf.mode') === 'sch') startMode = 'sch';
    } catch {
      /* ignore */
    }
    this.setMode(startMode);
    this.syncTool();
    this.syncDoc();
    this.syncStatus();
    void this.startup();
  }

  // ------------------------------------------------------------ layout

  private iconBtn(icon: string, title: string, onclick: () => void, label?: string) {
    return h('button', { class: 'tb-btn', title, onclick, 'aria-label': title }, h('span', { html: ICONS[icon] }), label ? h('span', { class: 'tb-label' }, label) : null);
  }

  private topbar() {
    this.layerSel = h('select', { title: 'Active layer (1-6)', onchange: () => this.ed.setLayer(this.layerSel.value as DrawLayer) });
    this.gridSel = h(
      'select',
      { title: 'Grid', onchange: () => this.ed.edit(() => (this.ed.doc.settings.grid = +this.gridSel.value)) },
      ...GRIDS.map(([v, l]) => h('option', { value: String(v) }, l)),
    );
    this.widthSel = h('select', { title: 'Trace width', onchange: () => {
      this.ed.doc.settings.traceWidth = +this.widthSel.value;
      this.ed.changed(false);
    } });
    this.unitsSel = h(
      'select',
      { title: 'Units', onchange: () => this.ed.edit(() => (this.ed.doc.settings.units = this.unitsSel.value as Units)) },
      h('option', { value: 'mm' }, 'mm'),
      h('option', { value: 'in' }, 'inch / mil'),
    );
    return h(
      'header',
      { class: 'topbar' },
      h('div', { class: 'brand' }, h('span', { class: 'logo', html: ICONS.board }), h('span', {}, 'Copperleaf')),
      h('div', { class: 'tabs', role: 'tablist' }, this.tab('sch', 'Schematic'), this.tab('pcb', 'PCB')),
      h('div', { class: 'tb-group' }, this.iconBtn('new', 'New board (Ctrl+N)', () => this.command('new')), this.iconBtn('open', 'Open (Ctrl+O)', () => this.command('open')), this.iconBtn('save', 'Save (Ctrl+S)', () => this.command('save'))),
      h('div', { class: 'tb-group' }, this.iconBtn('undo', 'Undo (Ctrl+Z)', () => this.command('undo')), this.iconBtn('redo', 'Redo (Ctrl+Y)', () => this.command('redo'))),
      h('div', { class: 'tb-group' }, this.iconBtn('rotate', 'Rotate selection (R)', () => this.command('rotate')), this.iconBtn('flip', 'Flip / mirror (F)', () => this.command('flip')), this.iconBtn('trash', 'Delete (Del)', () => this.command('delete'))),
      h('label', { class: 'tb-field pcb-only' }, h('span', {}, 'Layer'), this.layerSel),
      h('label', { class: 'tb-field pcb-only' }, h('span', {}, 'Trace'), this.widthSel),
      h('label', { class: 'tb-field pcb-only' }, h('span', {}, 'Grid'), this.gridSel),
      h('label', { class: 'tb-field pcb-only' }, h('span', {}, 'Units'), this.unitsSel),
      h('button', { class: 'btn sch-only', onclick: () => this.setMode('pcb'), title: 'The PCB is kept in step with the schematic automatically' }, 'Go to PCB →'),
      h('div', { class: 'spacer' }),
      h('div', { class: 'tb-group' }, this.iconBtn('fit', 'Zoom to fit (Home)', () => this.command('zoomFit')), this.iconBtn('drc', 'Check design rules (DRC)', () => this.command('drc'), 'Check'), this.iconBtn('help', 'Help & shortcuts (F1)', () => this.command('help'))),
      h('button', { class: 'btn primary export-btn', onclick: () => this.command('export'), title: 'Export Gerber files for manufacturing' }, h('span', { html: ICONS.export }), 'Export'),
    );
  }

  private toolbar() {
    const bar = h('nav', { class: 'toolbar pcb-only' });
    const placeBtn = h('button', { class: 'tool-btn', title: 'Place a part (L): choose one from the Parts list, then click on the board', onclick: () => this.choosePart('pcb') }, h('span', { html: ICONS.place }), h('span', {}, 'Part'));
    this.toolBtns.set('place', placeBtn);
    bar.append(this.toolButton(TOOLS[0]), placeBtn, ...TOOLS.slice(1).map((t) => this.toolButton(t)));
    const sbar = h('nav', { class: 'toolbar sch-only' });
    const symBtn = h('button', { class: 'tool-btn', title: 'Place a symbol (A): choose one from the Symbols list, then click on the sheet', onclick: () => this.choosePart('sch') }, h('span', { html: ICONS.place }), h('span', {}, 'Symbol'));
    this.schToolBtns.set('place', symBtn);
    const sb = (t: (typeof SCH_TOOLS)[number]) => {
      const b = h('button', { class: 'tool-btn', title: t.tip, onclick: () => ((this.choosing = null), this.sch.setTool(t.id)) }, h('span', { html: ICONS[t.icon] }), h('span', {}, t.label));
      this.schToolBtns.set(t.id, b);
      return b;
    };
    const power = (name: string, label: string, key: string) =>
      h('button', { class: 'tool-btn', title: `Place a ${name} power port (${key})`, onclick: () => this.placePower(name) }, h('span', { html: ICONS[name === 'GND' ? 'gnd' : 'vcc'] }), h('span', {}, label));
    sbar.append(sb(SCH_TOOLS[0]), symBtn, ...SCH_TOOLS.slice(1).map(sb), power('GND', 'GND', 'G'), power('VCC', 'Power', 'V'));
    return h('div', { class: 'toolbars' }, bar, sbar);
  }

  private tab(m: Mode, label: string) {
    const b = h('button', { class: 'tab', role: 'tab', onclick: () => this.setMode(m) }, label);
    this.tabs.set(m, b);
    return b;
  }

  /** Friendly message on an empty schematic, offering to build one from the PCB. */
  private syncSchEmpty() {
    const empty = !this.ed.doc.schematic?.items.length;
    this.schEmpty.classList.toggle('hidden', !empty);
    if (!empty) return;
    const parts = this.ed.doc.items.filter((i) => i.type === 'component').length;
    this.schEmpty.replaceChildren(
      h('h2', {}, 'This schematic is empty'),
      parts
        ? h('div', {}, h('p', {}, `Your PCB has ${parts} part${parts > 1 ? 's' : ''}. Copperleaf can draw them here for you, with their connections shown as net labels.`), h('button', { class: 'btn primary', onclick: () => this.schematicFromPcb() }, 'Create schematic from PCB'))
        : h('span'),
      h('p', { class: 'muted' }, parts ? 'Or start fresh: pick a symbol from the list on the left (press A) and click to place it.' : 'Pick a symbol from the list on the left (press A) and click on the sheet to place it. Parts you draw here appear on the PCB automatically.'),
    );
  }

  setMode(m: Mode) {
    this.mode = m;
    this.syncSchEmpty();
    document.body.classList.toggle('mode-sch', m === 'sch');
    document.body.classList.toggle('mode-pcb', m === 'pcb');
    for (const [k, b] of this.tabs) {
      b.classList.toggle('active', k === m);
      b.setAttribute('aria-selected', String(k === m));
    }
    try {
      localStorage.setItem('copperleaf.mode', m);
    } catch {
      /* ignore */
    }
    requestAnimationFrame(() => {
      if (m === 'sch') {
        this.sch.resize();
        this.sch.requestRender();
        this.sch.canvas.focus();
      } else {
        this.ed.resize();
        this.ed.requestRender();
        this.ed.canvas.focus();
      }
      this.syncTool();
      this.syncStatus();
    });
  }

  private placePower(name: string) {
    const def = allSymbols().find((s) => s.power && s.name === name);
    if (def) this.sch.startPlacing(def);
  }

  /**
   * Part / Symbol button: re-arm the last part used, or (first time) highlight the
   * library so it's obvious where to choose one.
   */
  private choosePart(mode: Mode) {
    if (mode === 'pcb' && this.lastPart) return this.ed.startPlacing(this.lastPart);
    if (mode === 'sch' && this.lastSymbol) return this.sch.startPlacing(this.lastSymbol);
    if (mode === 'pcb') this.ed.setTool('select');
    else this.sch.setTool('select');
    this.choosing = mode;
    this.syncTool();
    (mode === 'pcb' ? this.lib : this.symLib).focusSearch();
  }

  private toolButton(t: (typeof TOOLS)[number]) {
    const b = h('button', { class: 'tool-btn', title: t.tip, onclick: () => ((this.choosing = null), this.ed.setTool(t.id)) }, h('span', { html: ICONS[t.id] }), h('span', {}, t.label));
    this.toolBtns.set(t.id, b);
    return b;
  }

  private statusbar() {
    const mk = (k: string, cls = '') => (this.status[k] = h('span', { class: cls }));
    return h('footer', { class: 'statusbar' }, mk('pos', 'mono'), mk('layer'), mk('zoom'), mk('hint', 'hint'), mk('file', 'file'));
  }

  // ------------------------------------------------------------ sync

  private syncToolHint() {
    const ed = this.ed;
    this.status.hint.textContent = ed.tool === 'place' && ed.placing ? `Placing ${ed.placing.fp.name}: ` + HINTS.place : HINTS[ed.tool];
  }

  private syncTool() {
    if (this.mode === 'sch') {
      const s = this.sch;
      const choosing = this.choosing === 'sch';
      for (const [t, b] of this.schToolBtns) b.classList.toggle('active', choosing ? t === 'place' : t === s.tool);
      this.symLib.el.classList.toggle('attention', choosing);
      if (s.tool !== 'place') this.symLib.clearSelection();
      if (choosing) {
        this.status.hint.textContent = 'Choose a symbol from the list on the left (type to search), then click on the sheet to place it · Esc to cancel';
        return;
      }
      this.status.hint.textContent = s.tool === 'place' && s.placing ? `Placing ${s.placing.def.name}: ` + SCH_HINTS.place : SCH_HINTS[s.tool];
      return;
    }
    const ed = this.ed;
    for (const [t, b] of this.toolBtns) b.classList.toggle('active', t === ed.tool);
    if (ed.tool !== 'place') this.lib.clearSelection();
    const choosing = this.choosing === 'pcb';
    this.lib.el.classList.toggle('attention', choosing);
    if (choosing) {
      this.toolBtns.forEach((b, t) => b.classList.toggle('active', t === 'place'));
      this.status.hint.textContent = 'Choose a part from the list on the left (type to search), then click on the board to place it · Esc to cancel';
      return;
    }
    this.layerSel.value = ed.layer;
    this.status.hint.textContent = ed.tool === 'place' && ed.placing ? `Placing ${ed.placing.fp.name}: ` + HINTS.place : HINTS[ed.tool];
    this.syncLayers();
    this.syncStatus();
  }

  private syncDoc() {
    const ed = this.ed;
    const d = ed.doc;
    const layers: DrawLayer[] = [...copperLayers(d), 'silkTop', 'silkBottom'];
    this.layerSel.replaceChildren(...layers.map((l, i) => h('option', { value: l }, `${i + 1}  ${LAYER_NAMES[l]}`)));
    if (!layers.includes(ed.layer)) ed.layer = 'top';
    this.layerSel.value = ed.layer;
    this.gridSel.value = String(d.settings.grid);
    if (this.gridSel.value !== String(d.settings.grid)) {
      this.gridSel.append(h('option', { value: String(d.settings.grid) }, fmtLen(d.settings.grid, d.settings.units)));
      this.gridSel.value = String(d.settings.grid);
    }
    const widths = [...new Set([...WIDTHS, d.settings.traceWidth])].sort((a, b) => a - b);
    this.widthSel.replaceChildren(...widths.map((w) => h('option', { value: String(w) }, fmtLen(w, d.settings.units))));
    this.widthSel.value = String(d.settings.traceWidth);
    this.unitsSel.value = d.settings.units;
    const title = `${ed.fileName}${ed.modified ? ' •' : ''} — Copperleaf PCB`;
    document.title = title;
    native?.setTitle(title);
    native?.setDirty(ed.modified);
    this.status.file.textContent = ed.fileName + (ed.modified ? ' (modified)' : '');
    this.syncLayers();
  }

  private syncLayers() {
    const ed = this.ed;
    const rows: [string, string][] = [...copperLayers(ed.doc).map((l): [string, string] => [l, LAYER_NAMES[l]]), ['silkTop', LAYER_NAMES.silkTop], ['silkBottom', LAYER_NAMES.silkBottom], ['outline', 'Board outline'], ['drill', 'Drill holes'], ['padNumbers', 'Pin numbers']];
    this.layersPanel.replaceChildren(
      h('div', { class: 'panel-title' }, 'Layers'),
      ...rows.map(([k, label]) => {
        const cb = h('input', {
          type: 'checkbox',
          checked: ed.visible[k] !== false,
          onchange: () => {
            ed.visible[k] = cb.checked;
            ed.requestRender();
          },
        });
        const selectable = k !== 'outline' && k !== 'drill' && k !== 'padNumbers';
        return h(
          'div',
          { class: 'layer-row' + (ed.layer === k ? ' active' : '') },
          cb,
          h('span', { class: 'swatch', style: `background:${COLORS[k] ?? (k === 'drill' ? '#777' : '#aaa')}` }),
          h('button', { class: 'layer-name', disabled: !selectable, title: selectable ? 'Make this the active layer' : '', onclick: () => selectable && ed.setLayer(k as DrawLayer) }, label),
        );
      }),
    );
  }

  private syncStatus() {
    const ed = this.ed;
    const u = ed.doc.settings.units;
    if (this.mode === 'sch') {
      const p = this.sch.snapped;
      this.status.pos.textContent = `X ${fmtLen(p.x, u, false)}  Y ${fmtLen(p.y, u, false)} ${u === 'in' ? 'mil' : 'mm'}`;
      this.status.layer.textContent = 'Schematic';
      this.status.layer.style.color = '';
      this.status.zoom.textContent = `${Math.round((this.sch.view.scale / 4) * 100)}%`;
      return;
    }
    const info = ed.tool === 'select' || ed.tool === 'trace' ? ed.padInfo() : '';
    if (info) this.status.hint.textContent = info;
    else if (this.status.hint.textContent && !this.status.hint.textContent.includes('·')) this.syncToolHint();
    const p = ed.snapped;
    this.status.pos.textContent = `X ${fmtLen(p.x, u, false)}  Y ${fmtLen(p.y, u, false)} ${u === 'in' ? 'mil' : 'mm'}`;
    this.status.layer.textContent = LAYER_NAMES[ed.layer];
    this.status.layer.style.color = COLORS[ed.layer];
    this.status.zoom.textContent = `${Math.round((ed.view.scale / 4) * 100)}%`;
  }

  // ------------------------------------------------------------ keyboard

  private onKey(e: KeyboardEvent) {
    if (modalOpen()) return;
    const t = e.target as HTMLElement;
    const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
    const mod = e.ctrlKey || e.metaKey;
    const ed = this.ed;
    if (e.key === 'Escape') {
      closeMenu();
      if (typing) (t as HTMLElement).blur();
      if (this.choosing) {
        this.choosing = null;
        this.syncTool();
        if (typing) return;
      }
      if (this.mode === 'sch') this.sch.cancel();
      else ed.cancelTool();
      return;
    }
    if (typing) return;
    if (e.key === 'Shift') ed.shiftKey = this.sch.shiftKey = true;
    if (mod) {
      // In the desktop app these come through the native menu instead.
      if (isDesktop) return;
      const k = e.key.toLowerCase();
      const map: Record<string, string> = { z: e.shiftKey ? 'redo' : 'undo', y: 'redo', s: e.shiftKey ? 'saveAs' : 'save', o: 'open', n: 'new', c: 'copy', x: 'cut', v: 'paste', d: 'duplicate', a: 'selectAll', e: 'export', p: 'print' };
      if (map[k]) {
        e.preventDefault();
        this.command(map[k]);
      }
      return;
    }
    const k = e.key;
    if (this.mode === 'sch') {
      if (this.schKey(e)) e.preventDefault();
      return;
    }
    let handled = true;
    switch (k) {
      case ' ':
        ed.spaceDown = true;
        ed.canvas.style.cursor = 'grab';
        break;
      case 'Delete':
      case 'Backspace':
        if (!ed.undoLastPoint()) ed.deleteSelection();
        break;
      case 'Enter':
        if (ed.drawing) ed.finishDrawing();
        break;
      case 'Tab':
        ed.switchLayerWithVia();
        break;
      case 'Home':
        ed.zoomFit();
        break;
      case '+':
      case '=':
        ed.zoomAt(1.25);
        break;
      case '-':
      case '_':
        ed.zoomAt(0.8);
        break;
      case 'F1':
        this.command('help');
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        const g = ed.doc.settings.grid || 0.1;
        const step = e.altKey ? g / 4 : g;
        if (ed.selection.size) ed.nudge(k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, k === 'ArrowUp' ? step : k === 'ArrowDown' ? -step : 0);
        else {
          const d = 60 / ed.view.scale;
          ed.view.cx += k === 'ArrowLeft' ? -d : k === 'ArrowRight' ? d : 0;
          ed.view.cy += k === 'ArrowUp' ? d : k === 'ArrowDown' ? -d : 0;
          ed.requestRender();
        }
        break;
      }
      default:
        handled = this.letterKey(k);
    }
    if (handled) e.preventDefault();
  }

  private schKey(e: KeyboardEvent): boolean {
    const s = this.sch;
    const k = e.key;
    switch (k) {
      case ' ':
        s.spaceDown = true;
        s.canvas.style.cursor = 'grab';
        return true;
      case 'Delete':
      case 'Backspace':
        if (!s.undoLastPoint()) s.deleteSelection();
        return true;
      case 'Enter':
        if (s.drawing) s.finishWire();
        return true;
      case 'Home':
        s.zoomFit();
        return true;
      case '+':
      case '=':
        s.zoomAt(1.25);
        return true;
      case '-':
      case '_':
        s.zoomAt(0.8);
        return true;
      case 'F1':
        this.command('help');
        return true;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        const g = s.grid;
        if (s.selection.size) s.nudge(k === 'ArrowLeft' ? -g : k === 'ArrowRight' ? g : 0, k === 'ArrowUp' ? g : k === 'ArrowDown' ? -g : 0);
        return true;
      }
    }
    switch (k.toLowerCase()) {
      case 's':
        s.setTool('select');
        return true;
      case 'w':
        s.setTool('wire');
        return true;
      case 'n':
      case 'l':
        s.setTool('label');
        return true;
      case 't':
        s.setTool('text');
        return true;
      case 'a':
        this.choosePart('sch');
        return true;
      case 'g':
        this.placePower('GND');
        return true;
      case 'v':
        this.placePower('VCC');
        return true;
      case 'r':
        s.rotate(k === 'R' ? -90 : 90);
        return true;
      case 'f':
      case 'x':
        s.mirror();
        return true;
    }
    return false;
  }

  private letterKey(k: string): boolean {
    const ed = this.ed;
    const lower = k.toLowerCase();
    if (/^[1-6]$/.test(k)) {
      const layers: DrawLayer[] = [...copperLayers(ed.doc), 'silkTop', 'silkBottom'];
      const l = layers[+k - 1];
      if (l) ed.setLayer(l);
      return true;
    }
    switch (lower) {
      case 'r':
        ed.rotateSelection(k === 'R' ? -90 : 90);
        return true;
      case 'f':
        ed.flipSelection();
        return true;
      case 'l':
        this.choosePart('pcb');
        return true;
      case 'w': {
        // cycle trace width
        const s = ed.doc.settings;
        const i = WIDTHS.findIndex((w) => w > s.traceWidth + 1e-9);
        s.traceWidth = WIDTHS[i < 0 ? 0 : i];
        ed.changed(false);
        toast(`Trace width ${fmtLen(s.traceWidth, s.units)}`);
        return true;
      }
    }
    const tool = TOOLS.find((t) => t.key.toLowerCase() === lower);
    if (tool) {
      ed.setTool(tool.id);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ commands

  command(cmd: string) {
    const ed = this.ed;
    const active = document.activeElement;
    const typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
    // Let text fields handle clipboard/undo when focused.
    if (typing && ['undo', 'redo', 'copy', 'cut', 'paste', 'selectAll'].includes(cmd)) {
      document.execCommand(cmd === 'selectAll' ? 'selectAll' : cmd);
      return;
    }
    const sch = this.mode === 'sch' ? this.sch : null;
    if (sch) {
      const map: Record<string, () => void> = {
        copy: () => sch.copy(),
        cut: () => sch.cut(),
        paste: () => sch.paste(),
        duplicate: () => sch.duplicate(),
        delete: () => sch.deleteSelection(),
        selectAll: () => sch.selectAll(),
        rotate: () => sch.rotate(90),
        flip: () => sch.mirror(),
        zoomFit: () => sch.zoomFit(),
        zoomIn: () => sch.zoomAt(1.25),
        zoomOut: () => sch.zoomAt(0.8),
        drc: () => this.erc(),
      };
      if (map[cmd]) return map[cmd]();
      if (cmd.startsWith('tool:')) {
        const t = cmd.slice(5);
        if (['select', 'wire', 'label', 'text'].includes(t)) return sch.setTool(t as SchTool);
        this.setMode('pcb');
      }
    }
    if (cmd.startsWith('edit-symbol:')) {
      const s = this.sch.item(cmd.slice(12));
      if (s?.type === 'symbol') void this.newSymbol(s.def, s.id);
      return;
    }
    switch (cmd) {
      case 'mode-sch':
        return this.setMode('sch');
      case 'mode-pcb':
        return this.setMode('pcb');
      case 'update-pcb':
        return this.updatePcb();
      case 'annotate':
        return this.annotate();
      case 'export-netlist':
        return void this.exportNetlist();
      case 'new':
        return void this.newBoard();
      case 'open':
        return void this.open();
      case 'open-recent':
        return void this.openRecent();
      case 'save':
        return void this.save(false);
      case 'saveAs':
        return void this.save(true);
      case 'undo':
        return ed.undo();
      case 'redo':
        return ed.redo();
      case 'copy':
        return ed.copy();
      case 'cut':
        return ed.cut();
      case 'paste':
        return ed.paste();
      case 'duplicate':
        return ed.duplicate();
      case 'delete':
        return ed.deleteSelection();
      case 'selectAll':
        return ed.selectAll();
      case 'rotate':
        return ed.rotateSelection(90);
      case 'flip':
        return ed.flipSelection();
      case 'zoomFit':
        return ed.zoomFit();
      case 'zoomIn':
        return ed.zoomAt(1.25);
      case 'zoomOut':
        return ed.zoomAt(0.8);
      case 'drc':
        return this.drc();
      case 'export':
        return void this.exportDialog();
      case 'export-gerber':
        return void this.exportGerber();
      case 'export-bom':
        return void this.exportText(`${this.baseName()}-bom.csv`, bomCsv(ed.doc), 'CSV', 'csv');
      case 'export-pnp':
        return void this.exportText(`${this.baseName()}-pick-and-place.csv`, pickPlaceCsv(ed.doc), 'CSV', 'csv');
      case 'export-svg':
        return void this.exportSvgDialog();
      case 'export-sch-svg':
        return void this.exportText(`${this.baseName()}-schematic.svg`, schematicSvg(this.sch.sch), 'SVG image', 'svg');
      case 'preview':
        return void showPreview(exportGerbers(ed.doc), () => void this.exportGerber());
      case 'print':
        return void this.printDialog();
      case 'new-footprint':
        return void this.newFootprint(null);
      case 'edit-footprint': {
        const fp = this.lib.current();
        if (!fp) return toast('Pick a part in the Parts list first, then click "Edit part…"');
        return void this.newFootprint(fp);
      }
      case 'new-symbol':
        return void this.newSymbol(null);
      case 'edit-library-symbol': {
        const d = this.symLib.current();
        if (!d) return toast('Pick a symbol in the Symbols list first, then click "Edit symbol…"');
        return void this.newSymbol(d);
      }
      case 'import-kicad':
      case 'import-footprints':
      case 'import-symbols':
        return void this.importLibraries();
      case 'import-schematic':
        return void this.importDesign();
      case 'help':
        return void this.help();
      case 'about':
        return void this.about();
      case 'manual':
        return void showManual();
      default:
        if (cmd.startsWith('tool:')) ed.setTool(cmd.slice(5) as Tool);
    }
  }

  private baseName() {
    return (this.ed.doc.board.name || this.ed.fileName.replace(/\.clpcb$/i, '') || 'board').replace(/[^\w.-]+/g, '_');
  }

  private async confirmDiscard(): Promise<boolean> {
    if (!this.ed.modified) return true;
    const r = await modal('Unsaved changes', h('p', {}, `Save changes to ${this.ed.fileName}?`), [
      { label: 'Cancel', value: 'cancel' },
      { label: "Don't save", value: 'discard', danger: true },
      { label: 'Save', value: 'save', primary: true },
    ]);
    if (r === 'save') return this.save(false);
    return r === 'discard';
  }

  private async newBoard() {
    if (!(await this.confirmDiscard())) return;
    this.ed.setDoc(newDoc());
    this.clearAutosave();
  }

  async open() {
    if (!(await this.confirmDiscard())) return;
    const [f] = await openFiles([...FILE_FILTER, { name: 'All files', extensions: ['*'] }]);
    if (f) this.loadText(f.text, f.name, f.path);
  }

  private rememberRecent(name: string, path?: string) {
    if (!path || !isDesktop) return;
    try {
      const list: { name: string; path: string }[] = JSON.parse(localStorage.getItem('copperleaf.recent') ?? '[]');
      const next = [{ name, path }, ...list.filter((r) => r.path !== path)].slice(0, 12);
      localStorage.setItem('copperleaf.recent', JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  private async openRecent() {
    let list: { name: string; path: string }[] = [];
    try {
      list = JSON.parse(localStorage.getItem('copperleaf.recent') ?? '[]');
    } catch {
      /* ignore */
    }
    if (!isDesktop || !list.length) {
      toast(isDesktop ? 'No recent files yet' : 'Recent files are available in the desktop app');
      return;
    }
    let chosen: { name: string; path: string } | null = null;
    let close = () => {};
    const body = h('div', { class: 'recent' }, ...list.map((r) => h('button', { class: 'drc-item', title: r.path, onclick: () => ((chosen = r), close()) }, h('b', {}, r.name), h('div', { class: 'muted' }, r.path))));
    const p = modal('Open recent', body, [{ label: 'Cancel', value: 'cancel' }]);
    close = () => document.querySelector('.backdrop')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await p;
    if (!chosen || !(await this.confirmDiscard())) return;
    const f = await native!.readPath((chosen as { path: string }).path);
    if (f) this.loadText(f.text, f.name, f.path);
    else toast('That file has been moved or deleted');
  }

  loadText(text: string, name: string, path?: string) {
    try {
      const doc = parseDoc(text);
      this.ed.setDoc(doc, name, path);
      this.rememberRecent(name, path);
      this.clearAutosave();
      toast(`Opened ${name}`);
    } catch (e) {
      void alertBox('Could not open file', `${name}: ${(e as Error).message}`);
    }
  }

  async save(as: boolean): Promise<boolean> {
    const ed = this.ed;
    const name = ed.fileName.endsWith('.clpcb') ? ed.fileName : ed.fileName + '.clpcb';
    const res = await saveFile(name, JSON.stringify(ed.doc, null, 1), FILE_FILTER, as ? undefined : ed.filePath);
    if (!res) return false;
    ed.fileName = res.name;
    ed.filePath = res.path;
    this.rememberRecent(res.name, res.path);
    if (ed.doc.board.name === 'Untitled') ed.doc.board.name = res.name.replace(/\.clpcb$/i, '');
    ed.modified = false;
    this.clearAutosave();
    this.syncDoc();
    toast(`Saved ${res.name}`);
    return true;
  }

  private async exportText(name: string, text: string, kind: string, ext: string) {
    const r = await saveFile(name, text, [{ name: kind, extensions: [ext] }]);
    if (r) toast(`Exported ${r.name}`);
  }

  private async exportGerber() {
    const ed = this.ed;
    const issues = runDrc(ed.doc);
    if (issues.length) {
      const go = await confirm('Design rule problems', `The design rule check found ${issues.length} problem(s). Export anyway? (Click "Check" in the toolbar to see them.)`, 'Export anyway');
      if (!go) {
        this.drc();
        return;
      }
    }
    const zip = gerberZip(ed.doc);
    const r = await saveFile(`${this.baseName()}-gerbers.zip`, zip, [{ name: 'ZIP archive', extensions: ['zip'] }]);
    if (r) toast(`Exported ${r.name} — upload this zip to your PCB manufacturer`);
  }

  private async exportDialog() {
    const card = (title: string, desc: string, cmd: string, primary = false) =>
      h('button', { class: 'export-card' + (primary ? ' primary' : ''), onclick: () => (closeModal(), this.command(cmd)) }, h('strong', {}, title), h('span', {}, desc));
    let closeModal = () => {};
    const body = h(
      'div',
      { class: 'export-grid' },
      card('Gerber + drill files (.zip)', 'Everything a PCB manufacturer needs: copper, solder mask, silkscreen, paste, outline and Excellon drill files. Works with JLCPCB, PCBWay, OSH Park, Aisler, Eurocircuits and others.', 'export-gerber', true),
      card('Preview manufacturing files', 'See a realistic picture of the board drawn from the Gerber files before you order.', 'preview'),
      card('Print…', 'Print the PCB at exact 1:1 scale (e.g. for toner transfer) or the schematic.', 'print'),
      card('Bill of materials (.csv)', 'Parts list grouped by value and footprint.', 'export-bom'),
      card('Pick & place (.csv)', 'Component positions for automated assembly.', 'export-pnp'),
      card('PCB drawing (SVG, 1:1)', 'Scale drawing for documentation or toner transfer.', 'export-svg'),
      card('Schematic drawing (SVG)', 'The schematic as a vector drawing for documentation.', 'export-sch-svg'),
      card('Netlist', 'Connections list from the schematic, readable by KiCad and other tools.', 'export-netlist'),
      h(
        'div',
        { class: 'fab-links' },
        h('span', { class: 'muted' }, 'Upload your Gerber zip to any PCB maker, for example: '),
        ...[
          ['JLCPCB', 'https://cart.jlcpcb.com/quote'],
          ['PCBWay', 'https://www.pcbway.com/orderonline.aspx'],
          ['OSH Park', 'https://oshpark.com/'],
          ['Aisler', 'https://aisler.net/'],
          ['Eurocircuits', 'https://www.eurocircuits.com/'],
        ].map(([n, u]) => h('a', { href: '#', onclick: (e: Event) => (e.preventDefault(), openExternal(u)) }, n)),
      ),
    );
    const p = modal('Export', body, [{ label: 'Close', value: 'close' }], { wide: true });
    closeModal = () => document.querySelector('.backdrop')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await p;
  }

  private async printDialog() {
    const ed = this.ed;
    const what = h('select', {}, h('option', { value: 'sch', selected: this.mode === 'sch' }, 'Schematic (fit to page)'), h('option', { value: 'pcb', selected: this.mode === 'pcb' }, 'PCB at 1:1 scale'));
    const opts = [...copperLayers(ed.doc), 'silkTop', 'silkBottom', 'outline', 'drill'];
    const checks = new Map<string, HTMLInputElement>();
    const pcbBox = h('div', { class: 'form' }, ...opts.map((l) => {
      const cb = h('input', { type: 'checkbox', checked: l === 'top' || l === 'silkTop' || l === 'outline' || l === 'drill' });
      checks.set(l, cb);
      return h('label', { class: 'prop-check' }, cb, h('span', {}, LAYER_NAMES[l]));
    }));
    const mirror = h('input', { type: 'checkbox' });
    const bw = h('input', { type: 'checkbox', checked: true });
    pcbBox.append(h('label', { class: 'prop-check' }, mirror, h('span', {}, 'Mirror (toner transfer of the top layer)')), h('label', { class: 'prop-check' }, bw, h('span', {}, 'Black & white')), h('p', { class: 'muted' }, 'Set the printer to 100% / "Actual size" so 1 mm on paper is 1 mm on the board.'));
    const sync = () => (pcbBox.style.display = what.value === 'pcb' ? '' : 'none');
    what.addEventListener('change', sync);
    sync();
    const r = await modal('Print', h('div', { class: 'form' }, h('label', { class: 'prop-row' }, h('span', {}, 'Print'), what), pcbBox), [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Print…', value: 'ok', primary: true },
    ]);
    if (r !== 'ok') return;
    if (what.value === 'sch') printSvg(schematicSvg(this.sch.sch, { monochrome: false }), this.sch.sch.title || 'Schematic', true, true);
    else printSvg(boardSvg(ed.doc, { layers: opts.filter((l) => checks.get(l)!.checked), mirror: mirror.checked, blackAndWhite: bw.checked }), ed.doc.board.name, false);
  }

  private async exportSvgDialog() {
    const ed = this.ed;
    const opts = [...copperLayers(ed.doc), 'silkTop', 'silkBottom', 'outline', 'drill'];
    const checks = new Map<string, HTMLInputElement>();
    const body = h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted' }, 'Pick the layers to include. The SVG is drawn at exact 1:1 scale in millimetres.'),
      ...opts.map((l) => {
        const cb = h('input', { type: 'checkbox', checked: l !== 'silkBottom' && l !== 'in1' && l !== 'in2' });
        checks.set(l, cb);
        return h('label', { class: 'prop-check' }, cb, h('span', {}, LAYER_NAMES[l]));
      }),
    );
    const mirror = h('input', { type: 'checkbox' });
    const bw = h('input', { type: 'checkbox' });
    body.append(h('label', { class: 'prop-check' }, mirror, h('span', {}, 'Mirror (for toner transfer of the top layer)')), h('label', { class: 'prop-check' }, bw, h('span', {}, 'Black & white')));
    const r = await modal('Export SVG', body, [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Export', value: 'ok', primary: true },
    ]);
    if (r !== 'ok') return;
    const svg = boardSvg(ed.doc, { layers: opts.filter((l) => checks.get(l)!.checked), mirror: mirror.checked, blackAndWhite: bw.checked });
    await this.exportText(`${this.baseName()}.svg`, svg, 'SVG image', 'svg');
  }

  // ------------------------------------------------------------ schematic workflow

  private annotate() {
    let n = 0;
    this.sch.edit(() => (n = annotate(this.sch.sch)));
    toast(n ? `Numbered ${n} part${n > 1 ? 's' : ''}` : 'All parts are already numbered');
  }

  private erc() {
    const issues = runErc(this.sch.sch, (name) => !!findFootprint(name));
    this.sch.erc = issues;
    this.sch.requestRender();
    const panel = this.drcPanel;
    panel.classList.remove('hidden');
    panel.replaceChildren(
      h('div', { class: 'drc-head' }, h('strong', {}, issues.length ? `${issues.length} schematic issue${issues.length > 1 ? 's' : ''}` : '✓ No schematic problems found'), h('button', { class: 'icon-btn', title: 'Close', html: '&times;', onclick: () => {
        panel.classList.add('hidden');
        this.sch.erc = [];
        this.sch.requestRender();
      } })),
      h('div', { class: 'drc-list' }, ...issues.map((x) => h('button', { class: 'drc-item ' + x.severity, onclick: () => {
        this.sch.view.cx = x.at.x;
        this.sch.view.cy = x.at.y;
        this.sch.view.scale = Math.max(this.sch.view.scale, 12);
        this.sch.requestRender();
      } }, (x.severity === 'error' ? '⛔ ' : '⚠️ ') + x.message))),
    );
  }

  /** Runs inside every PCB edit: copy part changes back to the schematic, and give new parts a symbol. */
  private pcbChanged() {
    const doc = this.ed.doc;
    syncBack(doc);
    const sch = doc.schematic;
    // Only once the design has a schematic: PCB-only boards are left alone.
    if (!sch || sch.autoSync === false || !sch.items.some((i) => i.type === 'symbol' && !i.def.power)) return;
    const made = mirrorPcbToSchematic(doc, allSymbols(), { connections: false });
    if (made.length) setTimeout(() => toast(`Added ${made.join(', ')} to the schematic`), 0);
  }

  /** Build schematic symbols (and net labels for the copper connections) for PCB parts. */
  private schematicFromPcb() {
    const doc = this.ed.doc;
    if (!doc.items.some((i) => i.type === 'component')) {
      toast('Place some parts on the PCB first');
      return;
    }
    let made: string[] = [];
    let conflicts: string[] = [];
    this.ed.edit(() => {
      made = mirrorPcbToSchematic(doc, allSymbols(), { connections: false });
      conflicts = labelCopperConnections(doc).conflicts;
      applyNetlist(doc, buildNetlist(doc.schematic!), findFootprint, { remove: true });
    });
    this.setMode('sch');
    requestAnimationFrame(() => this.sch.zoomFit());
    toast(made.length ? `Created ${made.length} symbol(s) from the PCB — tidy them up and draw wires as you like` : 'Every PCB part already has a symbol');
    if (conflicts.length) void alertBox('Check these connections', h('ul', {}, ...conflicts.map((c) => h('li', {}, c))));
  }

  /** Copy traces drawn on the PCB into the schematic as net labels. */
  private pcbConnectionsToSchematic() {
    let r = { added: 0, conflicts: [] as string[] };
    this.sch.edit(() => (r = labelCopperConnections(this.ed.doc)));
    toast(r.added ? `Added ${r.added} net label(s) for connections made on the PCB` : 'The schematic already has every connection made on the PCB');
    if (r.conflicts.length) void alertBox('Possible short circuits', h('ul', {}, ...r.conflicts.map((c) => h('li', {}, c))));
  }

  /** Keep the PCB in step with the schematic (runs inside each schematic edit). */
  private autoSync() {
    const sch = this.ed.doc.schematic;
    if (!sch || sch.autoSync === false) return;
    if (!sch.items.some((i) => i.type === 'symbol' && !i.def.power)) return;
    annotate(sch);
    const r = applyNetlist(this.ed.doc, buildNetlist(sch), findFootprint, { remove: true });
    if (r.added.length || r.removed.length) {
      const parts = [r.added.length ? `added ${r.added.join(', ')}` : '', r.removed.length ? `removed ${r.removed.join(', ')}` : ''].filter(Boolean);
      setTimeout(() => toast(`PCB updated: ${parts.join('; ')}`), 0);
    }
  }

  updatePcb() {
    const sch = this.sch.sch;
    if (!sch.items.some((i) => i.type === 'symbol' && !i.def.power)) {
      void alertBox('Nothing to send', 'Place some symbols and wire them up in the Schematic tab first.');
      return;
    }
    const unnumbered = sch.items.some((i) => i.type === 'symbol' && !i.def.power && /\?$/.test(i.ref));
    if (unnumbered) this.sch.edit(() => annotate(this.sch.sch));
    const net = buildNetlist(sch);
    let report!: ReturnType<typeof applyNetlist>;
    this.ed.edit(() => {
      report = applyNetlist(this.ed.doc, net, findFootprint, { remove: sch.autoSync !== false });
    });
    this.setMode('pcb');
    if (report.added.length) requestAnimationFrame(() => this.ed.zoomFit());
    const body = h(
      'div',
      { class: 'help' },
      h('p', {}, `${net.parts.length} parts and ${net.nets.length} nets sent to the PCB.`),
      report.added.length ? h('p', {}, h('b', {}, `Added ${report.added.length}: `), report.added.join(', '), h('br'), h('span', { class: 'muted' }, 'New parts are placed to the right of the board — drag them onto it.')) : null,
      report.updated.length ? h('p', {}, h('b', {}, `Updated: `), report.updated.join(', ')) : null,
      report.removed.length ? h('p', {}, h('b', {}, `Removed (deleted from the schematic): `), report.removed.join(', ')) : null,
      report.notInSchematic.length ? h('p', {}, h('b', {}, 'On the PCB but not in the schematic: '), report.notInSchematic.join(', ')) : null,
      report.warnings.length ? h('div', {}, h('b', {}, 'Warnings'), h('ul', {}, ...report.warnings.map((w) => h('li', {}, w)))) : null,
      h('p', { class: 'muted' }, 'Yellow lines (the ratsnest) show connections still to route. Click "Check" to see unrouted nets.'),
    );
    void modal('PCB updated', body);
  }

  private async exportNetlist() {
    const net = buildNetlist(this.sch.sch);
    await this.exportText(`${this.baseName()}.net`, exportKicadNet(net, this.sch.sch.title || this.ed.doc.board.name), 'KiCad netlist', 'net');
    void netlistText;
  }

  private async importLibraries() {
    const r = await importLibraries();
    this.lib.refresh();
    this.symLib.refresh();
    if (r.footprints.length || r.symbols.length) toast(`Imported ${r.footprints.length} footprint(s) and ${r.symbols.length} symbol(s)`);
    if (r.errors.length) void alertBox('Some files could not be imported', h('ul', {}, ...r.errors.map((e) => h('li', {}, e))));
  }

  private async importDesign() {
    let d: DesignImport | null;
    try {
      d = await importDesign();
    } catch (e) {
      void alertBox('Could not import', (e as Error).message);
      return;
    }
    if (!d) return;
    if (d.kind === 'schematic') {
      if (this.sch.sch.items.length && !(await confirm('Replace schematic?', 'Importing replaces the current schematic. Continue?', 'Replace', true))) return;
      if (d.footprints.length) addUserParts(d.footprints);
      const sch = d.schematic;
      this.sch.edit(() => {
        // give imported items ids from this document
        for (const it of sch.items) it.id = 'i' + this.ed.doc.nextId++;
        this.ed.doc.schematic = sch;
      });
      this.lib.refresh();
      this.setMode('sch');
      requestAnimationFrame(() => this.sch.zoomFit());
    } else {
      let report!: ReturnType<typeof applyNetlist>;
      this.ed.edit(() => (report = applyNetlist(this.ed.doc, (d as Extract<DesignImport, { kind: 'netlist' }>).netlist, findFootprint)));
      d.warnings.push(...report.warnings);
      this.setMode('pcb');
      requestAnimationFrame(() => this.ed.zoomFit());
    }
    const sym = d.kind === 'schematic' ? d.schematic.items.filter((i) => i.type === 'symbol').length : d.netlist.parts.length;
    await modal('Import finished', h('div', { class: 'help' }, h('p', {}, `${d.name}: ${sym} parts imported${d.kind === 'netlist' ? ' and placed beside the board' : ''}.`), d.warnings.length ? h('div', {}, h('b', {}, 'Please check'), h('ul', {}, ...d.warnings.slice(0, 60).map((w) => h('li', {}, w)))) : h('p', {}, 'No problems found.')));
  }

  private async newFootprint(base: Footprint | null): Promise<Footprint | null> {
    const fp = await editFootprint(base, allParts().map((f) => f.name));
    if (!fp) return null;
    addUserParts([fp]);
    this.lib.refresh();
    toast(`Saved "${fp.name}" to My parts`);
    return fp;
  }

  private async editComponentFootprint(c: Component) {
    const base: Footprint = { name: c.footprint, category: 'Imported', prefix: c.ref.replace(/\d+$/, '') || 'U', description: 'Edited footprint', pads: JSON.parse(JSON.stringify(c.pads.map(({ net: _n, fill: _f, ...p }) => p))), graphics: JSON.parse(JSON.stringify(c.graphics)), refPos: { ...c.refPos } };
    const lib = findFootprint(c.footprint);
    if (lib) base.category = lib.category;
    const fp = await this.newFootprint(base);
    if (!fp) return;
    if (await confirm('Use the new footprint?', `Replace ${c.ref}'s footprint with "${fp.name}"? Pad nets and position are kept.`, 'Replace')) {
      this.ed.updateItem<Component>(c.id, (o) => {
        backAnnotate(this.ed.doc, { ...o, footprint: fp.name }, o.ref);
        const nets = new Map(o.pads.map((p) => [p.num, p.net]));
        o.footprint = fp.name;
        o.pads = JSON.parse(JSON.stringify(fp.pads));
        for (const p of o.pads) if (nets.get(p.num)) p.net = nets.get(p.num);
        o.graphics = JSON.parse(JSON.stringify(fp.graphics));
      });
    }
  }

  private async newSymbol(base: SymbolDef | null, instanceId?: string) {
    const def = await editSymbol(base, allParts().map((f) => f.name), (name) => findFootprint(name)?.pads.map((p) => p.num) ?? [], allSymbols().map((s) => s.name));
    if (!def) return;
    addUserSymbols([def]);
    this.symLib.refresh();
    toast(`Saved "${def.name}" to My symbols`);
    if (instanceId && (await confirm('Update the schematic?', 'Use the edited symbol for this part on the sheet?', 'Update'))) {
      this.sch.update<SchSymbol>(instanceId, (o) => {
        o.def = JSON.parse(JSON.stringify(def));
        if (def.footprint) o.footprint = def.footprint;
      });
    }
  }

  private editSymbol(s: SchSymbol) {
    this.command('edit-symbol:' + s.id);
  }

  private showOnPcb(ref: string) {
    const c = this.ed.doc.items.find((i) => i.type === 'component' && i.ref === ref);
    this.setMode('pcb');
    if (!c) {
      toast(`${ref} is not on the PCB — check that it has a footprint`);
      return;
    }
    this.ed.select([c.id]);
    requestAnimationFrame(() => this.ed.zoomToBox(this.ed.selectionBoxOfIds([c.id]), 1.5));
  }

  private drc() {
    const ed = this.ed;
    const v = runDrc(ed.doc);
    ed.violations = v;
    ed.requestRender();
    const panel = this.drcPanel;
    panel.classList.remove('hidden');
    panel.replaceChildren(
      h('div', { class: 'drc-head' }, h('strong', {}, v.length ? `${v.length} design rule problem${v.length > 1 ? 's' : ''}` : '✓ No design rule problems found'), h('button', { class: 'icon-btn', title: 'Close', html: '&times;', onclick: () => {
        panel.classList.add('hidden');
        ed.violations = [];
        ed.requestRender();
      } })),
      h(
        'div',
        { class: 'drc-list' },
        ...v.map((x) =>
          h('button', { class: 'drc-item', onclick: () => {
            ed.view.cx = x.x;
            ed.view.cy = x.y;
            ed.view.scale = Math.max(ed.view.scale, 30);
            ed.select(x.ids.filter((id) => ed.getItem(id)));
            ed.requestRender();
          } }, x.message),
        ),
      ),
    );
  }

  private async help() {
    const keys: [string, string][] = [
      ['S / Esc', 'Select tool / cancel'],
      ['L', 'Search parts'],
      ['T', 'Trace tool'],
      ['V', 'Via tool'],
      ['P', 'Pad tool'],
      ['X', 'Text tool'],
      ['G', 'Copper fill tool'],
      ['O', 'Board outline tool'],
      ['K', 'Board cut-out tool'],
      ['M', 'Measure'],
      ['R / Shift+R', 'Rotate 90° / -90°'],
      ['F', 'Flip to the other side'],
      ['Tab', 'While routing: add a via and switch layer'],
      ['W', 'Cycle trace width'],
      ['1 – 6', 'Choose the active layer'],
      ['Arrows', 'Nudge selection by one grid step (Alt = finer)'],
      ['Del', 'Delete selection'],
      ['Ctrl+C / X / V / D', 'Copy / cut / paste / duplicate'],
      ['Ctrl+Z / Ctrl+Y', 'Undo / redo'],
      ['Home, + / -', 'Zoom to fit, zoom in / out'],
      ['Wheel / pinch', 'Zoom; Shift+wheel, middle-drag or Space+drag to pan'],
    ];
    const body = h(
      'div',
      { class: 'help' },
      h('h3', {}, 'Make a board in 6 steps'),
      h(
        'ol',
        {},
        h('li', {}, h('b', {}, 'Draw the circuit'), ' — in the Schematic tab, place symbols from the list on the left and join their pins with wires (W). Add GND (G) and power (V).'),
        h('li', {}, h('b', {}, 'Go to the PCB'), ' — click the PCB tab. Your parts are already there beside the board, with yellow lines showing what to connect. Schematic and PCB stay in sync as you work. (You can also skip the schematic and place parts straight on the PCB.)'),
        h('li', {}, h('b', {}, 'Size the board'), ' — in the PCB tab, with nothing selected, set width and height on the right.'),
        h('li', {}, h('b', {}, 'Place and route'), ' — drag parts onto the board (R rotates, F flips), then press T and click from pad to pad. Tab drops a via and switches layer.'),
        h('li', {}, h('b', {}, 'Check'), ' — click "Check" until there are no problems and no unrouted nets.'),
        h('li', {}, h('b', {}, 'Export'), ' — Export → preview the board, then save the Gerber .zip and upload it to any PCB manufacturer.'),
      ),
      h('h3', {}, 'Schematic keys'),
      h('p', { class: 'muted' }, 'A add symbol · W wire · N net label · G ground · V power · T text · R rotate · F mirror · Del delete'),
      h('h3', {}, 'PCB keyboard shortcuts'),
      h('table', { class: 'keys' }, ...keys.map(([k, d]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, d)))),
      h('p', { class: 'muted' }, 'Tips: right-click any pad to connect it to a copper fill. Right-click a part for "Highlight connected copper". Select free pads and silkscreen lines, then "Save as part…" to make your own parts.'),
    );
    await modal('Help', body, [
      { label: 'About', value: 'about' },
      { label: 'User manual', value: 'manual' },
      { label: 'Close', value: 'close', primary: true },
    ], { wide: true }).then((r) => {
      if (r === 'about') void this.about();
      if (r === 'manual') void showManual();
    });
  }

  private async about() {
    const body = h(
      'div',
      { class: 'help' },
      h('p', {}, h('b', {}, 'Copperleaf PCB'), ' — a free, open-source and deliberately simple PCB editor.'),
      h('p', {}, 'Released under the MIT licence. Free for personal and commercial use, forever. No accounts, no paywall.'),
      h('h3', {}, 'Built with'),
      h('ul', {}, h('li', {}, 'Electron — MIT licence'), h('li', {}, 'fflate (zip) — MIT licence'), h('li', {}, 'Vite & TypeScript (build tools) — MIT / Apache-2.0')),
      h('p', {}, h('a', { href: '#', onclick: (e: Event) => (e.preventDefault(), openExternal(REPO_URL)) }, 'Source code & issue tracker')),
    );
    await modal('About Copperleaf PCB', body);
  }

  // ------------------------------------------------------------ autosave

  private scheduleAutosave() {
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = window.setTimeout(() => {
      if (!this.ed.modified) return;
      try {
        localStorage.setItem(AUTOSAVE, JSON.stringify({ doc: this.ed.doc, fileName: this.ed.fileName, time: Date.now() }));
      } catch {
        /* storage full or unavailable */
      }
    }, 1200);
  }

  private clearAutosave() {
    try {
      localStorage.removeItem(AUTOSAVE);
    } catch {
      /* ignore */
    }
  }

  private async startup() {
    const startFile = await native?.getStartupFile().catch(() => null);
    if (startFile) {
      this.loadText(startFile.text, startFile.name, startFile.path);
      return;
    }
    let saved: { doc: Doc; fileName: string; time: number } | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(AUTOSAVE) ?? 'null');
    } catch {
      saved = null;
    }
    if (saved?.doc?.items?.length) {
      const when = new Date(saved.time).toLocaleString();
      const ok = await confirm('Recover unsaved work?', `You have unsaved changes to "${saved.fileName}" from ${when}. Restore them?`, 'Restore');
      if (ok) {
        this.ed.setDoc(parseDoc(JSON.stringify(saved.doc)), saved.fileName);
        this.ed.modified = true;
        this.syncDoc();
        return;
      }
      this.clearAutosave();
    }
    // First run: show a friendly starter board.
    if (!localStorage.getItem('copperleaf.welcomed')) {
      localStorage.setItem('copperleaf.welcomed', '1');
      void this.help();
    }
  }
}

/** Parse and upgrade a saved document. */
export function parseDoc(text: string): Doc {
  const raw = JSON.parse(text);
  if (!raw || raw.format !== 'copperleaf-pcb') throw new Error('This is not a Copperleaf PCB file');
  const base = newDoc();
  const doc: Doc = {
    ...base,
    ...raw,
    board: { ...base.board, ...raw.board },
    settings: { ...base.settings, ...raw.settings, rules: { ...base.settings.rules, ...(raw.settings?.rules ?? {}) } },
    items: Array.isArray(raw.items) ? raw.items : [],
    schematic: raw.schematic && Array.isArray(raw.schematic.items) ? raw.schematic : { items: [], title: '' },
  };
  const maxId = doc.items.reduce((m, i) => Math.max(m, parseInt(String(i.id).replace(/\D/g, '')) || 0), 0);
  doc.nextId = Math.max(doc.nextId || 1, maxId + 1);
  return cloneDoc(doc);
}

export { prompt };
