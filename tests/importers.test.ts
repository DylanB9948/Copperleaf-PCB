import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { LIBRARY } from '../src/model/footprints';
import { rotatePt } from '../src/model/geometry';
import { matchFootprint } from '../src/io/fpmatch';
import { exportKicadNet, importKicadNet, importKicadSch, importKicadSym, kicadOrientation } from '../src/io/kicad_sch';
import { eagleOrientation, importEagleLbr, importEagleSch } from '../src/io/eagle';
import { importEasyedaFootprint, importEasyedaSymbol } from '../src/io/easyeda';
import { buildNetlist, connectivity, symbolPins, symbolsOf, symToWorld, wiresOf } from '../src/sch/netlist';
import type { Pt } from '../src/model/types';
import type { Netlist, SchLabel, Schematic } from '../src/sch/types';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-3;
const nodes = (nl: Netlist, net: string) =>
  (nl.nets.find((n) => n.name === net)?.nodes ?? [])
    .map((n) => `${n.ref}/${n.pin}`)
    .sort();

/** For every label named "<ref>_<suffix>", the wire ending at the label must start exactly on pin `pinOf(suffix)` of <ref>. */
function checkStubs(sch: Schematic, re: RegExp, pinOf: (s: string) => string): number {
  const pins = symbolsOf(sch).flatMap(symbolPins);
  let checked = 0;
  for (const l of sch.items.filter((i): i is SchLabel => i.type === 'label')) {
    const m = re.exec(l.text);
    if (!m) continue;
    const w = wiresOf(sch).find((w) => near(w.pts[w.pts.length - 1], l) || near(w.pts[0], l))!;
    expect(w, l.text).toBeTruthy();
    const pinEnd = near(w.pts[0], l) ? w.pts[w.pts.length - 1] : w.pts[0];
    const p = pins.find((p) => p.sym.ref === m[1] && p.pin.num === pinOf(m[2]));
    expect(p, l.text).toBeTruthy();
    expect(Math.hypot(p!.at.x - pinEnd.x, p!.at.y - pinEnd.y), `${l.text} pin vs wire end`).toBeLessThan(1e-3);
    checked++;
  }
  return checked;
}

// ---------------------------------------------------------------- footprint matching

describe('footprint matching', () => {
  const cases: [string, number, string | RegExp][] = [
    ['Resistor_SMD:R_0805_2012Metric', 2, 'R 0805'],
    ['Capacitor_SMD:C_0603_1608Metric', 2, 'C 0603'],
    ['R_1206_3216Metric_Pad1.30x1.75mm_HandSolder', 2, 'R 1206'],
    ['LED_SMD:LED_0805_2012Metric', 2, 'LED 0805'],
    ['Inductor_SMD:L_0805_2012Metric', 2, /0805$/],
    ['Package_DIP:DIP-8_W7.62mm', 8, 'DIP-8'],
    ['DIP-28_W15.24mm', 28, 'DIP-28 (600 mil)'],
    ['Package_SO:SOIC-8_3.9x4.9mm_P1.27mm', 8, 'SOIC-8'],
    ['Package_SO:TSSOP-20_4.4x6.5mm_P0.65mm', 20, 'TSSOP-20'],
    ['Package_DFN_QFN:QFN-32-1EP_5x5mm_P0.5mm_EP3.45x3.45mm', 33, 'QFN-32 (5x5, 0.5mm)'],
    ['Package_QFP:LQFP-48_7x7mm_P0.5mm', 48, 'LQFP-48 (7x7, 0.5mm)'],
    ['Package_QFP:TQFP-32_7x7mm_P0.8mm', 32, 'LQFP-32 (7x7, 0.8mm)'],
    ['Package_TO_SOT_SMD:SOT-23', 3, 'SOT-23'],
    ['SOT-23-5', 5, 'SOT-23-5'],
    ['SOT-223-3_TabPin2', 3, 'SOT-223'],
    ['Package_TO_SOT_THT:TO-92_Inline', 3, 'TO-92'],
    ['TO-220-3_Vertical', 3, 'TO-220 vertical'],
    ['Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical', 4, 'Header 1x4'],
    ['PinHeader_2x05_P2.54mm_Vertical', 10, 'Header 2x5'],
    ['PinSocket_1x03_P2.00mm_Vertical', 3, 'Header 1x3 2mm'],
    ['LED_THT:LED_D3.0mm', 2, 'LED 3mm'],
    ['LED_D5.0mm', 2, 'LED 5mm'],
    ['Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal', 2, 'Diode DO-35'],
    ['D_DO-41_SOD81_P10.16mm_Horizontal', 2, 'Diode DO-41'],
    ['D_SOD-123', 2, 'SOD-123'],
    ['D_SMA', 2, 'SMA (DO-214AC)'],
    ['Capacitor_THT:CP_Radial_D5.0mm_P2.00mm', 2, 'Electrolytic 5mm (2mm)'],
    ['CP_Radial_D6.3mm_P2.50mm', 2, 'Electrolytic 6.3mm (2.5mm)'],
    ['C_Disc_D5.0mm_W2.5mm_P5.00mm', 2, 'Ceramic cap 5.08mm'],
    ['Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal', 2, 'Resistor 400 mil'],
    ['R_Axial_DIN0207_L6.3mm_D2.5mm_P7.62mm_Horizontal', 2, 'Resistor 300 mil'],
    ['Crystal:Crystal_HC49-U_Vertical', 2, 'Crystal HC-49'],
    ['MountingHole:MountingHole_3.2mm_M3', 0, 'Mounting hole M3'],
    ['MountingHole_3.2mm_M3_Pad', 1, 'Mounting hole M3 (plated)'],
    ['TerminalBlock:TerminalBlock_bornier-2_P5.08mm', 2, 'Screw terminal 2P 5.08mm'],
    ['Button_Switch_THT:SW_PUSH_6mm', 2, 'Tactile switch 6x6'],
    // Eagle package names
    ['R0805', 2, 'R 0805'],
    ['DIL08', 8, 'DIP-8'],
    ['SO08', 8, 'SOIC-8'],
    ['1X04', 4, 'Header 1x4'],
    ['0207/10', 2, 'Resistor 400 mil'],
    ['E2,5-6', 2, 'Electrolytic 6.3mm (2.5mm)'],
    // EasyEDA / LCSC package names
    ['SOT-23-3_L2.9-W1.3-P1.90-LS2.4-BR', 3, 'SOT-23'],
    ['SOIC-8_L4.9-W3.9-P1.27-LS6.0-BL', 8, 'SOIC-8'],
    ['C0402', 2, 'C 0402'],
  ];
  test.each(cases)('%s (%i pins)', (name, pins, want) => {
    const got = matchFootprint(name, pins, LIBRARY);
    if (typeof want === 'string') expect(got).toBe(want);
    else expect(got).toMatch(want);
  });

  test('rejects incompatible pad counts and unknown names', () => {
    expect(matchFootprint('SOIC-8_3.9x4.9mm_P1.27mm', 14, LIBRARY)).toBe('');
    expect(matchFootprint('PinHeader_1x04_P2.54mm_Vertical', 5, LIBRARY)).toBe('');
    expect(matchFootprint('Fixture:Weird_Thing', 2, LIBRARY)).toBe('');
    expect(matchFootprint('', 2, LIBRARY)).toBe('');
  });

  test('looks names up in the library it is given', () => {
    const pads = (n: number) => Array.from({ length: n }, (_, i) => ({ num: String(i + 1) }));
    const lib = [
      { name: 'SOIC-20', pads: pads(20) },
      { name: 'SOIC-20W', pads: pads(20) },
      { name: 'My 0805 inductor', pads: pads(2) },
      { name: 'L 0805', pads: pads(2) },
    ];
    expect(matchFootprint('Package_SO:SOIC-20W_7.5x12.8mm_P1.27mm', 20, lib)).toBe('SOIC-20W');
    expect(matchFootprint('SOIC-20_7.5x12.8mm', 20, lib)).toBe('SOIC-20W'); // 7.5 mm body = wide
    expect(matchFootprint('L_0805_2012Metric', 2, lib)).toBe('L 0805');
    expect(matchFootprint('soic-20w', 20, lib)).toBe('SOIC-20W'); // exact (normalised) name
  });
});

// ---------------------------------------------------------------- KiCad

/** KiCad's own orientation algebra (sch_symbol.cpp): sheet = Tmirror · Trot · [[1,0],[0,-1]] · p. */
function kicadSheetOffset(p: Pt, angle: number, mirror: '' | 'x' | 'y'): Pt {
  type M = [[number, number], [number, number]];
  const mul = (a: M, b: M): M => [
    [a[0][0] * b[0][0] + a[0][1] * b[1][0], a[0][0] * b[0][1] + a[0][1] * b[1][1]],
    [a[1][0] * b[0][0] + a[1][1] * b[1][0], a[1][0] * b[0][1] + a[1][1] * b[1][1]],
  ];
  let t: M = [
    [1, 0],
    [0, -1],
  ];
  const ccw: M = [
    [0, 1],
    [-1, 0],
  ];
  for (let a = 0; a < angle; a += 90) t = mul(ccw, t);
  if (mirror === 'x') t = mul([[1, 0], [0, -1]], t);
  if (mirror === 'y') t = mul([[-1, 0], [0, 1]], t);
  return { x: t[0][0] * p.x + t[0][1] * p.y, y: t[1][0] * p.x + t[1][1] * p.y };
}

describe('KiCad symbol library', () => {
  const defs = importKicadSym(fixture('mini.kicad_sym'), LIBRARY);
  const def = (n: string) => defs.find((d) => d.name === n)!;

  test('one def per symbol, one per unit for multi-unit parts', () => {
    expect(defs.map((d) => d.name)).toEqual(['R_Test', 'R_Test_US', 'OPA_Dual (A)', 'OPA_Dual (B)', 'OPA_Dual (C)', 'MCU_Test', '+5V']);
  });

  test('pins, properties and footprint matching', () => {
    const r = def('R_Test');
    expect(r.prefix).toBe('R');
    expect(r.footprint).toBe('R 0805');
    expect(r.description).toBe('Test resistor');
    expect(r.showPinNumbers).toBe(false);
    expect(r.pins).toEqual([
      { num: '1', name: '', x: 0, y: 3.81, dir: 270, len: 1.27 },
      { num: '2', name: '', x: 0, y: -3.81, dir: 90, len: 1.27 },
    ]);
    expect(r.graphics).toEqual([{ t: 'rect', x0: -1.016, y0: -2.54, x1: 1.016, y1: 2.54, w: 0.254 }]);
  });

  test('extends inherits geometry and overrides properties', () => {
    const us = def('R_Test_US');
    expect(us.pins.map((p) => p.num)).toEqual(['1', '2']);
    expect(us.value).toBe('R_Test_US');
    expect(us.footprint).toBe('Resistor 400 mil');
  });

  test('units share the common (unit 0) graphics; De Morgan bodies are skipped', () => {
    const a = def('OPA_Dual (A)');
    expect(a.pins.map((p) => p.num)).toEqual(['3', '2', '1']);
    expect(a.footprint).toBe('SOIC-8');
    expect(a.description).toBe('Dual op-amp');
    expect(a.graphics.map((g) => g.t)).toEqual(['text', 'line']);
    expect(a.graphics[1]).toMatchObject({ t: 'line', fill: true });
    expect(def('OPA_Dual (B)').pins.map((p) => p.num)).toEqual(['5', '6', '7']);
    expect(def('OPA_Dual (C)').pins.map((p) => [p.num, p.name])).toEqual([
      ['8', 'V+'],
      ['4', 'V-'],
    ]);
  });

  test('hidden power-input pins become hidden pins; arcs are converted', () => {
    const m = def('MCU_Test');
    const pin = (n: string) => m.pins.find((p) => p.num === n)!;
    expect(pin('4').hidden).toBe(true);
    expect(pin('8').hidden).toBe(true);
    expect(pin('7').hidden).toBeUndefined(); // hidden but not power_in
    expect(m.footprint).toBe('DIP-8');
    const arc = m.graphics.find((g) => g.t === 'arc');
    expect(arc).toMatchObject({ t: 'arc', x: 0, y: 7.62, r: 1.27, a0: 180, a1: 360 });
    expect(m.graphics.find((g) => g.t === 'rect')).not.toHaveProperty('fill'); // "background" fill is not solid
  });

  test('power symbols', () => {
    const p = def('+5V');
    expect(p.power).toBe(true);
    expect(p.prefix).toBe('#PWR');
    expect(p.value).toBe('+5V');
    expect(p.pins[0].hidden).toBeUndefined();
  });
});

describe('KiCad schematic', () => {
  test('orientation mapping equals KiCad transform for all rotations and mirrors', () => {
    const pts = [
      { x: 2.54, y: 0 },
      { x: 1.27, y: 5.08 },
      { x: -3.81, y: -7.62 },
    ];
    for (const angle of [0, 90, 180, 270])
      for (const mirror of ['', 'x', 'y'] as const) {
        const o = kicadOrientation(angle, mirror);
        for (const p of pts) {
          const sheet = kicadSheetOffset(p, angle, mirror);
          const world = symToWorld({ x: 0, y: 0, ...o }, p);
          expect(world.x, `${angle} ${mirror}`).toBeCloseTo(sheet.x, 9);
          expect(world.y, `${angle} ${mirror}`).toBeCloseTo(-sheet.y, 9);
        }
      }
  });

  const { schematic, warnings } = importKicadSch(fixture('orient.kicad_sch'), LIBRARY);
  const nl = buildNetlist(schematic);

  test('every wire end that sits on a pin in KiCad lands on the imported pin (4 rotations x 3 mirrors)', () => {
    expect(checkStubs(schematic, /^(Q\d+)_P(\d)$/, (s) => s)).toBe(36);
    const qs = symbolsOf(schematic).filter((s) => /^Q/.test(s.ref));
    expect(qs).toHaveLength(12);
    for (let k = 1; k <= 12; k++) for (const p of ['1', '2', '3']) expect(nodes(nl, `Q${k}_P${p}`)).toEqual([`Q${k}/${p}`]);
  });

  test('power symbols, global labels, multi-unit parts and hidden pins form the right nets', () => {
    expect(nodes(nl, 'VBUS')).toEqual(['R1/1', 'U1/8']);
    expect(nodes(nl, 'GND')).toEqual(['R1/2', 'U1/4']);
    for (const p of ['1', '2', '3', '5', '6', '7']) expect(nodes(nl, `U1_P${p}`)).toEqual([`U1/${p}`]);
    // Unconnected R2 pins are single-pin nets
    expect(nl.parts.map((p) => `${p.ref}:${p.footprint}`)).toEqual(['Q1:TO-92', 'Q2:TO-92', 'Q3:TO-92', 'Q4:TO-92', 'Q5:TO-92', 'Q6:TO-92', 'Q7:TO-92', 'Q8:TO-92', 'Q9:TO-92', 'Q10:TO-92', 'Q11:TO-92', 'Q12:TO-92', 'R1:R 0805', 'R2:', 'U1:DIP-8']);
    const u1 = symbolsOf(schematic).filter((s) => s.ref === 'U1');
    expect(u1.map((s) => s.def.name)).toEqual(['DUAL (A)', 'DUAL (B)', 'DUAL (C)']);
    expect(connectivity(schematic).junctions.length).toBeGreaterThan(0);
  });

  test('drops PWR_FLAG, keeps text, title and unique ids; warns about sheets and unmatched footprints', () => {
    expect(symbolsOf(schematic).some((s) => s.ref.startsWith('#FLG'))).toBe(false);
    const gnd = symbolsOf(schematic).find((s) => s.def.power)!;
    expect(gnd.value).toBe('GND');
    expect(schematic.title).toBe('Orientation fixture');
    expect(schematic.items.some((i) => i.type === 'stext' && i.text.startsWith('Imported from'))).toBe(true);
    const ids = schematic.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((i) => /^k\d+$/.test(i))).toBe(true);
    expect(warnings.some((w) => /sheet "power"/.test(w))).toBe(true);
    expect(warnings.some((w) => /Fixture:Weird_Thing.*R2/.test(w))).toBe(true);
  });
});

describe('KiCad netlist', () => {
  test('import', () => {
    const nl = importKicadNet(fixture('mini.net'));
    expect(nl.parts).toEqual([
      { ref: 'R1', value: '330', footprint: 'Resistor_SMD:R_0805_2012Metric' },
      { ref: 'D1', value: 'red', footprint: 'LED_THT:LED_D3.0mm' },
      { ref: 'J1', value: 'Conn_01x02', footprint: 'Connector_PinHeader_2.54mm:PinHeader_1x02_P2.54mm_Vertical' },
    ]);
    expect(nl.nets.map((n) => n.name)).toEqual(['GND', 'VIN', 'Net-(D1-A)']);
    expect(nodes(nl, 'GND')).toEqual(['D1/1', 'J1/2']);
  });

  test('export round-trips through the importer', () => {
    const nl: Netlist = {
      parts: [
        { ref: 'R1', value: '10k "metal film"', footprint: 'R 0805' },
        { ref: 'U1', value: 'NE555', footprint: 'DIP-8' },
      ],
      nets: [
        { name: 'VCC', nodes: [{ ref: 'U1', pin: '8' }, { ref: 'R1', pin: '1' }] },
        { name: 'Net-(R1-Pad2)', nodes: [{ ref: 'R1', pin: '2' }, { ref: 'U1', pin: '7' }] },
      ],
    };
    const text = exportKicadNet(nl, 'Blinky');
    expect(text.startsWith('(export (version "E")')).toBe(true);
    expect(text).toMatch(/\(tstamps "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}"\)/);
    expect(importKicadNet(text)).toEqual(nl);
  });
});

// ---------------------------------------------------------------- Eagle

describe('Eagle library', () => {
  const { footprints, symbols } = importEagleLbr(fixture('mini.lbr'));
  const fp = (n: string) => footprints.find((f) => f.name === n)!;

  test('packages become footprints (padless packages skipped)', () => {
    expect(footprints.map((f) => f.name)).toEqual(['R0805', 'DIL8', 'TO92']);
    expect(footprints.every((f) => f.category === 'Imported (Eagle)')).toBe(true);
    expect(fp('R0805').pads).toEqual([
      { num: '1', x: -0.95, y: 0, shape: 'rect', w: 1.3, h: 1.5, drill: 0, side: 'top' },
      { num: '2', x: 0.95, y: 0, shape: 'roundrect', w: 1.3, h: 1.5, drill: 0, side: 'top' },
    ]);
    expect(fp('R0805').refPos).toEqual({ x: -1, y: 1.2 });
    expect(fp('R0805').prefix).toBe('R');
  });

  test('through-hole pad shapes, holes and silkscreen', () => {
    const d = fp('DIL8');
    const pad = (n: string) => d.pads.find((p) => p.num === n)!;
    expect(pad('1')).toMatchObject({ shape: 'rect', rot: 90, drill: 0.8 });
    expect(pad('2')).toMatchObject({ shape: 'oval', w: 2.616, h: 1.308, rot: 90 }); // auto diameter 0.8 + 2 x 0.254
    expect(pad('5')).toMatchObject({ shape: 'octagon', w: 1.6, h: 1.6 });
    expect(d.pads.find((p) => p.plated === false)).toMatchObject({ drill: 1.2, x: 0, y: 0 });
    expect(d.graphics.filter((g) => g.t === 'arc')).toHaveLength(1);
    const arc = d.graphics.find((g) => g.t === 'arc')!;
    expect(arc).toMatchObject({ x: -5.08, y: 0, r: 0.635, a0: -90, a1: 90 }); // curve=+180: CCW from the lower to the upper end
    const t = fp('TO92');
    expect(t.graphics.some((g) => g.t === 'circle' && g.w === 0.3)).toBe(true); // filled disc
    const tArc = t.graphics.find((g) => g.t === 'arc')!;
    expect(tArc.t === 'arc' && tArc.a1 - tArc.a0).toBeCloseTo(260, 6);
  });

  test('devices map gate pins to package pads', () => {
    expect(symbols.map((s) => s.name)).toEqual(['R-0805', 'NPN', 'LM358N (A)', 'LM358N (B)', 'LM358N (P)', 'GND']);
    const npn = symbols.find((s) => s.name === 'NPN')!;
    expect(npn.footprint).toBe('TO92');
    expect(npn.prefix).toBe('Q');
    expect(npn.pins.map((p) => [p.name, p.num, p.dir, p.len])).toEqual([
      ['B', '2', 0, 2.54],
      ['C', '3', 270, 2.54],
      ['E', '1', 90, 2.54],
    ]);
    expect(npn.graphics.some((g) => g.t === 'line' && g.fill)).toBe(true);
    expect(npn.refPos).toEqual({ x: 5, y: 0 });
    const p = symbols.find((s) => s.name === 'LM358N (P)')!;
    expect(p.pins.map((x) => [x.name, x.num, x.len])).toEqual([
      ['V+', '8', 5.08],
      ['V-', '4', 5.08],
    ]);
    expect(symbols.find((s) => s.name === 'LM358N (A)')!.description).toBe('Dual op-amp');
    const gnd = symbols.find((s) => s.name === 'GND')!;
    expect(gnd).toMatchObject({ power: true, value: 'GND', footprint: '', prefix: '#PWR' });
  });
});

describe('Eagle schematic', () => {
  test('orientation mapping equals Eagle "mirror after rotate" for all 8 rotations', () => {
    const p = { x: 2.54, y: 5.08 };
    for (const rot of ['R0', 'R90', 'R180', 'R270', 'MR0', 'MR90', 'MR180', 'MR270']) {
      const a = +rot.replace(/^M?R/, '');
      const r = rotatePt(p, a);
      const want = rot.startsWith('M') ? { x: -r.x, y: r.y } : r;
      const got = symToWorld({ x: 0, y: 0, ...eagleOrientation(rot) }, p);
      expect(got.x, rot).toBeCloseTo(want.x, 9);
      expect(got.y, rot).toBeCloseTo(want.y, 9);
    }
  });

  const { schematic, footprints, warnings } = importEagleSch(fixture('orient.sch'), LIBRARY);
  const nl = buildNetlist(schematic);

  test('pins land on wire ends for every rotation and mirror', () => {
    const pad: Record<string, string> = { B: '2', C: '3', E: '1' };
    expect(checkStubs(schematic, /^(Q\d+)_([BCE])$/, (s) => pad[s])).toBe(24);
    for (let k = 1; k <= 8; k++) for (const [pin, num] of Object.entries(pad)) expect(nodes(nl, `Q${k}_${pin}`)).toEqual([`Q${k}/${num}`]);
  });

  test('nets split over segments, supply symbols and hidden power gates', () => {
    expect(nodes(nl, 'N$1')).toEqual(['IC1/1', 'R1/1']); // two segments joined by name
    expect(nodes(nl, 'FB')).toEqual(['IC1/5', 'R1/2']);
    expect(nodes(nl, 'GND')).toEqual(['IC1/2', 'IC1/6']);
    expect(nodes(nl, 'V+')).toEqual(['IC1/8']); // unplaced "request" gate -> hidden pins
    expect(nodes(nl, 'V-')).toEqual(['IC1/4']);
    expect(nl.parts.map((p) => `${p.ref}:${p.footprint}`)).toEqual(['IC1:DIL8', 'Q1:TO92', 'Q2:TO92', 'Q3:TO92', 'Q4:TO92', 'Q5:TO92', 'Q6:TO92', 'Q7:TO92', 'Q8:TO92', 'R1:R0805']);
    expect(nl.parts.find((p) => p.ref === 'R1')!.value).toBe('10k');
  });

  test('returns the used packages as footprints and keeps text', () => {
    expect(footprints.map((f) => f.name).sort()).toEqual(['DIL8', 'R0805', 'TO92']);
    expect(schematic.items.some((i) => i.type === 'stext' && i.text === 'Orientation & wiring fixture')).toBe(true);
    expect(warnings).toEqual([]);
    const ids = schematic.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('package names already in the user library are not reused', () => {
    const r = importEagleSch(fixture('orient.sch'), [{ name: 'TO92' }]);
    expect(r.footprints.map((f) => f.name)).toContain('TO92 (mini)');
    expect(symbolsOf(r.schematic).find((s) => s.ref === 'Q1')!.footprint).toBe('TO92 (mini)');
  });
});

// ---------------------------------------------------------------- EasyEDA

describe('EasyEDA', () => {
  const json = JSON.parse(fixture('easyeda_part.json'));

  test('footprint: pads, slots, holes and silkscreen', () => {
    const fp = importEasyedaFootprint(json);
    expect(fp.name).toBe('SOT-23-3_TEST');
    expect(fp.prefix).toBe('Q');
    const pad = (n: string) => fp.pads.find((p) => p.num === n)!;
    expect(pad('1')).toEqual({ num: '1', x: -2.54, y: 0, shape: 'rect', w: 1.016, h: 1.524, drill: 0, side: 'top' });
    expect(pad('2')).toMatchObject({ x: 2.54, y: 0, shape: 'rect', w: 1.016, h: 1.524, rot: 90 });
    expect(pad('3')).toMatchObject({ x: 0, y: -3.81, shape: 'round', w: 1.778, drill: 0.9144 });
    expect(pad('3').side).toBeUndefined();
    expect(pad('4')).toMatchObject({ x: 5.08, y: -3.81, shape: 'oval', w: 3.048, h: 1.524, rot: 90, drill: 0.762, slot: 2.032 });
    expect(pad('5')).toMatchObject({ x: -5.08, y: -3.81, shape: 'rect', w: 1.524, h: 1.524, drill: 0 });
    expect(fp.pads.find((p) => p.plated === false)).toMatchObject({ x: 0, y: 3.81, drill: 1.016 });
    expect(fp.graphics.filter((g) => g.t === 'line')).toEqual([{ t: 'line', w: 0.254, pts: [{ x: -3.81, y: 2.032 }, { x: 3.81, y: 2.032 }] }]); // layer 13 track ignored
    expect(fp.graphics.find((g) => g.t === 'circle')).toMatchObject({ x: -4.064, y: 1.524, r: 0.254 });
    expect(fp.graphics.find((g) => g.t === 'arc')).toMatchObject({ x: 0, y: 2.54, r: 2.54, a0: 0, a1: 180 });
    expect(fp.refPos).toEqual({ x: -2.54, y: 5.08 });
  });

  test('accepts the bare packageDetail / dataStr objects and JSON text', () => {
    const full = importEasyedaFootprint(json);
    expect(importEasyedaFootprint(json.result.packageDetail)).toEqual(full);
    expect(importEasyedaFootprint(JSON.stringify(json))).toEqual(full);
    expect(importEasyedaFootprint(json.result.packageDetail.dataStr).pads).toEqual(full.pads);
    expect(importEasyedaSymbol(json.result.dataStr).pins).toEqual(importEasyedaSymbol(json).pins);
  });

  test('symbol: pins, direction from the pin path, graphics', () => {
    const s = importEasyedaSymbol(json);
    expect(s.name).toBe('TestFET');
    expect(s.prefix).toBe('Q');
    expect(s.footprint).toBe(importEasyedaFootprint(json).name);
    expect(importEasyedaSymbol(json.result.dataStr).footprint).toBe('');
    expect(s.pins).toEqual([
      { num: '1', name: 'G', x: -5.08, y: 0, dir: 0, len: 2.54 },
      { num: '2', name: 'D', x: 2.54, y: 5.08, dir: 270, len: 2.54 },
      { num: '3', name: 'S', x: 2.54, y: -5.08, dir: 90, len: 2.54 },
    ]);
    expect(s.graphics.find((g) => g.t === 'rect')).toEqual({ t: 'rect', x0: -1.27, y0: -3.81, x1: 1.27, y1: 3.81, w: 0.254 });
    expect(s.graphics.filter((g) => g.t === 'line').map((g) => g.t === 'line' && !!g.fill)).toEqual([false, true]);
    expect(s.graphics.find((g) => g.t === 'circle')).toMatchObject({ x: 0, y: 0, r: 0.508 });
    expect(s.graphics.find((g) => g.t === 'arc')).toMatchObject({ x: 0, y: 0, r: 1.27, a0: 0, a1: 180 });
    // every symbol pin has a pad on the footprint
    const pads = new Set(importEasyedaFootprint(json).pads.map((p) => p.num));
    expect(s.pins.every((p) => pads.has(p.num))).toBe(true);
  });
});
