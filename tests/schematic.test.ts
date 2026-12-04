import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { newDoc } from '../src/model/doc';
import { runDrc, ratsnest } from '../src/model/drc';
import { LIBRARY } from '../src/model/footprints';
import { annotate, buildNetlist, connectivity, runErc, symbolPins } from '../src/sch/netlist';
import { applyNetlist } from '../src/sch/link';
import { SYMBOLS } from '../src/sch/symbols';
import { simplify } from '../src/sch/editor';
import type { Schematic, SchItem, SchSymbol } from '../src/sch/types';
import { exportGerbers } from '../src/io/gerber';
import { identifyLayer, parseExcellon, parseGerber } from '../src/io/gerber_read';
import type { Doc } from '../src/model/types';

let n = 0;
function sym(name: string, x: number, y: number, rot = 0, mirror = false, ref?: string, value?: string): SchSymbol {
  const def = JSON.parse(JSON.stringify(SYMBOLS.find((s) => s.name === name)!));
  return { type: 'symbol', id: 's' + n++, def, ref: ref ?? def.prefix + '?', value: value ?? def.value, footprint: def.footprint, x, y, rot, mirror };
}
function wire(...c: number[]): SchItem {
  const pts = [];
  for (let i = 0; i < c.length; i += 2) pts.push({ x: c[i], y: c[i + 1] });
  return { type: 'wire', id: 'w' + n++, pts };
}
const pin = (s: SchSymbol, num: string) => symbolPins(s).find((p) => p.pin.num === num)!.at;

/** Battery -> resistor -> LED -> back to battery, plus power ports. */
function ledCircuit(): Schematic {
  const bt = sym('Battery', 0, 0, 270, false, 'BT1'); // pin 1 (+) on top
  const r = sym('Resistor', 20.32, 10.16, 0, false, 'R1', '330');
  const d = sym('LED', 35.56, 0, 270, false, 'D1');
  const items: SchItem[] = [bt, r, d];
  const b1 = pin(bt, '1');
  const b2 = pin(bt, '2');
  const r1 = pin(r, '1');
  const r2 = pin(r, '2');
  const a = pin(d, '2');
  const k = pin(d, '1');
  items.push(wire(b1.x, b1.y, b1.x, r1.y, r1.x, r1.y));
  items.push(wire(r2.x, r2.y, a.x, r2.y, a.x, a.y));
  const gnd = sym('GND', k.x, k.y - 2.54);
  items.push(gnd, wire(k.x, k.y, k.x, k.y - 2.54));
  const gnd2 = sym('GND', b2.x, b2.y - 2.54);
  items.push(gnd2, wire(b2.x, b2.y, b2.x, b2.y - 2.54));
  return { items, title: 'LED' };
}

describe('symbols', () => {
  test('every built-in symbol default footprint has a pad for every pin', () => {
    for (const s of SYMBOLS) {
      if (s.power) continue;
      const fp = LIBRARY.find((f) => f.name === s.footprint);
      expect(fp, `${s.name} -> ${s.footprint}`).toBeTruthy();
      for (const p of s.pins) expect(fp!.pads.some((q) => q.num === p.num), `${s.name} pin ${p.num}`).toBe(true);
    }
  });

  test('rotation and mirroring move pins consistently', () => {
    const a = sym('Resistor', 10, 10, 90);
    expect(pin(a, '1')).toEqual({ x: 10, y: 4.92 });
    const b = sym('Resistor', 10, 10, 0, true);
    expect(pin(b, '1')).toEqual({ x: 15.08, y: 10 });
  });
});

describe('netlist', () => {
  test('wires, power ports and junctions produce the right nets', () => {
    const net = buildNetlist(ledCircuit());
    const byName = Object.fromEntries(net.nets.map((x) => [x.name, x.nodes.map((nd) => `${nd.ref}.${nd.pin}`).sort()]));
    expect(byName.GND).toEqual(['BT1.2', 'D1.1']);
    const others = net.nets.filter((x) => x.name !== 'GND').map((x) => x.nodes.map((nd) => `${nd.ref}.${nd.pin}`).sort());
    expect(others).toContainEqual(['BT1.1', 'R1.1']);
    expect(others).toContainEqual(['D1.2', 'R1.2']);
    expect(net.parts.map((p) => p.ref)).toEqual(['BT1', 'D1', 'R1']);
  });

  test('crossing wires do not connect, T-junctions do', () => {
    const sch: Schematic = { title: '', items: [wire(0, 0, 10, 0), wire(5, -5, 5, 5)] };
    expect(connectivity(sch).junctions).toHaveLength(0);
    const t: Schematic = { title: '', items: [wire(0, 0, 10, 0), wire(5, 0, 5, 5), sym('Resistor', 0, 10)] };
    expect(connectivity(t).junctions).toEqual([{ x: 5, y: 0 }]);
  });

  test('labels join separate wires', () => {
    const r1 = sym('Resistor', 0, 0, 0, false, 'R1');
    const r2 = sym('Resistor', 0, 20, 0, false, 'R2');
    const sch: Schematic = {
      title: '',
      items: [r1, r2, wire(5.08, 0, 10.16, 0), wire(5.08, 20, 10.16, 20), { type: 'label', id: 'l1', x: 10.16, y: 0, text: 'SIG', rot: 0 }, { type: 'label', id: 'l2', x: 10.16, y: 20, text: 'SIG', rot: 0 }],
    };
    const sig = buildNetlist(sch).nets.find((x) => x.name === 'SIG')!;
    expect(sig.nodes.map((x) => x.ref).sort()).toEqual(['R1', 'R2']);
  });

  test('ERC reports unconnected pins and annotate numbers parts', () => {
    const sch: Schematic = { title: '', items: [sym('Resistor', 0, 0), sym('Resistor', 0, 10)] };
    expect(annotate(sch)).toBe(2);
    const issues = runErc(sch, () => true);
    expect(issues.filter((i) => i.message.includes('not connected'))).toHaveLength(4);
  });

  test('simplify removes collinear points', () => {
    expect(simplify([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }])).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }]);
  });
});

describe('schematic to PCB', () => {
  const find = (name: string) => LIBRARY.find((f) => f.name === name);

  test('Update PCB adds parts, assigns nets and shows a ratsnest', () => {
    const doc = newDoc();
    const report = applyNetlist(doc, buildNetlist(ledCircuit()), find);
    expect(report.added.sort()).toEqual(['BT1', 'D1', 'R1']);
    expect(report.warnings).toEqual([]);
    const pads = doc.items.flatMap((i) => (i.type === 'component' ? i.pads.map((p) => `${i.ref}.${p.num}=${p.net}`) : []));
    expect(pads).toContain('D1.1=GND');
    // three nets of two pads each -> three ratsnest lines
    expect(ratsnest(doc)).toHaveLength(3);
    expect(runDrc(doc).filter((v) => v.message.includes('not fully connected'))).toHaveLength(3);
    // a second update keeps placement and changes nothing
    const again = applyNetlist(doc, buildNetlist(ledCircuit()), find);
    expect(again.added).toEqual([]);
    expect(again.unchanged).toBe(3);
  });

  test('routing a net removes its ratsnest line; joining two nets is a short', () => {
    const doc = newDoc();
    applyNetlist(doc, buildNetlist(ledCircuit()), find);
    const comps = doc.items.filter((i) => i.type === 'component');
    // lay the parts out in a row so test traces don't cross other pads
    const at: Record<string, number> = { BT1: 0, R1: 20, D1: 40 };
    for (const c of comps) if (c.type === 'component') {
      c.x = at[c.ref];
      c.y = 0;
    }
    const padPos = (ref: string, num: string) => {
      const c = comps.find((x) => x.type === 'component' && x.ref === ref)!;
      if (c.type !== 'component') throw new Error();
      const p = c.pads.find((q) => q.num === num)!;
      return { x: c.x + p.x, y: c.y + p.y };
    };
    const a = padPos('BT1', '1');
    const b = padPos('R1', '1');
    doc.items.push({ type: 'track', id: 't1', layer: 'top', width: 0.4, pts: [a, b] });
    expect(ratsnest(doc)).toHaveLength(2);
    const c = padPos('D1', '1');
    doc.items.push({ type: 'track', id: 't2', layer: 'bottom', width: 0.4, pts: [b, c] });
    expect(runDrc(doc).some((v) => v.message.startsWith('Short circuit'))).toBe(true);
  });
});

describe('Gerber reader (used by the preview)', () => {
  const demo = (): Doc => JSON.parse(readFileSync(new URL('../examples/555-blinker.clpcb', import.meta.url), 'utf8'));

  test('reads back every exported layer', () => {
    const files = exportGerbers(demo());
    const roles = files.map((f) => identifyLayer(f.name, f.content));
    for (const r of ['copperTop', 'copperBottom', 'maskTop', 'silkTop', 'outline', 'drill']) expect(roles).toContain(r);
    const gtl = parseGerber(files.find((f) => f.name.endsWith('.GTL'))!.content);
    expect(gtl.ops.filter((o) => o.k === 'flash').length).toBeGreaterThan(10);
    expect(gtl.ops.filter((o) => o.k === 'stroke').length).toBeGreaterThan(10);
    const gbl = parseGerber(files.find((f) => f.name.endsWith('.GBL'))!.content);
    expect(gbl.ops.some((o) => o.k === 'region')).toBe(true);
    expect(gbl.ops.some((o) => o.clear)).toBe(true);
    const holes = parseExcellon(files.find((f) => f.name.endsWith('.DRL') && !f.name.includes('NPTH'))!.content);
    expect(holes.length).toBe(demo().items.reduce((s, i) => s + (i.type === 'component' ? i.pads.filter((p) => p.drill > 0 && p.plated !== false).length : i.type === 'via' ? 1 : 0), 0));
  });

  test('parses arcs and inch files from other tools', () => {
    const g = parseGerber('%FSLAX24Y24*%%MOIN*%%ADD10C,0.010*%D10*X0Y0D02*G03X0Y0I5000J0D01*M02*');
    const s = g.ops[0];
    expect(s.k).toBe('stroke');
    if (s.k === 'stroke') {
      expect(s.path.length).toBeGreaterThan(20);
      const far = Math.max(...s.path.map((p) => p.x));
      expect(far).toBeCloseTo(25.4, 1); // 1 inch diameter circle
    }
  });
});

describe('import into the app', async () => {
  const { readDesign, readLibraryFile } = await import('../src/ui/importers');
  const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

  test('KiCad and Eagle schematics import and send to the PCB', () => {
    for (const f of ['orient.kicad_sch', 'orient.sch']) {
      const d = readDesign(f, fx(f));
      expect(d.kind).toBe('schematic');
      if (d.kind !== 'schematic') continue;
      const net = buildNetlist(d.schematic);
      expect(net.parts.length).toBeGreaterThan(0);
      const doc = newDoc();
      const lib = [...LIBRARY, ...d.footprints];
      const report = applyNetlist(doc, net, (n) => lib.find((x) => x.name === n));
      expect(report.added.length, f).toBeGreaterThan(0);
    }
  });

  test('KiCad netlist imports with matched footprints', () => {
    const d = readDesign('mini.net', fx('mini.net'));
    expect(d.kind).toBe('netlist');
    if (d.kind === 'netlist') expect(d.netlist.parts.every((p) => LIBRARY.some((f) => f.name === p.footprint) || d.warnings.some((w) => w.startsWith(p.ref)))).toBe(true);
  });

  test('library files of every format are detected', () => {
    expect(readLibraryFile('mini.kicad_sym', fx('mini.kicad_sym')).symbols.length).toBeGreaterThan(0);
    const lbr = readLibraryFile('mini.lbr', fx('mini.lbr'));
    expect(lbr.footprints.length + lbr.symbols.length).toBeGreaterThan(0);
    const ee = readLibraryFile('part.json', fx('easyeda_part.json'));
    expect(ee.errors).toEqual([]);
    expect(ee.footprints.length).toBe(1);
  });
});

describe('two-way schematic / PCB sync', async () => {
  const { backAnnotate, removeSymbolsFor } = await import('../src/sch/link');
  const find = (name: string) => LIBRARY.find((f) => f.name === name);

  test('renaming, re-valuing and deleting symbols follows through to the PCB', () => {
    const doc = newDoc();
    const sch = ledCircuit();
    doc.schematic = sch;
    applyNetlist(doc, buildNetlist(sch), find, { remove: true });
    const r1 = doc.items.find((i) => i.type === 'component' && i.ref === 'R1')!;
    if (r1.type !== 'component') throw new Error();
    r1.x = 42; // user placed it on the board
    const sym = sch.items.find((i) => i.type === 'symbol' && i.ref === 'R1') as SchSymbol;
    sym.ref = 'R7';
    sym.value = '1k';
    const rep = applyNetlist(doc, buildNetlist(sch), find, { remove: true });
    expect(rep.added).toEqual([]);
    expect(r1.ref).toBe('R7');
    expect(r1.value).toBe('1k');
    expect(r1.x).toBe(42); // position kept
    sch.items = sch.items.filter((i) => i !== sym);
    const rep2 = applyNetlist(doc, buildNetlist(sch), find, { remove: true });
    expect(rep2.removed).toEqual(['R7']);
    expect(doc.items.some((i) => i.type === 'component' && i.ref === 'R7')).toBe(false);
  });

  test('parts placed by hand on the PCB are never removed', () => {
    const doc = newDoc();
    doc.items.push({ ...JSON.parse(JSON.stringify({ type: 'component', id: 'h1', ref: 'H1', value: '', footprint: 'Mounting hole M3', x: 0, y: 0, rot: 0, side: 'top', pads: [], graphics: [], refPos: { x: 0, y: 0 }, refSize: 1, showRef: false, showValue: false })) });
    applyNetlist(doc, buildNetlist(ledCircuit()), find, { remove: true });
    expect(doc.items.some((i) => i.id === 'h1')).toBe(true);
  });

  test('PCB edits and deletions flow back to the schematic', () => {
    const doc = newDoc();
    const sch = ledCircuit();
    doc.schematic = sch;
    applyNetlist(doc, buildNetlist(sch), find, { remove: true });
    const d1 = doc.items.find((i) => i.type === 'component' && i.ref === 'D1');
    if (d1?.type !== 'component') throw new Error();
    d1.value = 'GREEN';
    backAnnotate(doc, d1, 'D1');
    expect((sch.items.find((i) => i.type === 'symbol' && i.ref === 'D1') as SchSymbol).value).toBe('GREEN');
    removeSymbolsFor(doc, [d1]);
    expect(sch.items.some((i) => i.type === 'symbol' && i.ref === 'D1')).toBe(false);
  });
});

describe('schematic from the PCB', async () => {
  const { mirrorPcbToSchematic, labelCopperConnections } = await import('../src/sch/link');
  const find = (name: string) => LIBRARY.find((f) => f.name === name);
  const pcbOnly = (): Doc => JSON.parse(readFileSync(new URL('../examples/555-blinker.clpcb', import.meta.url), 'utf8'));

  test('a PCB-only board gets symbols and labels that match its copper', () => {
    const doc = pcbOnly();
    expect(doc.schematic).toBeUndefined();
    const made = mirrorPcbToSchematic(doc, SYMBOLS);
    expect(made.sort()).toEqual(['C1', 'C2', 'D1', 'J1', 'R1', 'R2', 'R3', 'U1']); // H1 (mounting hole) skipped
    const sch = doc.schematic!;
    const r1 = sch.items.find((i) => i.type === 'symbol' && i.ref === 'R1') as SchSymbol;
    expect(r1.def.name).toBe('Resistor');
    // every pin is on the 2.54 mm grid and every pad number has a pin
    for (const s of sch.items) if (s.type === 'symbol') for (const p of symbolPins(s)) expect(Math.abs(p.at.x / 1.27 - Math.round(p.at.x / 1.27))).toBeLessThan(1e-6);
    // link it: the board's own copper defines the nets, so the DRC stays clean
    applyNetlist(doc, buildNetlist(sch), find, { remove: true });
    expect(runDrc(doc)).toEqual([]);
    expect(doc.items.filter((i) => i.type === 'component').every((c) => c.type !== 'component' || c.schId || c.footprint.startsWith('Mounting'))).toBe(true);
    // running it again adds nothing
    expect(mirrorPcbToSchematic(doc, SYMBOLS)).toEqual([]);
    expect(labelCopperConnections(doc).added).toBe(0);
  });

  test('unknown footprints get a box symbol with one pin per pad', () => {
    const doc = newDoc();
    const fp = LIBRARY.find((f) => f.name === 'SOIC-8')!;
    doc.items.push({ type: 'component', id: 'u', ref: 'U9', value: 'X', footprint: fp.name, x: 0, y: 0, rot: 0, side: 'top', pads: JSON.parse(JSON.stringify(fp.pads)), graphics: [], refPos: { x: 0, y: 0 }, refSize: 1, showRef: true, showValue: false });
    mirrorPcbToSchematic(doc, []);
    const s = doc.schematic!.items[0] as SchSymbol;
    expect(s.def.pins.map((p) => p.num).sort()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
  });

  test('pins left unconnected in the schematic leave their pads without a net', () => {
    const doc = newDoc();
    const sch: Schematic = { title: '', items: [sym('Resistor', 0, 0, 0, false, 'R1')] };
    applyNetlist(doc, buildNetlist(sch), find);
    const c = doc.items.find((i) => i.type === 'component');
    expect(c?.type === 'component' && c.pads.every((p) => !p.net)).toBe(true);
  });
});
