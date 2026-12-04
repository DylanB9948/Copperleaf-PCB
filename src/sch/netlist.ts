// Symbol geometry, connectivity, netlist generation and electrical rule check.
import { rotatePt, distPtSeg, dist, boxAdd, emptyBox, type BBox } from '../model/geometry';
import type { Pt } from '../model/types';
import type { Net, Netlist, NetNode, SchLabel, Schematic, SchSymbol, SchWire, SymGraphic, SymPin } from './types';

/** Symbol-local point to world. Mirror flips X before rotating. */
export function symToWorld(s: { x: number; y: number; rot: number; mirror: boolean }, p: Pt): Pt {
  const m = s.mirror ? { x: -p.x, y: p.y } : p;
  const r = rotatePt(m, s.rot);
  return { x: round(r.x + s.x), y: round(r.y + s.y) };
}

export function worldToSym(s: { x: number; y: number; rot: number; mirror: boolean }, p: Pt): Pt {
  const r = rotatePt({ x: p.x - s.x, y: p.y - s.y }, -s.rot);
  return s.mirror ? { x: -r.x, y: r.y } : r;
}

function round(v: number) {
  return Math.round(v * 1e5) / 1e5;
}

/** World direction (degrees) of a pin after the symbol's mirror and rotation. */
export function pinWorldDir(s: SchSymbol, p: SymPin): number {
  const d = s.mirror ? 180 - p.dir : p.dir;
  return (((d + s.rot) % 360) + 360) % 360;
}

export interface WorldPin {
  sym: SchSymbol;
  pin: SymPin;
  at: Pt; // connection point
  end: Pt; // body end of the pin line
}

export function symbolPins(s: SchSymbol): WorldPin[] {
  return s.def.pins.map((p) => {
    const a = (p.dir * Math.PI) / 180;
    return { sym: s, pin: p, at: symToWorld(s, p), end: symToWorld(s, { x: p.x + Math.cos(a) * p.len, y: p.y + Math.sin(a) * p.len }) };
  });
}

export function graphicPoints(g: SymGraphic): Pt[] {
  switch (g.t) {
    case 'line':
      return g.pts;
    case 'rect':
      return [
        { x: g.x0, y: g.y0 },
        { x: g.x1, y: g.y1 },
      ];
    case 'circle':
    case 'arc':
      return [
        { x: g.x - g.r, y: g.y - g.r },
        { x: g.x + g.r, y: g.y + g.r },
      ];
    case 'text':
      return [
        { x: g.x - (g.text.length * g.size) / 3, y: g.y - g.size / 2 },
        { x: g.x + (g.text.length * g.size) / 3, y: g.y + g.size / 2 },
      ];
  }
}

/** Local bounding box of a symbol body + pins. */
export function symLocalBox(s: SchSymbol): BBox {
  const b = emptyBox();
  for (const g of s.def.graphics) for (const p of graphicPoints(g)) boxAdd(b, p.x, p.y);
  for (const p of s.def.pins) {
    const a = (p.dir * Math.PI) / 180;
    boxAdd(b, p.x, p.y);
    boxAdd(b, p.x + Math.cos(a) * p.len, p.y + Math.sin(a) * p.len);
  }
  if (b.x0 > b.x1) boxAdd(b, 0, 0, 1);
  return b;
}

export function symWorldBox(s: SchSymbol): BBox {
  const l = symLocalBox(s);
  const b = emptyBox();
  for (const p of [
    { x: l.x0, y: l.y0 },
    { x: l.x1, y: l.y0 },
    { x: l.x1, y: l.y1 },
    { x: l.x0, y: l.y1 },
  ]) {
    const w = symToWorld(s, p);
    boxAdd(b, w.x, w.y);
  }
  return b;
}

export function onWire(p: Pt, w: SchWire, eps = 1e-3): boolean {
  for (let i = 1; i < w.pts.length; i++) if (distPtSeg(p, w.pts[i - 1], w.pts[i]) < eps) return true;
  return false;
}

export function symbolsOf(sch: Schematic): SchSymbol[] {
  return sch.items.filter((i): i is SchSymbol => i.type === 'symbol');
}

export function wiresOf(sch: Schematic): SchWire[] {
  return sch.items.filter((i): i is SchWire => i.type === 'wire');
}

export function labelsOf(sch: Schematic): SchLabel[] {
  return sch.items.filter((i): i is SchLabel => i.type === 'label');
}

class UF {
  p: number[] = [];
  add() {
    this.p.push(this.p.length);
    return this.p.length - 1;
  }
  find(a: number): number {
    while (this.p[a] !== a) a = this.p[a] = this.p[this.p[a]];
    return a;
  }
  union(a: number, b: number) {
    this.p[this.find(a)] = this.find(b);
  }
}

export interface Connectivity {
  /** Groups of pins that are connected, with the resolved net name. */
  nets: { name: string; pins: WorldPin[]; named: boolean }[];
  /** Points where wires join (for drawing junction dots). */
  junctions: Pt[];
}

/** Work out which pins are connected by wires, labels and power ports. */
export function connectivity(sch: Schematic): Connectivity {
  const uf = new UF();
  const wires = wiresOf(sch);
  const labels = labelsOf(sch);
  const pins = symbolsOf(sch).flatMap(symbolPins);
  const wireNode = wires.map(() => uf.add());
  const pinNode = pins.map(() => uf.add());
  const names = new Map<number, string[]>(); // node -> names attached

  const nameNode = new Map<string, number>();
  const attachName = (node: number, name: string) => {
    if (!nameNode.has(name)) nameNode.set(name, uf.add());
    uf.union(node, nameNode.get(name)!);
    if (!names.has(node)) names.set(node, []);
    names.get(node)!.push(name);
  };

  // wire <-> wire: an endpoint of one lying anywhere on the other
  for (let i = 0; i < wires.length; i++)
    for (let j = 0; j < wires.length; j++) {
      if (i === j) continue;
      const a = wires[i];
      const ends = [a.pts[0], a.pts[a.pts.length - 1]];
      if (ends.some((e) => onWire(e, wires[j]))) uf.union(wireNode[i], wireNode[j]);
    }
  // pin <-> wire, pin <-> pin
  pins.forEach((p, i) => {
    wires.forEach((w, j) => {
      if (onWire(p.at, w)) uf.union(pinNode[i], wireNode[j]);
    });
    for (let k = i + 1; k < pins.length; k++) if (dist(p.at, pins[k].at) < 1e-3) uf.union(pinNode[i], pinNode[k]);
    if (p.sym.def.power) attachName(pinNode[i], p.sym.value || p.pin.name);
    else if (p.pin.hidden && p.pin.name) attachName(pinNode[i], p.pin.name);
  });
  // labels
  for (const l of labels) {
    const at = { x: l.x, y: l.y };
    let hit = false;
    wires.forEach((w, j) => {
      if (onWire(at, w)) {
        attachName(wireNode[j], l.text);
        hit = true;
      }
    });
    pins.forEach((p, i) => {
      if (!hit && dist(p.at, at) < 1e-3) attachName(pinNode[i], l.text);
    });
  }

  // Group pins by root, find the name
  const groups = new Map<number, WorldPin[]>();
  pins.forEach((p, i) => {
    const r = uf.find(pinNode[i]);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(p);
  });
  const rootNames = new Map<number, string>();
  for (const [node, ns] of names) {
    const r = uf.find(node);
    const cur = rootNames.get(r);
    // Prefer power/global names, then alphabetical for stability
    for (const n of ns) if (!cur || n < cur) rootNames.set(r, n);
  }
  const nets = [...groups.entries()].map(([r, ps]) => {
    const named = rootNames.get(r);
    const first = ps.filter((p) => !p.sym.def.power).sort((a, b) => a.sym.ref.localeCompare(b.sym.ref, undefined, { numeric: true }) || a.pin.num.localeCompare(b.pin.num, undefined, { numeric: true }))[0] ?? ps[0];
    return { name: named ?? `Net-(${first.sym.ref}-Pad${first.pin.num})`, pins: ps, named: !!named };
  });

  // Junctions: points with 3+ connection ends, or a wire end on the middle of another wire
  const pts: Pt[] = [];
  for (const w of wires) pts.push(w.pts[0], w.pts[w.pts.length - 1]);
  for (const p of pins) pts.push(p.at);
  const junctions: Pt[] = [];
  const key = (p: Pt) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`;
  const seen = new Set<string>();
  for (const p of pts) {
    const k = key(p);
    if (seen.has(k)) continue;
    let count = pts.filter((q) => dist(p, q) < 1e-3).length;
    for (const w of wires) {
      const isEnd = dist(w.pts[0], p) < 1e-3 || dist(w.pts[w.pts.length - 1], p) < 1e-3;
      if (!isEnd && onWire(p, w)) count += 2;
    }
    if (count >= 3) {
      seen.add(k);
      junctions.push(p);
    }
  }
  return { nets, junctions };
}

/** Build a netlist (parts + nets) from the schematic. */
export function buildNetlist(sch: Schematic): Netlist {
  const conn = connectivity(sch);
  const parts = new Map<string, { id: string; ref: string; value: string; footprint: string }>();
  for (const s of symbolsOf(sch)) if (!s.def.power && !parts.has(s.ref)) parts.set(s.ref, { id: s.id, ref: s.ref, value: s.value, footprint: s.footprint });
  // Merge nets that share a name (e.g. same label in two places, or multi-unit parts)
  const byName = new Map<string, NetNode[]>();
  for (const n of conn.nets) {
    const nodes = n.pins.filter((p) => !p.sym.def.power).map((p) => ({ ref: p.sym.ref, pin: p.pin.num }));
    if (!byName.has(n.name)) byName.set(n.name, []);
    const list = byName.get(n.name)!;
    for (const nd of nodes) if (!list.some((x) => x.ref === nd.ref && x.pin === nd.pin)) list.push(nd);
  }
  const nets: Net[] = [...byName.entries()].filter(([, nodes]) => nodes.length > 0).map(([name, nodes]) => ({ name, nodes }));
  nets.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { parts: [...parts.values()].sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true })), nets };
}

export interface ErcIssue {
  message: string;
  at: Pt;
  severity: 'error' | 'warning';
}

/** Electrical rule check: unconnected pins, missing footprints, duplicate references. */
export function runErc(sch: Schematic, footprintExists: (name: string) => boolean): ErcIssue[] {
  const out: ErcIssue[] = [];
  const conn = connectivity(sch);
  for (const n of conn.nets) {
    const real = n.pins.filter((p) => !p.sym.def.power);
    if (real.length === 1 && !n.named) out.push({ message: `${real[0].sym.ref} pin ${real[0].pin.num}${real[0].pin.name && real[0].pin.name !== real[0].pin.num ? ` (${real[0].pin.name})` : ''} is not connected`, at: real[0].at, severity: 'warning' });
    if (real.length === 0 && n.pins.length === 1) out.push({ message: `Power port ${n.name} is not connected to anything`, at: n.pins[0].at, severity: 'warning' });
  }
  const refs = new Map<string, SchSymbol[]>();
  for (const s of symbolsOf(sch)) {
    if (s.def.power) continue;
    if (!refs.has(s.ref)) refs.set(s.ref, []);
    refs.get(s.ref)!.push(s);
    if (/\?$/.test(s.ref)) out.push({ message: `${s.ref} has not been numbered (use Annotate)`, at: s, severity: 'error' });
    if (!s.footprint) out.push({ message: `${s.ref} has no footprint`, at: s, severity: 'error' });
    else if (!footprintExists(s.footprint)) out.push({ message: `${s.ref}: footprint "${s.footprint}" is not in the parts library`, at: s, severity: 'error' });
  }
  for (const [ref, list] of refs) {
    // Same ref is allowed for different units of one multi-unit part (same value, different pins)
    const pinSets = list.map((s) => s.def.pins.map((p) => p.num).join(','));
    if (list.length > 1 && new Set(pinSets).size !== list.length) out.push({ message: `Reference ${ref} is used ${list.length} times`, at: list[1], severity: 'error' });
  }
  return out;
}

/** Number every reference that ends in '?' (R? -> R3). */
export function annotate(sch: Schematic): number {
  const used = new Set(symbolsOf(sch).map((s) => s.ref));
  let n = 0;
  const todo = symbolsOf(sch)
    .filter((s) => /\?$/.test(s.ref) && !s.def.power)
    .sort((a, b) => b.y - a.y || a.x - b.x);
  for (const s of todo) {
    const prefix = s.ref.replace(/\?$/, '');
    let i = 1;
    while (used.has(prefix + i)) i++;
    s.ref = prefix + i;
    used.add(s.ref);
    n++;
  }
  return n;
}

export function nextSchRef(sch: Schematic, prefix: string): string {
  if (prefix.startsWith('#')) return prefix;
  const used = new Set(symbolsOf(sch).map((s) => s.ref));
  for (let i = 1; ; i++) if (!used.has(prefix + i)) return prefix + i;
}
