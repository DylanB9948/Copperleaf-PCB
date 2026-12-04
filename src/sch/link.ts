// Linking the schematic to the PCB: push parts and nets into the board.
import { componentFromFootprint, itemBox, newId, round6, worldPads } from '../model/doc';
import { computeConnectivity } from '../model/drc';
import { boxSymbol } from './boxsym';
import { connectivity, pinWorldDir, symLocalBox, symWorldBox, type WorldPin } from './netlist';
import type { Footprint } from '../model/footprints';
import { boxAdd, boxesOverlap, emptyBox, type BBox } from '../model/geometry';
import type { Component, Doc, Pt } from '../model/types';
import type { Netlist, SchLabel, SchSymbol, SymbolDef, SymPin } from './types';

export interface LinkReport {
  added: string[];
  updated: string[];
  removed: string[];
  unchanged: number;
  notInSchematic: string[];
  warnings: string[];
}

export interface LinkOptions {
  /** Remove PCB parts that came from the schematic but no longer exist there. */
  remove?: boolean;
}

/** Find a free spot to the right of the board for a new part of size w x h. */
function freeSpot(doc: Doc, w: number, h: number, taken: BBox[]): { x: number; y: number } {
  const board = emptyBox();
  for (const p of doc.board.outline) boxAdd(board, p.x, p.y);
  const step = 2.54;
  for (let col = 0; col < 40; col++) {
    const x = board.x1 + 6 + col * 12.7;
    for (let y = board.y1; y > board.y0 - 120; y -= step) {
      const cand = { x0: x, y0: y - h, x1: x + w, y1: y };
      if (!taken.some((t) => boxesOverlap(t, cand, 1.5))) return { x, y };
    }
  }
  return { x: board.x1 + 6, y: board.y0 - 20 };
}

/**
 * Bring the PCB in line with a netlist:
 * - parts missing from the board are added beside it (ready to drag into place)
 * - parts whose footprint, value or reference changed are updated, keeping position
 * - every pad gets its net name, so the board shows ratsnest lines and the DRC knows the nets
 * - with `remove`, parts deleted from the schematic are removed from the board
 * Parts are linked by the schematic symbol id (`schId`), falling back to the reference.
 */
export function applyNetlist(doc: Doc, net: Netlist, findFootprint: (name: string) => Footprint | undefined, opts: LinkOptions = {}): LinkReport {
  const report: LinkReport = { added: [], updated: [], removed: [], unchanged: 0, notInSchematic: [], warnings: [] };
  const all = doc.items.filter((i): i is Component => i.type === 'component');
  const byId = new Map(all.filter((c) => c.schId).map((c) => [c.schId!, c]));
  const byRef = new Map(all.map((c) => [c.ref, c]));
  const comps = new Map<string, Component>(); // ref -> component, after linking
  const taken: BBox[] = all.map((c) => itemBox(c));
  const grid = doc.settings.grid || 1.27;
  const snap = (v: number) => round6(Math.round(v / grid) * grid);
  const used = new Set<Component>();

  for (const part of net.parts) {
    const fp = part.footprint ? findFootprint(part.footprint) : undefined;
    let existing = (part.id && byId.get(part.id)) || byRef.get(part.ref);
    if (existing && used.has(existing)) existing = undefined;
    if (!fp) {
      report.warnings.push(part.footprint ? `${part.ref}: footprint "${part.footprint}" was not found in the parts library` : `${part.ref} has no footprint — choose one in the schematic`);
      if (existing) {
        used.add(existing);
        comps.set(part.ref, existing);
        existing.ref = part.ref;
        existing.value = part.value;
        if (part.id) existing.schId = part.id;
      }
      continue;
    }
    if (!existing) {
      const c = componentFromFootprint(doc, fp, 0, 0);
      c.ref = part.ref;
      c.value = part.value;
      if (part.id) c.schId = part.id;
      const b = itemBox(c);
      const spot = freeSpot(doc, b.x1 - b.x0, b.y1 - b.y0, taken);
      c.x = snap(spot.x - b.x0);
      c.y = snap(spot.y - b.y1);
      taken.push(itemBox(c));
      doc.items.push(c);
      comps.set(c.ref, c);
      used.add(c);
      report.added.push(part.ref);
    } else {
      used.add(existing);
      comps.set(part.ref, existing);
      let changed = false;
      if (existing.footprint !== fp.name) {
        existing.footprint = fp.name;
        existing.pads = JSON.parse(JSON.stringify(fp.pads));
        existing.graphics = JSON.parse(JSON.stringify(fp.graphics));
        existing.refPos = { ...fp.refPos };
        changed = true;
      }
      if (existing.value !== part.value || existing.ref !== part.ref) {
        existing.value = part.value;
        existing.ref = part.ref;
        changed = true;
      }
      if (part.id) existing.schId = part.id;
      if (changed) report.updated.push(part.ref);
      else report.unchanged++;
    }
  }

  // Parts that came from the schematic but were deleted there.
  const keepIds = new Set(net.parts.map((p) => p.id).filter(Boolean));
  if (opts.remove) {
    const gone = all.filter((c) => c.schId && !used.has(c) && !keepIds.has(c.schId));
    if (gone.length) {
      const ids = new Set(gone.map((c) => c.id));
      doc.items = doc.items.filter((i) => !ids.has(i.id));
      report.removed.push(...gone.map((c) => c.ref));
    }
  }

  // Assign nets to pads.
  for (const c of all) if (used.has(c) || c.schId) for (const p of c.pads) delete p.net;
  for (const n of net.nets) {
    // A net with a single pin connects nothing: leave that pad free (no ratsnest, no false shorts).
    if (n.nodes.length < 2) continue;
    for (const node of n.nodes) {
      const c = comps.get(node.ref);
      if (!c) continue;
      const pads = c.pads.filter((p) => p.num === node.pin);
      if (!pads.length) report.warnings.push(`${node.ref} has no pad "${node.pin}" for net ${n.name} — check the footprint`);
      for (const p of pads) p.net = n.name;
    }
  }
  for (const c of doc.items) if (c.type === 'component' && !used.has(c) && !c.footprint.startsWith('Mounting hole') && !c.footprint.startsWith('Fiducial')) report.notInSchematic.push(c.ref);
  return report;
}

/** Copy a PCB part's reference / value / footprint back to its schematic symbol(s). */
export function backAnnotate(doc: Doc, c: Component, oldRef: string) {
  const sch = doc.schematic;
  if (!sch) return;
  for (const s of sch.items) {
    if (s.type !== 'symbol' || s.def.power) continue;
    if ((c.schId && s.id === c.schId) || s.ref === oldRef) {
      s.ref = c.ref;
      s.value = c.value;
      s.footprint = c.footprint;
    }
  }
}

/** Copy any reference / value / footprint changes made on the PCB back to the schematic. */
export function syncBack(doc: Doc) {
  const sch = doc.schematic;
  if (!sch) return;
  const byId = new Map(sch.items.filter((s) => s.type === 'symbol').map((s) => [s.id, s]));
  for (const c of doc.items) {
    if (c.type !== 'component' || !c.schId) continue;
    const s = byId.get(c.schId);
    if (s?.type !== 'symbol') continue;
    if (s.ref !== c.ref || s.value !== c.value || s.footprint !== c.footprint) backAnnotate(doc, c, s.ref);
  }
}

/** Remove the schematic symbols of PCB parts that were deleted on the board. */
export function removeSymbolsFor(doc: Doc, comps: Component[]) {
  const sch = doc.schematic;
  if (!sch || !comps.length) return;
  const ids = new Set(comps.map((c) => c.schId).filter(Boolean));
  const refs = new Set(comps.filter((c) => c.schId).map((c) => c.ref));
  sch.items = sch.items.filter((s) => !(s.type === 'symbol' && !s.def.power && (ids.has(s.id) || refs.has(s.ref))));
}

export function netNames(doc: Doc): string[] {
  const s = new Set<string>();
  for (const it of doc.items) if (it.type === 'component') for (const p of it.pads) if (p.net) s.add(p.net);
  return [...s].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** Simple, readable netlist text (for people and for diffing). */
export function netlistText(net: Netlist): string {
  const lines = ['# Copperleaf netlist', '', '# Parts: reference, value, footprint'];
  for (const p of net.parts) lines.push(`${p.ref}\t${p.value}\t${p.footprint}`);
  lines.push('', '# Nets: name: ref.pin ...');
  for (const n of net.nets) lines.push(`${n.name}: ${n.nodes.map((x) => `${x.ref}.${x.pin}`).join(' ')}`);
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------- PCB -> schematic

const MECHANICAL = /^(Mounting hole|Fiducial|Tooling hole|Heatsink)/i;

function refPrefix(ref: string) {
  return ref.replace(/[\d?]+$/, '') || 'U';
}

/** Choose a schematic symbol for a PCB part whose pin numbers match its pads. */
export function symbolForComponent(c: Component, symbols: SymbolDef[]): SymbolDef {
  const pads = [...new Set(c.pads.map((p) => p.num).filter(Boolean))];
  const fits = (s: SymbolDef) => !s.power && s.pins.every((p) => pads.includes(p.num)) && pads.every((n) => s.pins.some((p) => p.num === n));
  const prefix = refPrefix(c.ref);
  const exact = symbols.filter((s) => s.footprint === c.footprint && fits(s));
  const byPrefix = exact.find((s) => s.prefix === prefix) ?? exact[0];
  if (byPrefix) return JSON.parse(JSON.stringify(byPrefix));
  const fp = c.footprint;
  const generic: Record<string, string> = {
    R: 'Resistor',
    C: /electrolytic|polar|tantal|CP_/i.test(fp) ? 'Capacitor (polarised)' : 'Capacitor',
    L: 'Inductor',
    D: /LED/i.test(fp) ? 'LED' : 'Diode',
    F: 'Fuse',
    Y: 'Crystal',
    SW: 'Push button',
    BT: 'Battery',
    RV: 'Potentiometer',
    J: `Connector 1x${pads.length}`,
  };
  const g = symbols.find((s) => s.name === generic[prefix] && fits(s));
  if (g) return JSON.parse(JSON.stringify(g));
  // Fall back to a box with one pin per pad, split left/right.
  const sorted = pads.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const half = Math.ceil(sorted.length / 2);
  const pin = (n: string): SymPin => ({ num: n, name: n, x: 0, y: 0, dir: 0, len: 2.54 });
  const box = boxSymbol(sorted.slice(0, half).map(pin), sorted.slice(half).reverse().map(pin));
  return { name: fp, category: 'From PCB', prefix, value: c.value, footprint: fp, description: `Made from the PCB footprint ${fp}`, showPinNumbers: true, ...box };
}

/** Pad key used by computeConnectivity for through-hole/SMD pads. */
function padKey(owner: string, p: Pt) {
  return `${owner}@${p.x.toFixed(4)},${p.y.toFixed(4)}`;
}

/** Where label text should go so it points away from the symbol body. */
function labelRot(dirToBody: number) {
  return ({ 0: 180, 180: 0, 270: 90, 90: 270 } as Record<number, number>)[((dirToBody % 360) + 360) % 360] ?? 0;
}

/**
 * Copy copper connections from the PCB into the schematic as net labels on pins,
 * for any pads the copper joins but the schematic does not.
 * Returns the number of labels added and any conflicts (copper joining two named nets).
 */
export function labelCopperConnections(doc: Doc): { added: number; conflicts: string[] } {
  const sch = doc.schematic;
  if (!sch) return { added: 0, conflicts: [] };
  const { uf } = computeConnectivity(doc);
  const conn = connectivity(sch);
  // schematic net of each (ref, pin), and pins by (ref, pin)
  const schNet = new Map<string, string>();
  const pinAt = new Map<string, WorldPin>();
  for (const n of conn.nets)
    for (const p of n.pins) {
      if (p.sym.def.power) continue;
      const k = `${p.sym.ref}.${p.pin.num}`;
      if (!pinAt.has(k)) pinAt.set(k, p);
      if (n.pins.filter((q) => !q.sym.def.power).length > 1 || n.named) schNet.set(k, n.name);
    }
  // copper groups: root -> member (ref.pin)
  const groups = new Map<string, string[]>();
  for (const c of doc.items) {
    if (c.type !== 'component') continue;
    for (const p of worldPads(c)) {
      const root = uf.find(padKey(c.id, p));
      const k = `${c.ref}.${p.num}`;
      if (!pinAt.has(k)) continue;
      if (!groups.has(root)) groups.set(root, []);
      const g = groups.get(root)!;
      if (!g.includes(k)) g.push(k);
    }
  }
  const used = new Set([...conn.nets.map((n) => n.name), ...sch.items.filter((i) => i.type === 'label').map((l) => (l as SchLabel).text)]);
  let next = 1;
  const freshName = () => {
    while (used.has('N' + next)) next++;
    used.add('N' + next);
    return 'N' + next;
  };
  let added = 0;
  const conflicts: string[] = [];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const named = [...new Set(members.map((m) => schNet.get(m)).filter((n): n is string => !!n && !n.startsWith('Net-(')))];
    if (named.length > 1) {
      conflicts.push(`Copper joins nets ${named.join(' and ')} (${members.join(', ')})`);
      continue;
    }
    const nets = new Set(members.map((m) => schNet.get(m) ?? `solo:${m}`));
    if (nets.size === 1 && !nets.values().next().value!.startsWith('solo:')) continue; // already connected
    const name = named[0] ?? freshName();
    for (const m of members) {
      if (schNet.get(m) === name) continue;
      const wp = pinAt.get(m)!;
      // Pins already wired to something get the label on their own net instead of moving the wire.
      sch.items.push({ type: 'label', id: newId(doc), x: wp.at.x, y: wp.at.y, text: name, rot: labelRot(pinWorldDir(wp.sym, wp.pin)) });
      added++;
    }
  }
  return { added, conflicts };
}

/**
 * Give every PCB part that has no schematic symbol one, placed on the sheet beside
 * the existing drawing, and label the copper connections between them.
 */
export function mirrorPcbToSchematic(doc: Doc, symbols: SymbolDef[], opts: { connections?: boolean } = {}): string[] {
  doc.schematic ??= { items: [], title: doc.board.name };
  const sch = doc.schematic;
  const symIds = new Set(sch.items.map((i) => i.id));
  const todo = doc.items.filter((c): c is Component => c.type === 'component' && !(c.schId && symIds.has(c.schId)) && !MECHANICAL.test(c.footprint) && c.pads.length > 0);
  if (!todo.length) return [];
  // Start to the right of whatever is already drawn.
  const content = emptyBox();
  for (const it of sch.items) {
    if (it.type === 'symbol') {
      const b = symWorldBox(it);
      boxAdd(boxAdd(content, b.x0, b.y0), b.x1, b.y1);
    } else if (it.type === 'wire') for (const p of it.pts) boxAdd(content, p.x, p.y);
  }
  const x0 = content.x0 <= content.x1 ? Math.ceil((content.x1 + 20) / 2.54) * 2.54 : 25.4;
  const top = content.y0 <= content.y1 ? Math.floor(content.y1 / 2.54) * 2.54 : 101.6;
  let x = x0;
  let y = top;
  let rowH = 0;
  const made: string[] = [];
  const sortRef = (a: Component, b: Component) => a.ref.localeCompare(b.ref, undefined, { numeric: true });
  for (const c of todo.sort(sortRef)) {
    const def = symbolForComponent(c, symbols);
    const sym: SchSymbol = { type: 'symbol', id: newId(doc), def, ref: c.ref, value: c.value, footprint: c.footprint, x: 0, y: 0, rot: 0, mirror: false };
    const b = symLocalBox(sym);
    const w = b.x1 - b.x0 + 12.7;
    const h = b.y1 - b.y0 + 10.16;
    if (x + w > x0 + 127 && x > x0) {
      x = x0;
      y -= rowH;
      rowH = 0;
    }
    const snapG = (v: number) => Math.round(v / 2.54) * 2.54;
    sym.x = snapG(x - b.x0);
    sym.y = snapG(y - b.y1);
    x += w;
    rowH = Math.max(rowH, h);
    sch.items.push(sym);
    c.schId = sym.id;
    made.push(c.ref);
  }
  if (opts.connections !== false) labelCopperConnections(doc);
  return made;
}
