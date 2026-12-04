// Flattens a document into per-layer drawing primitives. This single function
// feeds the on-screen renderer, Gerber export and the design-rule checker, so
// what you see on screen is exactly what gets manufactured.
import { copperLayers, componentSilk, isCopper, silkLayerFor, textLayoutOf, worldPads, type WorldPad } from './doc';
import { octagonPoly, pointInPoly, polyArea, rotatePt, roundRectPoly } from './geometry';
import type { CopperLayer, Doc, PadDef, Pt, Side } from './types';

export type Prim =
  | { t: 'circle'; x: number; y: number; d: number; o?: string }
  | { t: 'seg'; a: Pt; b: Pt; w: number; o?: string }
  | { t: 'rect'; x: number; y: number; w: number; h: number; rot: number; o?: string }
  | { t: 'poly'; pts: Pt[]; o?: string };

export interface CopperArt {
  fills: Pt[][];
  /** For each fill, the copper primitives that are joined to it. */
  fillMembers: Prim[][];
  clears: Prim[];
  spokes: Prim[];
  items: Prim[];
}

export interface Drill {
  x: number;
  y: number;
  d: number;
  plated: boolean;
  o?: string;
  /** Oval hole: the slot's centre line from a to b (d is the slot width). */
  slot?: { a: Pt; b: Pt };
}

/** Drill for a through-hole pad, including slots. */
export function padDrill(p: PadDef, owner?: string): Drill {
  const d: Drill = { x: p.x, y: p.y, d: p.drill, plated: p.plated !== false, o: owner };
  if (p.slot && p.slot > p.drill + 1e-6) {
    const half = rotatePt({ x: (p.slot - p.drill) / 2, y: 0 }, p.rot ?? 0);
    d.slot = { a: { x: p.x - half.x, y: p.y - half.y }, b: { x: p.x + half.x, y: p.y + half.y } };
  }
  return d;
}

/** Primitive covering the hole itself (round or slot). */
export function drillPrim(d: Drill, grow = 0): Prim {
  return d.slot ? { t: 'seg', a: d.slot.a, b: d.slot.b, w: d.d + 2 * grow } : { t: 'circle', x: d.x, y: d.y, d: d.d + 2 * grow };
}

export interface Artwork {
  layers: CopperLayer[];
  copper: Record<CopperLayer, CopperArt>;
  mask: Record<Side, Prim[]>;
  paste: Record<Side, Prim[]>;
  silk: Record<Side, Prim[]>;
  outline: Pt[];
  cutouts: Pt[][];
  drills: Drill[];
}

/** Primitive(s) for a pad, optionally grown by `e` on every side. */
export function padPrims(p: PadDef, e = 0, owner?: string): Prim[] {
  const w = p.w + 2 * e;
  const h = p.h + 2 * e;
  const rot = p.rot ?? 0;
  if (w <= 0 || h <= 0) return [];
  switch (p.shape) {
    case 'round':
    case 'oval': {
      if (Math.abs(w - h) < 1e-9) return [{ t: 'circle', x: p.x, y: p.y, d: w, o: owner }];
      const d = Math.min(w, h);
      const half = (Math.max(w, h) - d) / 2;
      const dir = w > h ? { x: half, y: 0 } : { x: 0, y: half };
      const r = rotatePt(dir, rot);
      return [{ t: 'seg', a: { x: p.x - r.x, y: p.y - r.y }, b: { x: p.x + r.x, y: p.y + r.y }, w: d, o: owner }];
    }
    case 'rect':
      return [{ t: 'rect', x: p.x, y: p.y, w, h, rot, o: owner }];
    case 'octagon':
      return [{ t: 'poly', pts: octagonPoly(p.x, p.y, w, h, rot), o: owner }];
    case 'roundrect':
      return [{ t: 'poly', pts: roundRectPoly(p.x, p.y, w, h, rot, Math.min(p.w, p.h) * 0.25 + e), o: owner }];
  }
}

/** Grow a primitive by e (used for clearances). */
export function growPrim(pr: Prim, e: number): Prim {
  switch (pr.t) {
    case 'circle':
      return { ...pr, d: pr.d + 2 * e };
    case 'seg':
      return { ...pr, w: pr.w + 2 * e };
    case 'rect':
      return { ...pr, w: pr.w + 2 * e, h: pr.h + 2 * e };
    case 'poly': {
      // Offset a convex-ish polygon outward from its centroid (good enough for pads).
      const cx = pr.pts.reduce((s, p) => s + p.x, 0) / pr.pts.length;
      const cy = pr.pts.reduce((s, p) => s + p.y, 0) / pr.pts.length;
      return {
        ...pr,
        pts: pr.pts.map((p) => {
          const dx = p.x - cx;
          const dy = p.y - cy;
          const l = Math.hypot(dx, dy) || 1;
          return { x: p.x + (dx / l) * e * 1.083, y: p.y + (dy / l) * e * 1.083 };
        }),
      };
    }
  }
}

function emptyCopper(): CopperArt {
  return { fills: [], fillMembers: [], clears: [], spokes: [], items: [] };
}

function polylineSegs(pts: Pt[], w: number, o?: string): Prim[] {
  if (pts.length === 1) return [{ t: 'circle', x: pts[0].x, y: pts[0].y, d: w, o }];
  const out: Prim[] = [];
  for (let i = 0; i + 1 < pts.length; i++) out.push({ t: 'seg', a: pts[i], b: pts[i + 1], w, o });
  return out;
}

/** Clip polygon `subject` against convex polygon `clip` (Sutherland-Hodgman). */
export function clipConvex(subject: Pt[], clip: Pt[]): Pt[] {
  if (polyArea(clip) < 0) clip = [...clip].reverse();
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const inside = (p: Pt) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= -1e-9;
    const inter = (p: Pt, q: Pt): Pt => {
      const a1 = b.y - a.y;
      const b1 = a.x - b.x;
      const c1 = a1 * a.x + b1 * a.y;
      const a2 = q.y - p.y;
      const b2 = p.x - q.x;
      const c2 = a2 * p.x + b2 * p.y;
      const det = a1 * b2 - a2 * b1;
      if (Math.abs(det) < 1e-12) return q;
      return { x: (b2 * c1 - b1 * c2) / det, y: (a1 * c2 - a2 * c1) / det };
    };
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const cur = input[j];
      const prev = input[(j + input.length - 1) % input.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(inter(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(inter(prev, cur));
    }
  }
  return out;
}

export function isConvex(poly: Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const c = poly[(i + 2) % poly.length];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-12) continue;
    const s = Math.sign(z);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

export function allPads(doc: Doc): WorldPad[] {
  const out: WorldPad[] = [];
  for (const it of doc.items) {
    if (it.type === 'component') out.push(...worldPads(it));
    else if (it.type === 'pad') out.push({ ...it, ownerId: it.id, index: -1 });
  }
  return out;
}

export function buildArtwork(doc: Doc): Artwork {
  const layers = copperLayers(doc);
  const copper = { top: emptyCopper(), in1: emptyCopper(), in2: emptyCopper(), bottom: emptyCopper() } as Record<CopperLayer, CopperArt>;
  const art: Artwork = { layers, copper, mask: { top: [], bottom: [] }, paste: { top: [], bottom: [] }, silk: { top: [], bottom: [] }, outline: doc.board.outline, cutouts: doc.board.cutouts ?? [], drills: [] };
  const rules = doc.settings.rules;

  // Every piece of copper on each layer, with what's needed to decide fill connections.
  interface El {
    prims: Prim[];
    x: number;
    y: number;
    size: number;
    rot: number;
    th: boolean;
    fill: boolean;
    net?: string;
  }
  const els: Record<CopperLayer, El[]> = { top: [], in1: [], in2: [], bottom: [] };
  // Non-plated holes: no copper, but fills must keep away from them.
  const holes: Record<CopperLayer, Prim[]> = { top: [], in1: [], in2: [], bottom: [] };

  const addCopper = (layer: CopperLayer, prims: Prim[], fill: boolean, th: boolean, x: number, y: number, size: number, rot: number, net?: string) => {
    if (!layers.includes(layer)) return;
    copper[layer].items.push(...prims);
    els[layer].push({ prims, x, y, size, rot, th, fill, net });
  };

  // Pads
  for (const p of allPads(doc)) {
    const isTH = p.drill > 0;
    const plated = p.plated !== false;
    if (isTH) {
      const drill = padDrill(p, p.ownerId);
      art.drills.push(drill);
      if (plated) for (const l of layers) addCopper(l, padPrims(p, 0, p.ownerId), !!p.fill, true, p.x, p.y, Math.max(p.w, p.h), p.rot ?? 0, p.net);
      else for (const l of layers) holes[l].push(p.w > p.drill || p.h > p.drill ? padPrims(p)[0] : drillPrim(drill));
      for (const s of ['top', 'bottom'] as Side[]) art.mask[s].push(...padPrims(plated ? p : { ...p, w: Math.max(p.w, p.drill), h: Math.max(p.h, p.drill) }, rules.maskExpansion, p.ownerId));
    } else {
      const side = p.side ?? 'top';
      addCopper(side, padPrims(p, 0, p.ownerId), !!p.fill, false, p.x, p.y, Math.max(p.w, p.h), p.rot ?? 0, p.net);
      art.mask[side].push(...padPrims(p, rules.maskExpansion, p.ownerId));
      art.paste[side].push(...padPrims(p, 0, p.ownerId));
    }
  }

  for (const it of doc.items) {
    switch (it.type) {
      case 'via': {
        art.drills.push({ x: it.x, y: it.y, d: it.drill, plated: true, o: it.id });
        for (const l of layers) addCopper(l, [{ t: 'circle', x: it.x, y: it.y, d: it.d, o: it.id }], !!it.fill, true, it.x, it.y, it.d, 0);
        if (!rules.tentVias) for (const s of ['top', 'bottom'] as Side[]) art.mask[s].push({ t: 'circle', x: it.x, y: it.y, d: it.d + 2 * rules.maskExpansion, o: it.id });
        break;
      }
      case 'track': {
        const prims = polylineSegs(it.pts, it.width, it.id);
        if (isCopper(it.layer)) addCopper(it.layer, prims, false, false, 0, 0, 0, 0);
        else art.silk[it.layer === 'silkTop' ? 'top' : 'bottom'].push(...prims);
        break;
      }
      case 'text': {
        const lay = textLayoutOf(it);
        const prims = lay.strokes.flatMap((s) => polylineSegs(s, lay.stroke, it.id));
        if (isCopper(it.layer)) addCopper(it.layer, prims, false, false, 0, 0, 0, 0);
        else art.silk[it.layer === 'silkTop' ? 'top' : 'bottom'].push(...prims);
        break;
      }
      case 'component': {
        const side = silkLayerFor(it.side) === 'silkTop' ? 'top' : 'bottom';
        for (const s of componentSilk(it)) art.silk[side].push(...polylineSegs(s.pts, s.w, it.id));
        break;
      }
    }
  }

  // Teardrops: smooth the joint between a trace and a round through-hole pad or via.
  if (rules.teardrops) {
    const anchors: { x: number; y: number; r: number }[] = [];
    for (const p of allPads(doc)) if (p.drill > 0 && p.plated !== false) anchors.push({ x: p.x, y: p.y, r: Math.min(p.w, p.h) / 2 });
    for (const it of doc.items) if (it.type === 'via') anchors.push({ x: it.x, y: it.y, r: it.d / 2 });
    for (const t of doc.items) {
      if (t.type !== 'track' || !isCopper(t.layer) || t.pts.length < 2) continue;
      for (const [end, next] of [
        [t.pts[0], t.pts[1]],
        [t.pts[t.pts.length - 1], t.pts[t.pts.length - 2]],
      ]) {
        const a = anchors.find((q) => Math.hypot(q.x - end.x, q.y - end.y) < 1e-3);
        if (!a || t.width >= a.r * 1.6) continue;
        const len = Math.hypot(next.x - end.x, next.y - end.y);
        const ux = (next.x - end.x) / len;
        const uy = (next.y - end.y) / len;
        const reach = Math.min(a.r * 1.2, len - a.r * 0.2);
        if (reach <= 0.05) continue;
        const side = (ang: number) => {
          const r = rotatePt({ x: ux, y: uy }, ang);
          return { x: a.x + r.x * a.r * 0.95, y: a.y + r.y * a.r * 0.95 };
        };
        const tip = { x: a.x + ux * (a.r + reach), y: a.y + uy * (a.r + reach) };
        const px = -uy * (t.width / 2);
        const py = ux * (t.width / 2);
        const drop: Prim = { t: 'poly', pts: [side(70), { x: tip.x + px, y: tip.y + py }, { x: tip.x - px, y: tip.y - py }, side(-70)], o: t.id };
        addCopper(t.layer as CopperLayer, [drop], false, false, 0, 0, 0, 0);
      }
    }
  }

  // Copper fills (pours)
  const outline = doc.board.outline;
  const keepouts = doc.items.filter((i) => i.type === 'fill' && i.keepout && i.pts.length >= 3) as { layer: CopperLayer; pts: Pt[] }[];
  const convex = isConvex(outline);
  for (const it of doc.items) {
    if (it.type !== 'fill' || it.keepout || !layers.includes(it.layer) || it.pts.length < 3) continue;
    const L = copper[it.layer];
    const poly = convex ? clipConvex(it.pts, outline) : it.pts;
    if (poly.length < 3) continue;
    L.fills.push(poly);
    const members: Prim[] = [];
    L.fillMembers.push(members);
    const c = it.clearance;
    for (const pr of holes[it.layer]) L.clears.push(growPrim(pr, c));
    for (const fc of els[it.layer]) {
      const connected = (fc.fill || (!!it.net && fc.net === it.net)) && pointInPoly(fc, poly);
      if (!connected) {
        for (const pr of fc.prims) L.clears.push(growPrim(pr, c));
        continue;
      }
      members.push(...fc.prims);
      if (fc.th) {
        // Thermal relief: clear a ring, then four spokes back to the plane.
        const r = fc.size / 2 + c;
        L.clears.push({ t: 'circle', x: fc.x, y: fc.y, d: 2 * r });
        const spokeW = Math.max(rules.minTrace * 1.5, Math.min(0.5, fc.size * 0.35));
        for (const a of [0, 90, 180, 270]) {
          const d = rotatePt({ x: r + 0.15, y: 0 }, a + fc.rot);
          L.spokes.push({ t: 'seg', a: { x: fc.x, y: fc.y }, b: { x: fc.x + d.x, y: fc.y + d.y }, w: spokeW });
        }
      }
    }
    for (const k of keepouts) if (k.layer === it.layer) L.clears.push({ t: 'poly', pts: k.pts });
    // Keep copper back from the board edge and out of cut-outs.
    for (const ring of [outline, ...art.cutouts]) {
      if (ring !== outline && ring.length >= 3) L.clears.push({ t: 'poly', pts: ring });
      for (let i = 0; i < ring.length; i++) L.clears.push({ t: 'seg', a: ring[i], b: ring[(i + 1) % ring.length], w: 2 * rules.edgeClearance });
    }
  }
  return art;
}
