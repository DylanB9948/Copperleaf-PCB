// Built-in schematic symbols (original artwork, MIT). Pins sit on a 2.54 mm
// grid. Pin numbers match the pad numbers of each symbol's default footprint,
// so "Update PCB" connects everything correctly.
import type { Pt } from '../model/types';
import type { SymbolDef, SymGraphic, SymPin } from './types';

const P = 2.54;

function pin(num: string | number, name: string, x: number, y: number, dir: number, len: number): SymPin {
  return { num: String(num), name, x, y, dir, len };
}

function line(...c: number[]): SymGraphic {
  const pts: Pt[] = [];
  for (let i = 0; i < c.length; i += 2) pts.push({ x: c[i], y: c[i + 1] });
  return { t: 'line', pts };
}

function thick(w: number, ...c: number[]): SymGraphic {
  return { ...(line(...c) as { t: 'line'; pts: Pt[] }), w };
}

function poly(...c: number[]): SymGraphic {
  const g = line(...c) as { t: 'line'; pts: Pt[]; fill?: boolean };
  g.fill = true;
  return g;
}

function rect(x0: number, y0: number, x1: number, y1: number, fill = false): SymGraphic {
  return { t: 'rect', x0, y0, x1, y1, fill };
}

function circ(x: number, y: number, r: number, fill = false): SymGraphic {
  return { t: 'circle', x, y, r, fill };
}

function arcG(x: number, y: number, r: number, a0: number, a1: number): SymGraphic {
  return { t: 'arc', x, y, r, a0, a1 };
}

function text(x: number, y: number, t: string, size = 1.27): SymGraphic {
  return { t: 'text', x, y, text: t, size };
}

function r3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function base(name: string, category: string, prefix: string, value: string, footprint: string, description: string, graphics: SymGraphic[], pins: SymPin[], extra: Partial<SymbolDef> = {}): SymbolDef {
  return { name, category, prefix, value, footprint, description, graphics, pins, refPos: { x: 0, y: 2.8 }, valuePos: { x: 0, y: -2.8 }, ...extra };
}

/** Two pins at x = ±5.08 reaching inward to ±inner. */
function twoPin(inner: number, n1 = '1', n2 = '2'): SymPin[] {
  return [pin(n1, '', -2 * P, 0, 0, 2 * P - inner), pin(n2, '', 2 * P, 0, 180, 2 * P - inner)];
}

function arrow(x0: number, y0: number, x1: number, y1: number): SymGraphic[] {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const l = Math.hypot(dx, dy);
  const ux = dx / l;
  const uy = dy / l;
  const bx = x1 - ux * 0.6;
  const by = y1 - uy * 0.6;
  return [line(x0, y0, bx, by), poly(x1, y1, bx - uy * 0.3, by + ux * 0.3, bx + uy * 0.3, by - ux * 0.3)];
}

/** Small diode glyph centred at (mx, my), conducting in direction (ux, uy). */
function diodeGlyph(mx: number, my: number, ux: number, uy: number, s = 0.7): SymGraphic[] {
  const l = Math.hypot(ux, uy);
  const dx = ux / l;
  const dy = uy / l;
  const tx = mx + dx * s;
  const ty = my + dy * s;
  const bx = mx - dx * s;
  const by = my - dy * s;
  const px = -dy * s;
  const py = dx * s;
  return [poly(r3(tx), r3(ty), r3(bx + px), r3(by + py), r3(bx - px), r3(by - py)), line(r3(tx + px), r3(ty + py), r3(tx - px), r3(ty - py))];
}

function ic(name: string, n: number, footprint: string, value: string, names?: string[]): SymbolDef {
  const half = n / 2;
  const top = ((half - 1) * P) / 2;
  const pins: SymPin[] = [];
  for (let i = 0; i < half; i++) pins.push(pin(i + 1, names?.[i] ?? String(i + 1), -7.62, top - i * P, 0, P));
  for (let i = 0; i < half; i++) pins.push(pin(n - i, names?.[n - i - 1] ?? String(n - i), 7.62, top - i * P, 180, P));
  const h = top + P;
  return base(name, 'ICs', 'U', value, footprint, `Generic ${n}-pin IC (DIP pin order)`, [rect(-5.08, h, 5.08, -h)], pins, {
    showPinNames: !!names,
    showPinNumbers: true,
    refPos: { x: 0, y: h + 1.4 },
    valuePos: { x: 0, y: -h - 1.4 },
  });
}

type PinSpec = readonly [number | string, string] | null;

/**
 * Rectangular box symbol. Left pins point right into the body, right pins
 * point left, top/bottom pins vertical. `null` entries leave a gap.
 */
function box(name: string, category: string, prefix: string, value: string, footprint: string, description: string, left: PinSpec[], right: PinSpec[], top: PinSpec[] = [], bottom: PinSpec[] = [], extraG: SymGraphic[] = []): SymbolDef {
  const rows = Math.max(left.length, right.length, 1);
  const y0 = (rows - 1) * 1.27;
  const len = (l: PinSpec[]) => Math.max(0, ...l.map((p) => (p ? p[1].length : 0)));
  const tb = Math.max(top.length, bottom.length);
  const tbChars = Math.max(0, ...[...top, ...bottom].map((p) => (p ? p[1].length : 0)));
  const need = Math.max(((len(left) + len(right)) * 0.95 + 2.5) / 2, tb ? ((tb - 1) * P) / 2 + Math.max(2.54, tbChars * 0.5) : 0, 5.08);
  const hw = Math.ceil(need / P - 1e-9) * P;
  const h = y0 + P + (tb ? P : 0);
  const pins: SymPin[] = [];
  left.forEach((p, i) => p && pins.push(pin(p[0], p[1], r3(-hw - P), r3(y0 - i * P), 0, P)));
  right.forEach((p, i) => p && pins.push(pin(p[0], p[1], r3(hw + P), r3(y0 - i * P), 180, P)));
  top.forEach((p, i) => p && pins.push(pin(p[0], p[1], r3((i - (top.length - 1) / 2) * P), r3(h + P), 270, P)));
  bottom.forEach((p, i) => p && pins.push(pin(p[0], p[1], r3((i - (bottom.length - 1) / 2) * P), r3(-h - P), 90, P)));
  const yt = h + (top.length ? P : 0);
  const yb = h + (bottom.length ? P : 0);
  return base(name, category, prefix, value, footprint, description, [rect(r3(-hw), r3(h), r3(hw), r3(-h)), ...extraG], pins, {
    showPinNames: true,
    showPinNumbers: true,
    refPos: { x: 0, y: r3(yt + 1.4) },
    valuePos: { x: 0, y: r3(-yb - 1.4) },
  });
}

/** Box symbol with pins in physical DIP order: 1..n/2 down the left, n..n/2+1 down the right. */
function dipBox(name: string, category: string, footprint: string, description: string, names: string[], prefix = 'U', value = name, bottom: PinSpec[] = []): SymbolDef {
  const n = names.length;
  const half = n / 2;
  const left: PinSpec[] = [];
  const right: PinSpec[] = [];
  for (let i = 0; i < half; i++) left.push([i + 1, names[i]]);
  for (let i = 0; i < half; i++) right.push([n - i, names[n - i - 1]]);
  return box(name, category, prefix, value, footprint, description, left, right, [], bottom);
}

function connector(n: number): SymbolDef {
  const top = ((n - 1) * P) / 2;
  const pins: SymPin[] = [];
  for (let i = 0; i < n; i++) pins.push(pin(i + 1, String(i + 1), -5.08, top - i * P, 0, P));
  const g: SymGraphic[] = [rect(-2.54, top + 1.27, 1.27, -top - 1.27)];
  for (let i = 0; i < n; i++) g.push(rect(-2.54, top - i * P + 0.25, -1.27, top - i * P - 0.25, true));
  return base(`Connector 1x${n}`, 'Connectors', 'J', `Conn_1x${n}`, `Header 1x${n}`, `${n}-pin connector / header`, g, pins, {
    showPinNumbers: true,
    refPos: { x: -0.6, y: top + 2.6 },
    valuePos: { x: -0.6, y: -top - 2.6 },
  });
}

function connector2(n: number): SymbolDef {
  const top = (n - 1) * 1.27;
  const pins: SymPin[] = [];
  const g: SymGraphic[] = [rect(-2.54, r3(top + 1.27), 2.54, r3(-top - 1.27))];
  for (let i = 0; i < n; i++) {
    const y = r3(top - i * P);
    pins.push(pin(2 * i + 1, String(2 * i + 1), -5.08, y, 0, P), pin(2 * i + 2, String(2 * i + 2), 5.08, y, 180, P));
    g.push(rect(-2.54, r3(y + 0.25), -1.27, r3(y - 0.25), true), rect(1.27, r3(y + 0.25), 2.54, r3(y - 0.25), true));
  }
  return base(`Connector 2x${n}`, 'Connectors', 'J', `Conn_2x${n}`, `Header 2x${n}`, `${2 * n}-pin dual-row connector / header (odd pins left, even pins right)`, g, pins, {
    showPinNumbers: true,
    refPos: { x: 0, y: r3(top + 2.6) },
    valuePos: { x: 0, y: r3(-top - 2.6) },
  });
}

type PowerStyle = 'gnd' | 'up' | 'down' | 'agnd' | 'earth' | 'chassis';

function power(name: string, style: PowerStyle | boolean): SymbolDef {
  const st: PowerStyle = style === true ? 'gnd' : style === false ? 'up' : style;
  const down = st !== 'up';
  const gndLines = [line(0, 0, 0, -1.27), line(-1.27, -1.27, 1.27, -1.27), line(-0.76, -1.78, 0.76, -1.78), line(-0.25, -2.29, 0.25, -2.29)];
  let g: SymGraphic[];
  let desc: string;
  switch (st) {
    case 'gnd':
      g = gndLines;
      desc = name === 'GND' ? 'Ground connection' : `Ground net ${name}`;
      break;
    case 'agnd':
      g = [line(0, 0, 0, -1.27), line(-1.27, -1.27, 1.27, -1.27, 0, -2.54, -1.27, -1.27)];
      desc = `Analog ground net ${name}`;
      break;
    case 'earth':
      g = [...gndLines, circ(0, -1.5, 1.9)];
      desc = `Protective earth net ${name}`;
      break;
    case 'chassis':
      g = [line(0, 0, 0, -1.27), line(-1.27, -1.27, 1.27, -1.27), line(-1.27, -1.27, -1.9, -2.3), line(0, -1.27, -0.63, -2.3), line(1.27, -1.27, 0.64, -2.3)];
      desc = `Chassis ground net ${name}`;
      break;
    case 'down':
      g = [line(0, 0, 0, -1.27), line(-1.27, -1.27, 1.27, -1.27)];
      desc = `Power supply net ${name}`;
      break;
    default:
      g = [line(0, 0, 0, 1.27), line(-1.27, 1.27, 1.27, 1.27)];
      desc = `Power supply net ${name}`;
  }
  return base(name, 'Power', '#PWR', name, '', desc, g, [pin(1, name, 0, 0, down ? 270 : 90, 0)], {
    power: true,
    refPos: { x: 0, y: down ? 2 : -2 },
    valuePos: { x: 0, y: down ? (st === 'earth' ? -4.2 : -3.4) : 2.6 },
  });
}

interface TrOpts {
  name: string;
  value: string;
  fp: string;
  nums: [string, string, string]; // base/gate, collector/drain, emitter/source
  desc: string;
}

function bjt(pnp: boolean, o?: TrOpts): SymbolDef {
  const g: SymGraphic[] = [{ t: 'circle', x: 0.635, y: 0, r: 3.2 }, line(-1.016, 1.778, -1.016, -1.778), line(-1.016, 0.762, 2.54, 2.54), line(-1.016, -0.762, 2.54, -2.54)];
  g[1] = { ...(g[1] as { t: 'line'; pts: Pt[] }), w: 0.4 };
  g.push(pnp ? poly(-0.2, -1.17, 0.784, -1.214, 0.426, -1.93) : poly(2.3, -2.42, 1.674, -1.66, 1.316, -2.376));
  const [b, c, e] = o?.nums ?? ['2', '3', '1'];
  return base(o?.name ?? (pnp ? 'PNP transistor' : 'NPN transistor'), 'Transistors', 'Q', o?.value ?? (pnp ? '2N3906' : '2N3904'), o?.fp ?? 'TO-92', o?.desc ?? `${pnp ? 'PNP' : 'NPN'} bipolar transistor (TO-92 pinout E-B-C)`, g, [pin(b, 'B', -5.08, 0, 0, 4.064), pin(c, 'C', 2.54, 5.08, 270, 2.54), pin(e, 'E', 2.54, -5.08, 90, 2.54)], {
    refPos: { x: 5.3, y: 1 },
    valuePos: { x: 5.3, y: -1 },
  });
}

function mosfet(p: boolean, o?: TrOpts): SymbolDef {
  const g: SymGraphic[] = [
    { t: 'circle', x: 0.5, y: 0, r: 3.3 },
    line(-1.778, -1.905, -1.778, 1.905),
    { t: 'line', pts: [{ x: -1.016, y: 1.27 }, { x: -1.016, y: 1.905 }], w: 0.4 },
    { t: 'line', pts: [{ x: -1.016, y: -0.32 }, { x: -1.016, y: 0.32 }], w: 0.4 },
    { t: 'line', pts: [{ x: -1.016, y: -1.27 }, { x: -1.016, y: -1.905 }], w: 0.4 },
    line(-1.016, 1.588, 2.54, 1.588, 2.54, 2.54),
    line(-1.016, -1.588, 2.54, -1.588, 2.54, -2.54),
    line(-1.016, 0, 0.762, 0, 0.762, -1.588),
    p ? poly(0.4, 0, -0.5, 0.4, -0.5, -0.4) : poly(-0.9, 0, 0, 0.4, 0, -0.4),
  ];
  const [gt, d, s] = o?.nums ?? ['1', '2', '3'];
  return base(o?.name ?? (p ? 'P-channel MOSFET' : 'N-channel MOSFET'), 'Transistors', 'Q', o?.value ?? (p ? 'IRF9540' : 'IRLZ44N'), o?.fp ?? 'TO-220 vertical', o?.desc ?? `${p ? 'P' : 'N'}-channel MOSFET (TO-220 pinout G-D-S)`, g, [pin(gt, 'G', -5.08, 0, 0, 3.302), pin(d, 'D', 2.54, 5.08, 270, 2.54), pin(s, 'S', 2.54, -5.08, 90, 2.54)], {
    refPos: { x: 5.3, y: 1 },
    valuePos: { x: 5.3, y: -1 },
  });
}

/** Vertical thyristor-style symbol: anode/MT2 top, cathode/MT1 bottom, gate lower left. */
function thyristor(name: string, value: string, desc: string, triac: boolean, nTop: string, nBot: string, nGate: string, topName: string, botName: string): SymbolDef {
  const g: SymGraphic[] = triac
    ? [line(-2.54, 1.27, 2.54, 1.27), line(-2.54, -1.27, 2.54, -1.27), poly(-2.3, 1.27, -0.1, 1.27, -1.2, -1.27), poly(0.1, -1.27, 2.3, -1.27, 1.2, 1.27), line(-2.54, -2.54, -1.2, -1.27)]
    : [poly(-1.27, 1.27, 1.27, 1.27, 0, -1.27), line(-1.27, -1.27, 1.27, -1.27), line(-2.54, -2.54, -0.6, -1.27)];
  return base(name, 'Transistors', 'Q', value, 'TO-220 vertical', desc, g, [pin(nTop, topName, 0, 5.08, 270, 3.81), pin(nBot, botName, 0, -5.08, 90, 3.81), pin(nGate, 'G', -5.08, -2.54, 0, 2.54)], {
    refPos: { x: 4.2, y: 1 },
    valuePos: { x: 4.2, y: -1 },
  });
}

function relaySpdt(): SymbolDef {
  const g: SymGraphic[] = [rect(-6.35, 2.54, -3.81, -2.54), line(-6.35, -1.27, -3.81, 1.27), line(-3.81, 0, -2.0, 0), line(-1.0, 0, 0.6, 0), line(2.54, -2.54, 0.4, 2.2), circ(0, 2.54, 0.35), circ(5.08, 2.54, 0.35), circ(2.54, -2.54, 0.35)];
  return base('Relay (SPDT)', 'Relays', 'K', 'SRD-05VDC-SL-C', 'Relay Songle SRD (SPDT)', 'Single-pole changeover relay (Songle SRD pinout: 1 COM, 2/5 coil, 3 NC, 4 NO)', g, [pin(2, 'A1', -5.08, 5.08, 270, 2.54), pin(5, 'A2', -5.08, -5.08, 90, 2.54), pin(1, 'COM', 2.54, -5.08, 90, 2.54), pin(3, 'NC', 0, 5.08, 270, 2.54), pin(4, 'NO', 5.08, 5.08, 270, 2.54)], {
    showPinNumbers: true,
    refPos: { x: 8.4, y: 1 },
    valuePos: { x: 8.4, y: -1.4 },
  });
}

function relayDpdt(): SymbolDef {
  const g: SymGraphic[] = [rect(-6.35, 2.54, -3.81, -2.54), line(-6.35, -1.27, -3.81, 1.27), line(-3.81, 0, -2.0, 0), line(-1.0, 0, 0.6, 0), line(2.0, 0, 6.0, 0)];
  for (const dx of [0, 7.62]) g.push(line(2.54 + dx, -2.54, 0.4 + dx, 2.2), circ(dx, 2.54, 0.35), circ(5.08 + dx, 2.54, 0.35), circ(2.54 + dx, -2.54, 0.35));
  return base('Relay (DPDT)', 'Relays', 'K', 'HK19F-DC5V', 'Relay HK19F (DPDT)', 'Double-pole changeover relay (HK19F / G5V-2 pinout: 1/16 coil, 4/13 COM, 6/11 NC, 8/9 NO)', g, [
    pin(1, 'A1', -5.08, 5.08, 270, 2.54),
    pin(16, 'A2', -5.08, -5.08, 90, 2.54),
    pin(4, 'COM1', 2.54, -5.08, 90, 2.54),
    pin(6, 'NC1', 0, 5.08, 270, 2.54),
    pin(8, 'NO1', 5.08, 5.08, 270, 2.54),
    pin(13, 'COM2', 10.16, -5.08, 90, 2.54),
    pin(11, 'NC2', 7.62, 5.08, 270, 2.54),
    pin(9, 'NO2', 12.7, 5.08, 270, 2.54),
  ], {
    showPinNumbers: true,
    refPos: { x: 16, y: 1 },
    valuePos: { x: 16, y: -1.4 },
  });
}

function dipSwitchSym(n: number): SymbolDef {
  const top = (n - 1) * 1.27;
  const pins: SymPin[] = [];
  const g: SymGraphic[] = [rect(-3.81, r3(top + 1.9), 3.81, r3(-top - 1.9))];
  for (let k = 0; k < n; k++) {
    const y = r3(top - k * P);
    pins.push(pin(k + 1, '', -5.08, y, 0, P - 0.5), pin(2 * n - k, '', 5.08, y, 180, P - 0.5));
    g.push(circ(-2.032, y, 0.5), circ(2.032, y, 0.5), line(-1.6, r3(y + 0.25), 2.0, r3(y + 1.1)));
  }
  return base(`DIP switch ${n}`, 'Switches', 'SW', '', `DIP switch ${n}`, `${n}-way DIP switch (switch k: pin k to pin ${2 * n + 1}-k)`, g, pins, {
    showPinNumbers: true,
    refPos: { x: 0, y: r3(top + 3.2) },
    valuePos: { x: 0, y: r3(-top - 3.2) },
  });
}

const DIODE_TRI = poly(-1.27, 1.27, -1.27, -1.27, 1.27, 0);
const diodePins = (): SymPin[] => twoPin(1.27, '2', '1').reverse();

export function buildSymbols(): SymbolDef[] {
  const s: SymbolDef[] = [];
  // ---------------------------------------------------------------- passives
  s.push(base('Resistor', 'Passives', 'R', '10k', 'Resistor 400 mil', 'Resistor', [rect(-2.54, 1.016, 2.54, -1.016)], twoPin(2.54)));
  s.push(
    base('Potentiometer', 'Passives', 'RV', '10k', 'Trimmer pot (3386)', 'Potentiometer / trimmer (pin 2 = wiper)', [rect(-2.54, 1.016, 2.54, -1.016), ...arrow(0, -2.6, 0, -1.1)], [...twoPin(2.54, '1', '3'), pin(2, 'W', 0, -5.08, 90, 2.48)], { valuePos: { x: 3.4, y: -3.2 } }),
  );
  s.push(base('Capacitor', 'Passives', 'C', '100nF', 'Ceramic cap 2.54mm', 'Non-polarised capacitor', [{ t: 'line', pts: [{ x: -0.635, y: 2.032 }, { x: -0.635, y: -2.032 }], w: 0.35 }, { t: 'line', pts: [{ x: 0.635, y: 2.032 }, { x: 0.635, y: -2.032 }], w: 0.35 }], twoPin(0.635), { refPos: { x: 0, y: 3.4 }, valuePos: { x: 0, y: -3.4 } }));
  s.push(
    base('Capacitor (polarised)', 'Passives', 'C', '100uF', 'Electrolytic 5mm (2mm)', 'Electrolytic / tantalum capacitor (pin 1 = +)', [{ t: 'line', pts: [{ x: -0.635, y: 2.032 }, { x: -0.635, y: -2.032 }], w: 0.35 }, { t: 'arc', x: 2.9, y: 0, r: 2.3, a0: 150, a1: 210, w: 0.35 }, text(-2, 1.9, '+')], twoPin(0.635).map((p, i) => (i ? { ...p, len: 4.48 } : p)), {
      refPos: { x: 0, y: 3.4 },
      valuePos: { x: 0, y: -3.4 },
    }),
  );
  s.push(base('Inductor', 'Passives', 'L', '10uH', 'Resistor 400 mil', 'Inductor / choke', [0, 1, 2, 3].map((i): SymGraphic => ({ t: 'arc', x: -1.905 + i * 1.27, y: 0, r: 0.635, a0: 0, a1: 180 })), twoPin(2.54)));
  s.push(base('Fuse', 'Passives', 'F', '1A', 'Resistor 400 mil', 'Fuse', [rect(-2.54, 0.762, 2.54, -0.762), line(-2.54, 0, 2.54, 0)], twoPin(2.54)));
  s.push(base('Crystal', 'Passives', 'Y', '16MHz', 'Crystal HC-49', 'Quartz crystal', [rect(-0.762, 1.778, 0.762, -1.778), line(-1.27, 1.524, -1.27, -1.524), line(1.27, 1.524, 1.27, -1.524)], twoPin(1.27), { refPos: { x: 0, y: 3.2 }, valuePos: { x: 0, y: -3.2 } }));
  s.push(base('Thermistor (NTC)', 'Passives', 'TH', '10k', 'Ceramic cap 2.54mm', 'NTC thermistor', [rect(-2.54, 1.016, 2.54, -1.016), line(-3.0, -2.03, -2.03, -2.03, 2.03, 2.03), text(3.2, -2.0, 't°', 1.0)], twoPin(2.54), { refPos: { x: 0, y: 3.2 }, valuePos: { x: 0, y: -3.4 } }));
  s.push(base('LDR (photoresistor)', 'Passives', 'R', 'GL5528', 'LDR 5mm', 'Light dependent resistor', [rect(-2.54, 1.016, 2.54, -1.016), ...arrow(-2.0, 3.4, -0.6, 1.5), ...arrow(-0.6, 3.4, 0.8, 1.5)], twoPin(2.54), { refPos: { x: 0, y: 4.4 } }));
  s.push(base('Varistor', 'Passives', 'RV', '14D471K', 'Ceramic cap 5.08mm', 'Metal-oxide varistor (MOV)', [rect(-2.54, 1.016, 2.54, -1.016), line(-3.0, -2.03, -2.03, -2.03, 2.03, 2.03), text(3.0, 1.9, 'U', 1.0)], twoPin(2.54), { refPos: { x: 0, y: 3.2 }, valuePos: { x: 0, y: -3.4 } }));
  s.push(base('Ferrite bead', 'Passives', 'FB', '600R@100MHz', 'Ferrite bead 0805', 'Ferrite bead', [line(-2.8, -0.4, -1.6, 1.6, 2.8, 0.4, 1.6, -1.6, -2.8, -0.4)], twoPin(2.03), { refPos: { x: 0, y: 3.0 }, valuePos: { x: 0, y: -3.0 } }));
  s.push(base('Inductor (SMD power)', 'Passives', 'L', '22uH', 'Inductor SMD 6x6', 'Power inductor (SMD 6x6 default)', [0, 1, 2, 3].map((i): SymGraphic => arcG(-1.905 + i * 1.27, 0, 0.635, 0, 180)), twoPin(2.54)));
  s.push(base('Crystal (4-pin)', 'Passives', 'Y', '16MHz', 'Crystal SMD 3225 (4-pad)', 'Quartz crystal in 4-pad SMD case (1/3 crystal, 2/4 case ground)', [rect(-0.762, 1.778, 0.762, -1.778), line(-1.27, 1.524, -1.27, -1.524), line(1.27, 1.524, 1.27, -1.524), line(-2.54, 2.54, 2.54, 2.54), line(-2.54, -2.54, 2.54, -2.54)], [...twoPin(1.27, '1', '3'), pin(4, 'GND', 0, 5.08, 270, 2.54), pin(2, 'GND', 0, -5.08, 90, 2.54)], { showPinNumbers: true, refPos: { x: 4.6, y: 3.2 }, valuePos: { x: 4.6, y: -3.2 } }));
  s.push(box('Oscillator', 'Passives', 'X', '16MHz', 'Oscillator SMD 7050', 'Crystal oscillator, 4-pad SMD (1 EN, 2 GND, 3 OUT, 4 VCC)', [[1, 'EN']], [[3, 'OUT']], [[4, 'VCC']], [[2, 'GND']]));
  s.push(base('Transformer', 'Passives', 'T', '', 'Header 1x4', 'Two-winding transformer (1-2 primary, 3-4 secondary); assign a real footprint', [
    ...[0, 1, 2, 3].map((i): SymGraphic => arcG(-2.54, 1.905 - i * 1.27, 0.635, -90, 90)),
    ...[0, 1, 2, 3].map((i): SymGraphic => arcG(2.54, 1.905 - i * 1.27, 0.635, 90, 270)),
    line(-0.4, 2.8, -0.4, -2.8),
    line(0.4, 2.8, 0.4, -2.8),
  ], [pin(1, '', -5.08, 2.54, 0, 2.54), pin(2, '', -5.08, -2.54, 0, 2.54), pin(3, '', 5.08, 2.54, 180, 2.54), pin(4, '', 5.08, -2.54, 180, 2.54)], { showPinNumbers: true, refPos: { x: 0, y: 4.2 }, valuePos: { x: 0, y: -4.2 } }));

  // ---------------------------------------------------------------- diodes
  const tri = DIODE_TRI;
  s.push(base('Diode', 'Diodes', 'D', '1N4148', 'Diode DO-35', 'Diode (pin 1 = cathode, right)', [tri, line(1.27, 1.27, 1.27, -1.27)], twoPin(1.27, '2', '1').reverse()));
  s.push(base('Zener diode', 'Diodes', 'D', 'BZX55C5V1', 'Diode DO-35', 'Zener diode (pin 1 = cathode)', [tri, line(0.76, 1.6, 1.27, 1.27, 1.27, -1.27, 1.78, -1.6)], twoPin(1.27, '2', '1').reverse()));
  s.push(base('LED', 'Diodes', 'D', 'RED', 'LED 5mm', 'Light-emitting diode (pin 1 = cathode, right)', [tri, line(1.27, 1.27, 1.27, -1.27), ...arrow(-0.3, 1.6, 0.9, 2.8), ...arrow(0.7, 1.6, 1.9, 2.8)], twoPin(1.27, '2', '1').reverse(), { refPos: { x: 0, y: 3.8 } }));
  s.push(base('Schottky diode', 'Diodes', 'D', '1N5819', 'Diode DO-41', 'Schottky diode (pin 1 = cathode, right)', [tri, line(0.6, 0.9, 0.6, 1.27, 1.27, 1.27, 1.27, -1.27, 1.94, -1.27, 1.94, -0.9)], diodePins()));
  s.push(base('TVS diode', 'Diodes', 'D', 'SMAJ5.0A', 'SMA (DO-214AC)', 'Unidirectional TVS diode (pin 1 = cathode, right)', [tri, line(1.0, 1.8, 1.27, 1.27, 1.27, -1.27, 1.54, -1.8)], diodePins()));
  s.push(base('TVS diode (bidirectional)', 'Diodes', 'D', 'SMAJ5.0CA', 'SMA (DO-214AC)', 'Bidirectional TVS diode', [poly(-2.54, 1.27, -2.54, -1.27, 0, 0), poly(2.54, 1.27, 2.54, -1.27, 0, 0), line(-0.3, 1.6, 0, 1.27, 0, -1.27, 0.3, -1.6)], twoPin(2.54)));
  {
    const s2 = Math.SQRT1_2;
    const g: SymGraphic[] = [line(0, 5.08, 5.08, 0, 0, -5.08, -5.08, 0, 0, 5.08), ...diodeGlyph(2.54, 2.54, s2, -s2), ...diodeGlyph(2.54, -2.54, s2, s2), ...diodeGlyph(-2.54, 2.54, s2, s2), ...diodeGlyph(-2.54, -2.54, s2, -s2), text(6.4, 1.3, '+', 1.4), text(-6.4, 1.3, '−', 1.4)];
    s.push(base('Bridge rectifier', 'Diodes', 'D', 'DB107', 'Bridge rectifier DIP-4 (DB10x)', 'Full-wave bridge rectifier (1 = +, 2/4 = AC, 3 = -)', g, [pin(1, '+', 7.62, 0, 180, 2.54), pin(3, '-', -7.62, 0, 0, 2.54), pin(2, '~', 0, 7.62, 270, 2.54), pin(4, '~', 0, -7.62, 90, 2.54)], { showPinNumbers: true, refPos: { x: 5.2, y: 5.2 }, valuePos: { x: 5.4, y: -5.2 } }));
  }
  s.push(base('Photodiode', 'Diodes', 'D', 'BPW34', 'LED 5mm', 'Photodiode (pin 1 = cathode, right)', [tri, line(1.27, 1.27, 1.27, -1.27), ...arrow(1.9, 3.0, 0.7, 1.6), ...arrow(0.9, 3.0, -0.3, 1.6)], diodePins(), { refPos: { x: 0, y: 4.0 } }));
  s.push(base('LED bicolour (3-pin)', 'Diodes', 'D', 'RED/GREEN', 'LED 5mm bicolour (3-pin)', 'Bicolour LED, common cathode (1 = anode 1, 2 = cathode, 3 = anode 2)', [poly(-1.27, 3.81, -1.27, 1.27, 1.27, 2.54), line(1.27, 3.81, 1.27, 1.27), poly(-1.27, -1.27, -1.27, -3.81, 1.27, -2.54), line(1.27, -1.27, 1.27, -3.81), line(1.27, 2.54, 2.54, 2.54, 2.54, -2.54, 1.27, -2.54)], [pin(1, 'A1', -5.08, 2.54, 0, 3.81), pin(3, 'A2', -5.08, -2.54, 0, 3.81), pin(2, 'K', 5.08, 0, 180, 2.54)], { showPinNumbers: true, refPos: { x: 0, y: 5.2 }, valuePos: { x: 0, y: -5.2 } }));
  {
    const leds = (common: 'A' | 'K'): SymGraphic[] => {
      const out: SymGraphic[] = [];
      for (const y of [2.54, 0, -2.54]) out.push(...diodeGlyph(0, y, common === 'A' ? -1 : 1, 0, 0.8));
      return out;
    };
    s.push(box('RGB LED (common anode)', 'Diodes', 'D', 'RGB', 'LED 5mm RGB (4-pin)', 'RGB LED, common anode (1 = R cathode, 2 = common anode, 3 = G, 4 = B)', [[1, 'R'], [3, 'G'], [4, 'B']], [null, [2, 'A'], null], [], [], leds('A')));
    s.push(box('RGB LED (common cathode)', 'Diodes', 'D', 'RGB', 'LED 5mm RGB (4-pin)', 'RGB LED, common cathode (1 = R anode, 2 = common cathode, 3 = G, 4 = B)', [[1, 'R'], [3, 'G'], [4, 'B']], [null, [2, 'K'], null], [], [], leds('K')));
  }
  s.push(box('WS2812B', 'Diodes', 'D', 'WS2812B', 'WS2812B (5050)', 'Addressable RGB LED (WS2812B / SK6812), 5050', [[4, 'DIN']], [[2, 'DOUT']], [[1, 'VDD']], [[3, 'VSS']]));
  s.push(box('7-segment (common cathode)', 'Displays', 'DS', '5161AS', '7-segment 0.56in (1 digit)', 'Single-digit 7-segment display, common cathode', [[7, 'a'], [6, 'b'], [4, 'c'], [2, 'd'], [1, 'e'], [9, 'f'], [10, 'g'], [5, 'DP']], [[3, 'K'], [8, 'K']]));
  s.push(box('7-segment (common anode)', 'Displays', 'DS', '5161BS', '7-segment 0.56in (1 digit)', 'Single-digit 7-segment display, common anode', [[7, 'a'], [6, 'b'], [4, 'c'], [2, 'd'], [1, 'e'], [9, 'f'], [10, 'g'], [5, 'DP']], [[3, 'A'], [8, 'A']]));
  {
    const left: PinSpec[] = [];
    const right: PinSpec[] = [];
    for (let k = 1; k <= 10; k++) {
      left.push([k, `A${k}`]);
      right.push([21 - k, `K${k}`]);
    }
    s.push(box('LED bar graph 10', 'Displays', 'D', 'LED bar', 'LED bar graph 10', '10-segment LED bar graph (segment k: anode pin k, cathode pin 21-k)', left, right));
  }

  // ---------------------------------------------------------------- transistors
  s.push(bjt(false), bjt(true), mosfet(false), mosfet(true));
  s.push(bjt(false, { name: 'NPN transistor (SOT-23)', value: 'MMBT3904', fp: 'SOT-23', nums: ['1', '3', '2'], desc: 'NPN bipolar transistor, SOT-23 (1 B, 2 E, 3 C)' }));
  s.push(bjt(true, { name: 'PNP transistor (SOT-23)', value: 'MMBT3906', fp: 'SOT-23', nums: ['1', '3', '2'], desc: 'PNP bipolar transistor, SOT-23 (1 B, 2 E, 3 C)' }));
  s.push(mosfet(false, { name: 'N-channel MOSFET (SOT-23)', value: 'AO3400', fp: 'SOT-23', nums: ['1', '3', '2'], desc: 'N-channel MOSFET, SOT-23 (1 G, 2 S, 3 D)' }));
  s.push(mosfet(true, { name: 'P-channel MOSFET (SOT-23)', value: 'AO3401', fp: 'SOT-23', nums: ['1', '3', '2'], desc: 'P-channel MOSFET, SOT-23 (1 G, 2 S, 3 D)' }));
  {
    const d = bjt(false, { name: 'NPN Darlington', value: 'TIP120', fp: 'TO-220 vertical', nums: ['1', '2', '3'], desc: 'NPN Darlington transistor (TO-220: 1 B, 2 C, 3 E)' });
    d.graphics.push(thick(0.4, -1.6, 1.4, -1.6, -1.4));
    s.push(d);
  }
  s.push(
    base('N-channel JFET', 'Transistors', 'Q', 'J113', 'TO-92', 'N-channel JFET (J111-J113 TO-92: 1 D, 2 S, 3 G)', [circ(0.635, 0, 3.2), thick(0.4, -1.016, 1.778, -1.016, -1.778), line(-1.016, 1.27, 2.54, 1.27, 2.54, 2.54), line(-1.016, -1.27, 2.54, -1.27, 2.54, -2.54), poly(-1.1, 0, -1.9, 0.4, -1.9, -0.4)], [pin(3, 'G', -5.08, 0, 0, 4.064), pin(1, 'D', 2.54, 5.08, 270, 2.54), pin(2, 'S', 2.54, -5.08, 90, 2.54)], {
      refPos: { x: 5.3, y: 1 },
      valuePos: { x: 5.3, y: -1 },
    }),
  );
  s.push(thyristor('Triac', 'BT136', 'Triac (TO-220: 1 MT1, 2 MT2, 3 gate)', true, '2', '1', '3', 'MT2', 'MT1'));
  s.push(thyristor('SCR (thyristor)', 'BT151', 'Silicon controlled rectifier (TO-220: 1 K, 2 A, 3 gate)', false, '2', '1', '3', 'A', 'K'));
  s.push(base('Phototransistor', 'Optoelectronics', 'Q', 'PT333', 'LED 5mm', 'NPN phototransistor, 2 leads (1 = collector, flat side; 2 = emitter)', [circ(0.635, 0, 3.2), thick(0.4, -1.016, 1.778, -1.016, -1.778), line(-1.016, 0.762, 2.54, 2.54), line(-1.016, -0.762, 2.54, -2.54), poly(2.3, -2.42, 1.674, -1.66, 1.316, -2.376), ...arrow(-4.2, 2.4, -2.0, 0.8), ...arrow(-4.2, 0.6, -2.0, -1.0)], [pin(1, 'C', 2.54, 5.08, 270, 2.54), pin(2, 'E', 2.54, -5.08, 90, 2.54)], { refPos: { x: 5.3, y: 1 }, valuePos: { x: 5.3, y: -1 } }));
  s.push(box('Optocoupler PC817', 'Optoelectronics', 'U', 'PC817', 'DIP-4', 'Phototransistor optocoupler (1 A, 2 K, 3 E, 4 C)', [[1, 'A'], [2, 'K']], [[4, 'C'], [3, 'E']], [], [], [...diodeGlyph(-2.54, 0, 0, -1, 0.8), ...arrow(-1.0, 0, 1.0, 0)]));
  s.push(box('6N137', 'Optoelectronics', 'U', '6N137', 'DIP-8', 'High-speed logic-output optocoupler (2 A, 3 K, 5 GND, 6 VO, 7 VE, 8 VCC)', [[2, 'A'], [3, 'K'], [7, 'VE']], [[8, 'VCC'], [6, 'VO'], [5, 'GND']]));
  s.push(box('Opto-interrupter', 'Optoelectronics', 'U', 'ITR9608', 'Opto-interrupter (slotted)', 'Slotted optical switch (1 A, 2 K, 3 E, 4 C)', [[1, 'A'], [2, 'K']], [[4, 'C'], [3, 'E']]));

  // ---------------------------------------------------------------- power
  s.push(
    base('Voltage regulator 78xx', 'Power', 'U', '7805', 'TO-220 vertical', 'Linear regulator (TO-220: IN-GND-OUT)', [rect(-5.08, 2.54, 5.08, -2.54)], [pin(1, 'IN', -7.62, 0, 0, P), pin(3, 'OUT', 7.62, 0, 180, P), pin(2, 'GND', 0, -5.08, 90, P)], {
      showPinNames: true,
      refPos: { x: 0, y: 3.8 },
      valuePos: { x: 3.6, y: -3.6 },
    }),
  );
  s.push(box('Voltage regulator 79xx', 'Power', 'U', '7905', 'TO-220 vertical', 'Negative linear regulator (TO-220: 1 GND, 2 IN, 3 OUT)', [[2, 'IN']], [[3, 'OUT']], [], [[1, 'GND']]));
  s.push(box('LM317', 'Power', 'U', 'LM317', 'TO-220 vertical', 'Adjustable positive regulator (TO-220: 1 ADJ, 2 OUT, 3 IN)', [[3, 'IN']], [[2, 'OUT']], [], [[1, 'ADJ']]));
  s.push(box('AMS1117', 'Power', 'U', 'AMS1117-3.3', 'SOT-223', 'LDO regulator 1 A (SOT-223: 1 GND/ADJ, 2 OUT, 3 IN, tab = OUT)', [[3, 'VIN']], [[2, 'VOUT'], [4, 'TAB']], [], [[1, 'GND']]));
  s.push(box('MCP1700', 'Power', 'U', 'MCP1700-3302E', 'SOT-23', 'Low-quiescent LDO 250 mA (SOT-23: 1 GND, 2 VOUT, 3 VIN)', [[3, 'VIN']], [[2, 'VOUT']], [], [[1, 'GND']]));
  s.push(box('LM2596 buck module', 'Power', 'U', 'LM2596 module', 'LM2596 buck module', 'LM2596 adjustable step-down module', [[1, 'IN+'], [2, 'IN-']], [[3, 'OUT+'], [4, 'OUT-']]));
  s.push(box('TP4056 charger module', 'Power', 'U', 'TP4056 module', 'TP4056 module', 'TP4056 Li-ion charger module with protection', [[1, 'IN+'], [2, 'IN-']], [[3, 'B+'], [4, 'B-'], [5, 'OUT+'], [6, 'OUT-']]));
  s.push(base('Battery', 'Power', 'BT', '9V', 'Header 1x2', 'Battery (pin 1 = +)', [{ t: 'line', pts: [{ x: -0.635, y: 2.032 }, { x: -0.635, y: -2.032 }], w: 0.3 }, { t: 'line', pts: [{ x: 0.635, y: 1.016 }, { x: 0.635, y: -1.016 }], w: 0.5 }, text(-2, 1.9, '+')], twoPin(0.635), { refPos: { x: 0, y: 3.4 }, valuePos: { x: 0, y: -3.4 } }));
  s.push(base('Coin cell', 'Power', 'BT', 'CR2032', 'CR2032 holder (THT)', 'Coin cell in holder (pin 1 = +)', [thick(0.3, -0.635, 2.032, -0.635, -2.032), thick(0.5, 0.635, 1.016, 0.635, -1.016), text(-2, 1.9, '+'), circ(0, 0, 2.8)], twoPin(0.635), { refPos: { x: 0, y: 4.0 }, valuePos: { x: 0, y: -4.0 } }));

  // ---------------------------------------------------------------- ICs
  s.push(
    base('Op-amp', 'ICs', 'U', 'TL071', 'DIP-8', 'Single op-amp (standard DIP-8 pinout)', [poly(-3.81, 5.08, -3.81, -5.08, 6.35, 0), text(-2.7, 2.54, '+', 1.6), text(-2.7, -2.54, '−', 1.6)], [pin(3, '+', -7.62, 2.54, 0, 3.81), pin(2, '-', -7.62, -2.54, 0, 3.81), pin(6, 'OUT', 10.16, 0, 180, 3.81), pin(7, 'V+', 0, 7.62, 270, 4.445), pin(4, 'V-', 0, -7.62, 90, 4.445)], {
      showPinNumbers: true,
      refPos: { x: 3.6, y: 4.2 },
      valuePos: { x: 3.6, y: -4.2 },
    }),
  );
  // Op-amp triangle must not be filled solid
  (s[s.length - 1].graphics[0] as { fill?: boolean }).fill = false;
  s.push(
    base('NE555 timer', 'ICs', 'U', 'NE555', 'DIP-8', '555 timer (DIP-8)', [rect(-5.08, 5.08, 5.08, -5.08)], [pin(4, 'RST', -7.62, 2.54, 0, P), pin(2, 'TRIG', -7.62, 0, 0, P), pin(6, 'THR', -7.62, -2.54, 0, P), pin(3, 'OUT', 7.62, 2.54, 180, P), pin(7, 'DIS', 7.62, 0, 180, P), pin(5, 'CV', 7.62, -2.54, 180, P), pin(8, 'VCC', 0, 7.62, 270, P), pin(1, 'GND', 0, -7.62, 90, P)], {
      showPinNames: true,
      showPinNumbers: true,
      refPos: { x: 3.2, y: 6.2 },
      valuePos: { x: 3.4, y: -6.2 },
    }),
  );
  for (const n of [8, 14, 16, 20, 28]) s.push(ic(`IC ${n}-pin`, n, `DIP-${n}`, '', undefined));
  s.push(box('LM358', 'ICs', 'U', 'LM358', 'DIP-8', 'Dual op-amp (DIP-8: 1 OUTA, 2 -INA, 3 +INA, 4 V-, 5 +INB, 6 -INB, 7 OUTB, 8 V+)', [[3, '+INA'], [2, '-INA'], null, [5, '+INB'], [6, '-INB']], [[1, 'OUTA'], null, null, [7, 'OUTB'], null], [[8, 'V+']], [[4, 'V-']]));
  s.push(box('LM393', 'ICs', 'U', 'LM393', 'DIP-8', 'Dual comparator, open collector (DIP-8: 1 OUTA, 2 -INA, 3 +INA, 4 GND, 5 +INB, 6 -INB, 7 OUTB, 8 VCC)', [[3, '+INA'], [2, '-INA'], null, [5, '+INB'], [6, '-INB']], [[1, 'OUTA'], null, null, [7, 'OUTB'], null], [[8, 'VCC']], [[4, 'GND']]));
  s.push(box('LM324', 'ICs', 'U', 'LM324', 'DIP-14', 'Quad op-amp (DIP-14)', [[3, '+IN1'], [2, '-IN1'], [5, '+IN2'], [6, '-IN2'], [10, '+IN3'], [9, '-IN3'], [12, '+IN4'], [13, '-IN4']], [[1, 'OUT1'], null, [7, 'OUT2'], null, [8, 'OUT3'], null, [14, 'OUT4'], null], [[4, 'V+']], [[11, 'V-']]));
  s.push(dipBox('NE556', 'ICs', 'DIP-14', 'Dual 555 timer (DIP-14)', ['DIS1', 'THR1', 'CV1', 'RST1', 'OUT1', 'TRIG1', 'GND', 'TRIG2', 'OUT2', 'RST2', 'CV2', 'THR2', 'DIS2', 'VCC']));
  s.push(dipBox('ULN2003', 'ICs', 'DIP-16', '7-channel Darlington sink driver (DIP-16)', ['IN1', 'IN2', 'IN3', 'IN4', 'IN5', 'IN6', 'IN7', 'GND', 'COM', 'OUT7', 'OUT6', 'OUT5', 'OUT4', 'OUT3', 'OUT2', 'OUT1']));
  s.push(dipBox('L293D', 'ICs', 'DIP-16', 'Quad half-H motor driver with diodes (DIP-16; 8 = motor supply VS, 16 = logic VCC)', ['EN1,2', '1A', '1Y', 'GND', 'GND', '2Y', '2A', 'VS', 'EN3,4', '3A', '3Y', 'GND', 'GND', '4Y', '4A', 'VCC']));

  // Logic
  const nand = ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND', '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC'];
  const inv = ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'GND', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VCC'];
  s.push(dipBox('74HC00', 'Logic', 'DIP-14', 'Quad 2-input NAND (DIP-14)', nand));
  s.push(dipBox('74HC02', 'Logic', 'DIP-14', 'Quad 2-input NOR (DIP-14)', ['1Y', '1A', '1B', '2Y', '2A', '2B', 'GND', '3A', '3B', '3Y', '4A', '4B', '4Y', 'VCC']));
  s.push(dipBox('74HC04', 'Logic', 'DIP-14', 'Hex inverter (DIP-14)', inv));
  s.push(dipBox('74HC08', 'Logic', 'DIP-14', 'Quad 2-input AND (DIP-14)', nand));
  s.push(dipBox('74HC14', 'Logic', 'DIP-14', 'Hex Schmitt-trigger inverter (DIP-14)', inv));
  s.push(dipBox('74HC32', 'Logic', 'DIP-14', 'Quad 2-input OR (DIP-14)', nand));
  s.push(dipBox('74HC74', 'Logic', 'DIP-14', 'Dual D flip-flop with set/reset (DIP-14)', ['~1CLR', '1D', '1CLK', '~1PRE', '1Q', '~1Q', 'GND', '~2Q', '2Q', '~2PRE', '2CLK', '2D', '~2CLR', 'VCC']));
  s.push(dipBox('74HC138', 'Logic', 'DIP-16', '3-to-8 line decoder (DIP-16)', ['A0', 'A1', 'A2', '~E1', '~E2', 'E3', '~Y7', 'GND', '~Y6', '~Y5', '~Y4', '~Y3', '~Y2', '~Y1', '~Y0', 'VCC']));
  s.push(dipBox('74HC165', 'Logic', 'DIP-16', '8-bit parallel-in serial-out shift register (DIP-16)', ['~PL', 'CP', 'D4', 'D5', 'D6', 'D7', '~Q7', 'GND', 'Q7', 'DS', 'D0', 'D1', 'D2', 'D3', '~CE', 'VCC']));
  s.push(dipBox('74HC595', 'Logic', 'DIP-16', '8-bit serial-in shift register with output latches (DIP-16)', ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'GND', 'Q7S', '~MR', 'SHCP', 'STCP', '~OE', 'DS', 'Q0', 'VCC']));
  s.push(dipBox('CD4017', 'Logic', 'DIP-16', 'Decade counter / divider with 10 decoded outputs (DIP-16)', ['Q5', 'Q1', 'Q0', 'Q2', 'Q6', 'Q7', 'Q3', 'VSS', 'Q8', 'Q4', 'Q9', 'CO', '~CLKEN', 'CLK', 'RST', 'VDD']));
  s.push(dipBox('CD4060', 'Logic', 'DIP-16', '14-stage ripple counter with oscillator (DIP-16)', ['Q12', 'Q13', 'Q14', 'Q6', 'Q5', 'Q7', 'Q4', 'VSS', 'PHO', '~PHO', 'PHI', 'MR', 'Q9', 'Q8', 'Q10', 'VDD']));
  s.push(dipBox('CD4511', 'Logic', 'DIP-16', 'BCD to 7-segment latch / decoder / driver (DIP-16)', ['B', 'C', '~LT', '~BL', 'LE', 'D', 'A', 'VSS', 'e', 'd', 'c', 'b', 'a', 'g', 'f', 'VDD']));

  // Microcontrollers
  s.push(dipBox('ATmega328P', 'Microcontrollers', 'DIP-28', 'AVR 8-bit MCU, 32 KB flash (DIP-28, Arduino Uno chip)', ['PC6/~RST', 'PD0/RXD', 'PD1/TXD', 'PD2/INT0', 'PD3/INT1', 'PD4', 'VCC', 'GND', 'PB6/XTAL1', 'PB7/XTAL2', 'PD5', 'PD6', 'PD7', 'PB0', 'PB1', 'PB2/SS', 'PB3/MOSI', 'PB4/MISO', 'PB5/SCK', 'AVCC', 'AREF', 'GND', 'PC0/ADC0', 'PC1/ADC1', 'PC2/ADC2', 'PC3/ADC3', 'PC4/SDA', 'PC5/SCL']));
  s.push(dipBox('ATtiny85', 'Microcontrollers', 'DIP-8', 'AVR 8-bit MCU, 8 KB flash (DIP-8)', ['PB5/~RST', 'PB3', 'PB4', 'GND', 'PB0/MOSI', 'PB1/MISO', 'PB2/SCK', 'VCC']));
  s.push(dipBox('ATtiny84', 'Microcontrollers', 'DIP-14', 'AVR 8-bit MCU, 8 KB flash (DIP-14)', ['VCC', 'PB0', 'PB1', 'PB3/~RST', 'PB2', 'PA7', 'PA6/MOSI', 'PA5/MISO', 'PA4/SCK', 'PA3', 'PA2', 'PA1', 'PA0', 'GND']));

  // Interface & memory
  s.push(dipBox('CH340G', 'Interface', 'SOIC-16', 'USB to serial UART (SOIC-16, needs 12 MHz crystal)', ['GND', 'TXD', 'RXD', 'V3', 'UD+', 'UD-', 'XI', 'XO', '~CTS', '~DSR', '~RI', '~DCD', '~DTR', '~RTS', 'R232', 'VCC']));
  s.push(dipBox('FT232RL', 'Interface', 'SSOP-28', 'USB to serial UART (SSOP-28)', ['TXD', '~DTR', '~RTS', 'VCCIO', 'RXD', '~RI', 'GND', 'NC', '~DSR', '~DCD', '~CTS', 'CBUS4', 'CBUS2', 'CBUS3', 'USBDP', 'USBDM', '3V3OUT', 'GND', '~RESET', 'VCC', 'GND', 'CBUS1', 'CBUS0', 'NC', 'AGND', 'TEST', 'OSCI', 'OSCO']));
  s.push(dipBox('MAX232', 'Interface', 'DIP-16', 'Dual RS-232 driver / receiver (DIP-16)', ['C1+', 'V+', 'C1-', 'C2+', 'C2-', 'V-', 'T2OUT', 'R2IN', 'R2OUT', 'T2IN', 'T1IN', 'R1OUT', 'R1IN', 'T1OUT', 'GND', 'VCC']));
  s.push(dipBox('24C02', 'Interface', 'DIP-8', '2 Kbit I2C EEPROM (DIP-8)', ['A0', 'A1', 'A2', 'GND', 'SDA', 'SCL', 'WP', 'VCC']));
  s.push(dipBox('DS1307', 'Interface', 'DIP-8', 'I2C real-time clock (DIP-8, 32.768 kHz crystal on X1/X2)', ['X1', 'X2', 'VBAT', 'GND', 'SDA', 'SCL', 'SQW', 'VCC']));
  s.push(dipBox('PCF8574', 'Interface', 'DIP-16', '8-bit I2C I/O expander (DIP-16)', ['A0', 'A1', 'A2', 'P0', 'P1', 'P2', 'P3', 'VSS', 'P4', 'P5', 'P6', 'P7', '~INT', 'SCL', 'SDA', 'VDD']));
  s.push(dipBox('MCP23017', 'Interface', 'DIP-28', '16-bit I2C I/O expander (DIP-28)', ['GPB0', 'GPB1', 'GPB2', 'GPB3', 'GPB4', 'GPB5', 'GPB6', 'GPB7', 'VDD', 'VSS', 'NC', 'SCL', 'SDA', 'NC', 'A0', 'A1', 'A2', '~RESET', 'INTB', 'INTA', 'GPA0', 'GPA1', 'GPA2', 'GPA3', 'GPA4', 'GPA5', 'GPA6', 'GPA7']));

  // Sensors
  s.push(box('DS18B20', 'Sensors', 'U', 'DS18B20', 'TO-92', '1-Wire digital thermometer (TO-92: 1 GND, 2 DQ, 3 VDD)', [[2, 'DQ']], [], [[3, 'VDD']], [[1, 'GND']]));
  s.push(box('DHT22', 'Sensors', 'U', 'DHT22', 'Sensor DHT11/DHT22 (1x4)', 'Temperature / humidity sensor DHT22 / AM2302 / DHT11 (1 VDD, 2 DATA, 3 NC, 4 GND)', [[2, 'DATA'], [3, 'NC']], [], [[1, 'VDD']], [[4, 'GND']]));

  // Modules
  s.push(box('nRF24L01', 'Modules', 'U', 'nRF24L01+', 'nRF24L01 module (2x4)', '2.4 GHz transceiver module (2x4 header)', [[3, 'CE'], [4, 'CSN'], [5, 'SCK'], [6, 'MOSI'], [7, 'MISO'], [8, 'IRQ']], [], [[2, 'VCC']], [[1, 'GND']]));
  s.push(box('ESP-01', 'Modules', 'U', 'ESP-01', 'ESP-01 module (2x4)', 'ESP8266 ESP-01 WiFi module (2x4 header)', [[4, 'EN'], [6, 'RST'], [5, 'GPIO0'], [3, 'GPIO2']], [[2, 'TX'], [7, 'RX']], [[8, 'VCC']], [[1, 'GND']]));
  s.push(box('ESP-12F', 'Modules', 'U', 'ESP-12F', 'ESP-12F', 'ESP8266 ESP-12E/F WiFi module', [[1, 'RST'], [3, 'EN'], [2, 'ADC'], null, [12, 'GPIO0'], [11, 'GPIO2'], [10, 'GPIO15']], [[16, 'TXD'], [15, 'RXD'], [14, 'GPIO5'], [13, 'GPIO4'], [4, 'GPIO16'], [5, 'GPIO14'], [6, 'GPIO12'], [7, 'GPIO13']], [[8, 'VCC']], [[9, 'GND']]));
  {
    const n = ['GND', '3V3', 'EN', 'SENSOR_VP', 'SENSOR_VN', 'IO34', 'IO35', 'IO32', 'IO33', 'IO25', 'IO26', 'IO27', 'IO14', 'IO12', 'GND', 'IO13', 'SD2', 'SD3', 'CMD', 'CLK', 'SD0', 'SD1', 'IO15', 'IO2', 'IO0', 'IO4', 'IO16', 'IO17', 'IO5', 'IO18', 'IO19', 'NC', 'IO21', 'RXD0', 'TXD0', 'IO22', 'IO23', 'GND'];
    s.push(dipBox('ESP32-WROOM-32', 'Modules', 'ESP32-WROOM-32', 'Espressif ESP32-WROOM-32 WiFi/BT module (38 pads + GND pad 39)', n, 'U', 'ESP32-WROOM-32', [[39, 'GND']]));
  }
  s.push(dipBox('Arduino Nano', 'Modules', 'Arduino Nano', 'Arduino Nano (2x15, 600 mil)', ['D1/TX', 'D0/RX', 'RESET', 'GND', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', '3V3', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '+5V', 'RESET', 'GND', 'VIN'], 'MOD'));
  s.push(dipBox('Raspberry Pi Pico', 'Modules', 'Raspberry Pi Pico', 'Raspberry Pi Pico / Pico W (2x20 + SWD)', ['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND', 'GP6', 'GP7', 'GP8', 'GP9', 'GND', 'GP10', 'GP11', 'GP12', 'GP13', 'GND', 'GP14', 'GP15', 'GP16', 'GP17', 'GND', 'GP18', 'GP19', 'GP20', 'GP21', 'GND', 'GP22', 'RUN', 'GP26/A0', 'GP27/A1', 'AGND', 'GP28/A2', 'ADC_VREF', '3V3', '3V3_EN', 'GND', 'VSYS', 'VBUS'], 'MOD', 'Raspberry Pi Pico', [[41, 'SWCLK'], [42, 'GND'], [43, 'SWDIO']]));
  s.push(dipBox('Wemos D1 mini', 'Modules', 'Wemos D1 mini', 'Wemos / LOLIN D1 mini ESP8266 board (2x8)', ['RST', 'A0', 'D0', 'D5', 'D6', 'D7', 'D8', '3V3', '5V', 'GND', 'D4', 'D3', 'D2', 'D1', 'RX', 'TX'], 'MOD'));
  s.push(box('HC-05', 'Modules', 'U', 'HC-05', 'HC-05 module (1x6)', 'HC-05 / HC-06 Bluetooth serial module (1x6 header)', [[1, 'EN'], [4, 'TXD'], [5, 'RXD'], [6, 'STATE']], [], [[2, 'VCC']], [[3, 'GND']]));
  s.push(box('OLED 0.96in I2C', 'Displays', 'DS', 'SSD1306', 'OLED 0.96in I2C (1x4)', '0.96" SSD1306 I2C OLED module (1 GND, 2 VCC, 3 SCL, 4 SDA)', [[3, 'SCL'], [4, 'SDA']], [], [[2, 'VCC']], [[1, 'GND']]));
  s.push(box('LCD 16x2', 'Displays', 'DS', 'HD44780 16x2', 'LCD 16x2 (1x16)', 'HD44780 16x2 character LCD', [[4, 'RS'], [5, 'RW'], [6, 'E'], [3, 'V0'], [15, 'LED+'], [16, 'LED-']], [[7, 'D0'], [8, 'D1'], [9, 'D2'], [10, 'D3'], [11, 'D4'], [12, 'D5'], [13, 'D6'], [14, 'D7']], [[2, 'VDD']], [[1, 'VSS']]));

  // ---------------------------------------------------------------- connectors
  for (let n = 1; n <= 20; n++) s.push(connector(n));
  for (let n = 2; n <= 20; n++) s.push(connector2(n));
  s.push(box('USB-B connector', 'Connectors', 'J', 'USB_B', 'USB-B (THT)', 'USB 2.0 type B receptacle', [], [[1, 'VBUS'], [2, 'D-'], [3, 'D+'], [4, 'GND'], ['S', 'SHIELD']]));
  s.push(box('USB-A connector', 'Connectors', 'J', 'USB_A', 'USB-A receptacle (THT)', 'USB 2.0 type A receptacle', [], [[1, 'VBUS'], [2, 'D-'], [3, 'D+'], [4, 'GND'], ['S', 'SHIELD']]));
  s.push(box('USB Micro-B connector', 'Connectors', 'J', 'USB_Micro-B', 'USB Micro-B (SMD, shell slots)', 'USB Micro-B receptacle', [], [[1, 'VBUS'], [2, 'D-'], [3, 'D+'], [4, 'ID'], [5, 'GND'], ['S', 'SHIELD']]));
  s.push(box('USB Mini-B connector', 'Connectors', 'J', 'USB_Mini-B', 'USB Mini-B (SMD)', 'USB Mini-B receptacle', [], [[1, 'VBUS'], [2, 'D-'], [3, 'D+'], [4, 'ID'], [5, 'GND'], ['S', 'SHIELD']]));
  s.push(box('USB-C connector (USB 2.0)', 'Connectors', 'J', 'USB_C', 'USB-C 16-pin (USB 2.0)', 'USB Type-C receptacle, USB 2.0 (tie both D+ and both D- together; 5.1k from CC1/CC2 to GND for a device)', [], [['A4', 'VBUS'], ['B4', 'VBUS'], ['A5', 'CC1'], ['B5', 'CC2'], ['A6', 'D+'], ['B6', 'D+'], ['A7', 'D-'], ['B7', 'D-'], ['A8', 'SBU1'], ['B8', 'SBU2'], ['A1', 'GND'], ['B1', 'GND'], ['S1', 'SHIELD']]));
  s.push(box('USB-C connector (power only)', 'Connectors', 'J', 'USB_C_Power', 'USB-C 6-pin (power only)', 'USB Type-C receptacle, power only (5.1k from CC1/CC2 to GND for 5 V)', [], [['A9', 'VBUS'], ['B9', 'VBUS'], ['A5', 'CC1'], ['B5', 'CC2'], ['A12', 'GND'], ['B12', 'GND'], ['S1', 'SHIELD']]));
  s.push(box('DC barrel jack', 'Connectors', 'J', 'DC_Jack', 'DC barrel jack 2.1mm (PJ-002A)', 'DC power jack (1 = centre pin, 2 = sleeve, 3 = sleeve switch)', [], [[1, 'TIP'], [3, 'SW'], [2, 'SLEEVE']]));
  s.push(box('Audio jack 3.5mm', 'Connectors', 'J', 'AudioJack_TRS', 'Audio jack 3.5mm (PJ-320A)', '3.5 mm stereo (TRS) jack', [], [[3, 'TIP (L)'], [2, 'RING (R)'], [1, 'SLEEVE'], [4, 'SW']]));
  s.push(box('RJ45 connector', 'Connectors', 'J', 'RJ45', 'RJ45 (THT, no magnetics)', 'RJ45 8P8C jack without magnetics', [], [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6'], [7, '7'], [8, '8'], ['S', 'SHIELD']]));
  s.push(box('SWD connector 2x5', 'Connectors', 'J', 'SWD', 'SWD/JTAG 2x5 1.27mm', 'ARM Cortex 10-pin SWD debug connector', [[1, 'VTREF'], [3, 'GND'], [5, 'GND'], [7, 'KEY'], [9, 'GND']], [[2, 'SWDIO'], [4, 'SWCLK'], [6, 'SWO'], [8, 'TDI'], [10, '~RESET']]));
  s.push(base('Antenna', 'Connectors', 'AE', 'Antenna', 'U.FL (Hirose)', 'Antenna (pin 1 = feed)', [line(0, -2.54, 0, 2.54), line(-2.54, 3.81, 0, 1.27, 2.54, 3.81, -2.54, 3.81)], [pin(1, 'A', 0, -5.08, 90, 2.54)], { refPos: { x: 3.6, y: 1.2 }, valuePos: { x: 3.6, y: -1.2 } }));

  // ---------------------------------------------------------------- switches
  s.push(base('Push button', 'Switches', 'SW', '', 'Tactile switch 6x6', 'Momentary push button', [{ t: 'circle', x: -2.032, y: 0, r: 0.5 }, { t: 'circle', x: 2.032, y: 0, r: 0.5 }, line(-2.54, 1.524, 2.54, 1.524), line(0, 1.524, 0, 2.794)], twoPin(2.54), { refPos: { x: 0, y: 4 } }));
  s.push(base('Switch (SPST)', 'Switches', 'SW', '', 'Header 1x2', 'On/off switch', [{ t: 'circle', x: -2.032, y: 0, r: 0.5 }, { t: 'circle', x: 2.032, y: 0, r: 0.5 }, line(-1.6, 0.3, 2.2, 1.6)], twoPin(2.54)));
  s.push(base('Switch (SPDT)', 'Switches', 'SW', '', 'Slide switch SS12D00 (SPDT)', 'Changeover switch (2 = common)', [circ(-2.032, 0, 0.5), circ(2.032, 2.54, 0.5), circ(2.032, -2.54, 0.5), line(-1.6, 0.25, 1.8, 2.0)], [pin(2, '', -5.08, 0, 0, 2.54), pin(1, '', 5.08, 2.54, 180, 2.54), pin(3, '', 5.08, -2.54, 180, 2.54)], { showPinNumbers: true, refPos: { x: 0, y: 4.4 }, valuePos: { x: 0, y: -4.4 } }));
  s.push(base('Switch (DPDT)', 'Switches', 'SW', '', 'Toggle switch MTS-202 (DPDT)', 'Double-pole changeover switch (2 and 5 = commons)', [circ(-2.032, 3.81, 0.5), circ(2.032, 6.35, 0.5), circ(2.032, 1.27, 0.5), line(-1.6, 4.06, 1.8, 5.8), circ(-2.032, -3.81, 0.5), circ(2.032, -1.27, 0.5), circ(2.032, -6.35, 0.5), line(-1.6, -3.56, 1.8, -1.8), line(0.1, 4.8, 0.1, -2.6)], [pin(2, '', -5.08, 3.81, 0, 2.54), pin(1, '', 5.08, 6.35, 180, 2.54), pin(3, '', 5.08, 1.27, 180, 2.54), pin(5, '', -5.08, -3.81, 0, 2.54), pin(4, '', 5.08, -1.27, 180, 2.54), pin(6, '', 5.08, -6.35, 180, 2.54)], { showPinNumbers: true, refPos: { x: 0, y: 8.2 }, valuePos: { x: 0, y: -8.2 } }));
  for (const n of [2, 4, 8]) s.push(dipSwitchSym(n));
  s.push(box('Rotary encoder', 'Switches', 'SW', 'EC11', 'Rotary encoder EC11', 'Incremental rotary encoder with push switch (A/B outputs, C common, S1/S2 switch)', [['A', 'A'], ['C', 'C'], ['B', 'B']], [['S1', 'S1'], null, ['S2', 'S2']]));

  // ---------------------------------------------------------------- electromechanical / audio
  s.push(relaySpdt(), relayDpdt());
  s.push(base('Buzzer', 'Audio', 'BZ', 'Buzzer', 'Buzzer 12mm (7.6mm)', 'Buzzer (pin 1 = +)', [line(-2.54, -2.54, -2.54, 0), line(2.54, -2.54, 2.54, 0), line(-3.81, 0, 3.81, 0), arcG(0, 0, 3.81, 0, 180), text(-4.2, -1.6, '+')], [pin(1, '+', -2.54, -5.08, 90, 2.54), pin(2, '-', 2.54, -5.08, 90, 2.54)], { refPos: { x: 0, y: 5.2 }, valuePos: { x: 6.4, y: 1.2 } }));
  s.push(base('Speaker', 'Audio', 'LS', '8R', 'Speaker wire pads', 'Loudspeaker', [rect(-1.27, 2.54, 0.635, -2.54), line(0.635, 2.54, 3.175, 5.08, 3.175, -5.08, 0.635, -2.54)], [pin(1, '', -5.08, 1.27, 0, 3.81), pin(2, '', -5.08, -1.27, 0, 3.81)], { showPinNumbers: true, refPos: { x: 0, y: 6.4 }, valuePos: { x: 0, y: -6.4 } }));
  s.push(base('Microphone', 'Audio', 'MK', 'Electret', 'Electret mic 9.7mm', 'Electret microphone (pin 1 = +/output)', [circ(0, 0, 2.54), thick(0.35, -2.54, 2.54, -2.54, -2.54), text(1.6, 3.4, '+')], [pin(1, '+', 0, 5.08, 270, 2.54), pin(2, '-', 0, -5.08, 90, 2.54)], { refPos: { x: 4.4, y: 1 }, valuePos: { x: 4.4, y: -1.2 } }));

  // ---------------------------------------------------------------- power ports
  s.push(power('GND', true));
  for (const n of ['VCC', '+5V', '+3V3', '+12V', '+9V']) s.push(power(n, false));
  for (const n of ['+1V2', '+1V8', '+2V5', '+15V', '+24V', 'VDD', 'VSS', 'VBAT', 'VBUS']) s.push(power(n, 'up'));
  for (const n of ['-5V', '-12V', '-15V', 'VEE']) s.push(power(n, 'down'));
  s.push(power('AGND', 'agnd'), power('Earth', 'earth'), power('Chassis', 'chassis'));
  return s;
}

export const SYMBOLS: SymbolDef[] = buildSymbols();
