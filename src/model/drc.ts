// Design rule check: clearances between unconnected copper, minimum sizes,
// annular rings and board-edge clearance.
import { allPads, buildArtwork, type Prim } from './artwork';
import { copperLayers } from './doc';
import { boxAdd, boxesOverlap, distPtSeg, distSegSeg, emptyBox, pointInPoly, rectPoly, type BBox } from './geometry';
import type { Doc, Pt } from './types';

export interface Violation {
  message: string;
  x: number;
  y: number;
  ids: string[];
}

type Shape = { kind: 'cap'; a: Pt; b: Pt; r: number } | { kind: 'poly'; pts: Pt[] };

function toShape(p: Prim): Shape {
  switch (p.t) {
    case 'circle':
      return { kind: 'cap', a: { x: p.x, y: p.y }, b: { x: p.x, y: p.y }, r: p.d / 2 };
    case 'seg':
      return { kind: 'cap', a: p.a, b: p.b, r: p.w / 2 };
    case 'rect':
      return { kind: 'poly', pts: rectPoly(p.x, p.y, p.w, p.h, p.rot) };
    case 'poly':
      return { kind: 'poly', pts: p.pts };
  }
}

function shapeBox(s: Shape): BBox {
  const b = emptyBox();
  if (s.kind === 'cap') {
    boxAdd(b, s.a.x, s.a.y, s.r);
    boxAdd(b, s.b.x, s.b.y, s.r);
  } else for (const p of s.pts) boxAdd(b, p.x, p.y);
  return b;
}

function edges(pts: Pt[]): [Pt, Pt][] {
  return pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
}

/** Gap between two shapes (<= 0 means touching / overlapping). */
export function shapeGap(s: Shape, t: Shape): number {
  if (s.kind === 'cap' && t.kind === 'cap') return distSegSeg(s.a, s.b, t.a, t.b) - s.r - t.r;
  if (s.kind === 'poly' && t.kind === 'cap') return shapeGap(t, s);
  if (s.kind === 'cap' && t.kind === 'poly') {
    if (pointInPoly(s.a, t.pts) || pointInPoly(s.b, t.pts)) return -1;
    let d = Infinity;
    for (const [a, b] of edges(t.pts)) d = Math.min(d, distSegSeg(s.a, s.b, a, b));
    return d - s.r;
  }
  const p = s as { pts: Pt[] };
  const q = t as { pts: Pt[] };
  if (pointInPoly(p.pts[0], q.pts) || pointInPoly(q.pts[0], p.pts)) return -1;
  let d = Infinity;
  for (const [a, b] of edges(p.pts)) for (const [c, e] of edges(q.pts)) d = Math.min(d, distSegSeg(a, b, c, e));
  return d;
}

class UnionFind {
  private p = new Map<string, string>();
  find(a: string): string {
    let r = this.p.get(a) ?? a;
    if (r !== a) {
      r = this.find(r);
      this.p.set(a, r);
    }
    return r;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p.set(ra, rb);
  }
}

interface Elem {
  key: string; // unique copper element key (owner + pad index)
  owner: string;
  shape: Shape;
  box: BBox;
  prim: Prim;
}

/** Group copper into electrically connected nets (geometric connectivity). */
export function computeConnectivity(doc: Doc) {
  const art = buildArtwork(doc);
  const uf = new UnionFind();
  const perLayer: Elem[][] = [];
  const polyline = new Set(doc.items.filter((i) => i.type === 'track' || i.type === 'text').map((i) => i.id));
  const keyOf = (p: Prim) => (polyline.has(p.o!) ? p.o! : `${p.o}@${primCenter(p)}`);
  // Net of each pad element, keyed like the elements.
  const netOfKey = new Map<string, string>();
  for (const p of allPads(doc)) if (p.net) netOfKey.set(`${p.ownerId}@${p.x.toFixed(4)},${p.y.toFixed(4)}`, p.net);
  // Through-hole pads/vias connect layers: key them identically on every layer.
  for (const l of art.layers) {
    const elems: Elem[] = [];
    art.copper[l].items.forEach((p) => {
      if (!p.o) return;
      const key = keyOf(p);
      const shape = toShape(p);
      elems.push({ key, owner: p.o, shape, box: shapeBox(shape), prim: p });
    });
    // Sweep line: sort by left edge so each element only checks its neighbours.
    elems.sort((p, q) => p.box.x0 - q.box.x0);
    perLayer.push(elems);
    for (let i = 0; i < elems.length; i++)
      for (let j = i + 1; j < elems.length; j++) {
        const a = elems[i];
        const b = elems[j];
        if (b.box.x0 > a.box.x1 + 1e-4) break;
        if (!boxesOverlap(a.box, b.box, 1e-4)) continue;
        if (uf.find(a.key) === uf.find(b.key)) continue;
        if (shapeGap(a.shape, b.shape) <= 1e-4) uf.union(a.key, b.key);
      }
    // Everything joined to the same copper fill is connected.
    for (const members of art.copper[l].fillMembers) {
      const keys = members.filter((m) => m.o).map(keyOf);
      for (let i = 1; i < keys.length; i++) uf.union(keys[0], keys[i]);
    }
  }
  return { art, uf, perLayer, netOfKey };
}


// Pads and vias are keyed by owner + position so the same hole links every layer.
function primCenter(p: Prim): string {
  let x: number;
  let y: number;
  if (p.t === 'seg') {
    x = (p.a.x + p.b.x) / 2;
    y = (p.a.y + p.b.y) / 2;
  } else if (p.t === 'poly') {
    x = p.pts.reduce((s, q) => s + q.x, 0) / p.pts.length;
    y = p.pts.reduce((s, q) => s + q.y, 0) / p.pts.length;
  } else {
    x = p.x;
    y = p.y;
  }
  return `${x.toFixed(4)},${y.toFixed(4)}`;
}

export function runDrc(doc: Doc): Violation[] {
  const rules = doc.settings.rules;
  const out: Violation[] = [];
  const { uf, perLayer, art, netOfKey } = computeConnectivity(doc);
  const layers = copperLayers(doc);

  perLayer.forEach((elems, li) => {
    for (let i = 0; i < elems.length; i++)
      for (let j = i + 1; j < elems.length; j++) {
        const a = elems[i];
        const b = elems[j];
        if (b.box.x0 > a.box.x1 + rules.clearance) break;
        if (!boxesOverlap(a.box, b.box, rules.clearance)) continue;
        if (uf.find(a.key) === uf.find(b.key)) continue;
        if (a.owner === b.owner) continue; // pads within one footprint are the footprint's business
        const na = netOfKey.get(a.key);
        if (na && na === netOfKey.get(b.key)) continue; // same net: touching is harmless
        const g = shapeGap(a.shape, b.shape);
        if (g < rules.clearance - 1e-4) {
          const ca = a.shape.kind === 'cap' ? a.shape.a : a.shape.pts[0];
          const cb = b.shape.kind === 'cap' ? b.shape.a : b.shape.pts[0];
          out.push({ message: `Clearance ${g.toFixed(3)} mm < ${rules.clearance} mm on ${layers[li]}`, x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2, ids: [a.owner, b.owner] });
        }
      }
  });

  // Shorts between different nets, and nets that are not fully routed.
  const netsByRoot = new Map<string, Map<string, Pt>>();
  const rootsByNet = new Map<string, Map<string, Pt>>();
  for (const elems of perLayer)
    for (const e of elems) {
      const net = netOfKey.get(e.key);
      if (!net) continue;
      const root = uf.find(e.key);
      const at = e.shape.kind === 'cap' ? e.shape.a : e.shape.pts[0];
      if (!netsByRoot.has(root)) netsByRoot.set(root, new Map());
      netsByRoot.get(root)!.set(net, at);
      if (!rootsByNet.has(net)) rootsByNet.set(net, new Map());
      rootsByNet.get(net)!.set(root, at);
    }
  for (const nets of netsByRoot.values()) {
    if (nets.size < 2) continue;
    const at = [...nets.values()][0];
    out.push({ message: `Short circuit between nets ${[...nets.keys()].sort().join(' and ')}`, x: at.x, y: at.y, ids: [] });
  }
  for (const [net, roots] of rootsByNet) {
    if (roots.size < 2) continue;
    const at = [...roots.values()][0];
    out.push({ message: `Net ${net} is not fully connected (${roots.size - 1} connection${roots.size > 2 ? 's' : ''} to route)`, x: at.x, y: at.y, ids: [] });
  }

  for (const it of doc.items) {
    if (it.type === 'track' && (it.layer === 'top' || it.layer === 'bottom' || it.layer === 'in1' || it.layer === 'in2') && it.width < rules.minTrace - 1e-6)
      out.push({ message: `Trace width ${it.width} mm < minimum ${rules.minTrace} mm`, x: it.pts[0].x, y: it.pts[0].y, ids: [it.id] });
    if (it.type === 'via') {
      if (it.drill < rules.minDrill - 1e-6) out.push({ message: `Via drill ${it.drill} mm < minimum ${rules.minDrill} mm`, x: it.x, y: it.y, ids: [it.id] });
      if ((it.d - it.drill) / 2 < rules.minAnnular - 1e-6) out.push({ message: `Via annular ring ${((it.d - it.drill) / 2).toFixed(3)} mm < ${rules.minAnnular} mm`, x: it.x, y: it.y, ids: [it.id] });
    }
  }
  for (const p of allPads(doc)) {
    if (p.drill <= 0) continue;
    if (p.drill < rules.minDrill - 1e-6) out.push({ message: `Pad drill ${p.drill} mm < minimum ${rules.minDrill} mm`, x: p.x, y: p.y, ids: [p.ownerId] });
    if (p.slot && p.slot > p.drill && p.plated !== false && (Math.max(p.w, p.h) - p.slot) / 2 < rules.minAnnular - 1e-6)
      out.push({ message: `Pad ${p.num} slot ring ${((Math.max(p.w, p.h) - p.slot) / 2).toFixed(3)} mm < ${rules.minAnnular} mm`, x: p.x, y: p.y, ids: [p.ownerId] });
    if (p.plated !== false && (Math.min(p.w, p.h) - p.drill) / 2 < rules.minAnnular - 1e-6)
      out.push({ message: `Pad ${p.num} annular ring ${((Math.min(p.w, p.h) - p.drill) / 2).toFixed(3)} mm < ${rules.minAnnular} mm`, x: p.x, y: p.y, ids: [p.ownerId] });
  }

  // Board edge clearance and copper outside the board.
  const outline = doc.board.outline;
  for (const l of art.layers)
    for (const p of art.copper[l].items) {
      if (!p.o) continue;
      const s = toShape(p);
      const pts = s.kind === 'cap' ? [s.a, s.b] : s.pts;
      const r = s.kind === 'cap' ? s.r : 0;
      let d = Infinity;
      for (const ring of [outline, ...art.cutouts]) for (const q of pts) for (const [a, b] of edges(ring)) d = Math.min(d, distPtSeg(q, a, b));
      const outside = pts.some((q) => !pointInPoly(q, outline) || art.cutouts.some((c) => pointInPoly(q, c)));
      if (outside) out.push({ message: `Copper outside the board outline (${l})`, x: pts[0].x, y: pts[0].y, ids: [p.o] });
      else if (d - r < rules.edgeClearance - 1e-4) out.push({ message: `Copper ${(d - r).toFixed(3)} mm from board edge (< ${rules.edgeClearance} mm)`, x: pts[0].x, y: pts[0].y, ids: [p.o] });
    }

  // Copper inside keep-out areas.
  for (const k of doc.items) {
    if (k.type !== 'fill' || !k.keepout || !art.layers.includes(k.layer)) continue;
    const ring = { kind: 'poly' as const, pts: k.pts };
    for (const p of art.copper[k.layer].items) {
      if (!p.o) continue;
      if (shapeGap(toShape(p), ring) <= 0) {
        const s = toShape(p);
        const at = s.kind === 'cap' ? s.a : s.pts[0];
        out.push({ message: `Copper inside a keep-out area (${k.layer})`, x: at.x, y: at.y, ids: [p.o, k.id] });
      }
    }
  }

  // De-duplicate (same items, same message).
  const seen = new Set<string>();
  return out.filter((v) => {
    const k = v.message + v.ids.slice().sort().join(',');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export interface RatLine {
  a: Pt;
  b: Pt;
  net: string;
}

/** Ratsnest: the shortest set of straight lines that would finish routing every net. */
export function ratsnest(doc: Doc): RatLine[] {
  const pads = allPads(doc).filter((p) => p.net);
  if (!pads.length) return [];
  const { uf } = computeConnectivity(doc);
  const byNet = new Map<string, { p: Pt; root: string }[]>();
  for (const p of pads) {
    const root = uf.find(`${p.ownerId}@${p.x.toFixed(4)},${p.y.toFixed(4)}`);
    if (!byNet.has(p.net!)) byNet.set(p.net!, []);
    byNet.get(p.net!)!.push({ p: { x: p.x, y: p.y }, root });
  }
  const out: RatLine[] = [];
  for (const [net, list] of byNet) {
    const groups = new Map<string, Pt[]>();
    for (const e of list) {
      if (!groups.has(e.root)) groups.set(e.root, []);
      groups.get(e.root)!.push(e.p);
    }
    const gs = [...groups.values()];
    if (gs.length < 2) continue;
    // Prim's algorithm over groups, using the closest pad pair between groups.
    const inTree = [gs[0]];
    const rest = gs.slice(1);
    while (rest.length) {
      let best = { d: Infinity, i: 0, a: gs[0][0], b: gs[0][0] };
      for (const t of inTree)
        for (let i = 0; i < rest.length; i++)
          for (const a of t)
            for (const b of rest[i]) {
              const d = Math.hypot(a.x - b.x, a.y - b.y);
              if (d < best.d) best = { d, i, a, b };
            }
      out.push({ a: best.a, b: best.b, net });
      inTree.push(rest.splice(best.i, 1)[0]);
    }
  }
  return out;
}
