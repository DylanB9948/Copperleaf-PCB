import type { Pt } from './types';

export const DEG = Math.PI / 180;

export function rotatePt(p: Pt, deg: number): Pt {
  if (!deg) return { x: p.x, y: p.y };
  const a = deg * DEG;
  const c = Math.cos(a);
  const s = Math.sin(a);
  // Snap tiny values so 90-degree rotations stay exact on grid.
  return { x: clean(p.x * c - p.y * s), y: clean(p.x * s + p.y * c) };
}

export function clean(v: number): number {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Distance from point p to segment ab. */
export function distPtSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function segsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a);
  const d2 = o(c, d, b);
  const d3 = o(a, b, c);
  const d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Minimum distance between two segments. */
export function distSegSeg(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segsIntersect(a, b, c, d)) return 0;
  return Math.min(distPtSeg(a, c, d), distPtSeg(b, c, d), distPtSeg(c, a, b), distPtSeg(d, a, b));
}

export function pointInPoly(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function polyArea(poly: Pt[]): number {
  // Shoelace formula: positive for counter-clockwise polygons.
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j].x * poly[i].y - poly[i].x * poly[j].y;
  return s / 2;
}

export interface BBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function emptyBox(): BBox {
  return { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
}

export function boxAdd(b: BBox, x: number, y: number, r = 0): BBox {
  b.x0 = Math.min(b.x0, x - r);
  b.y0 = Math.min(b.y0, y - r);
  b.x1 = Math.max(b.x1, x + r);
  b.y1 = Math.max(b.y1, y + r);
  return b;
}

export function boxValid(b: BBox): boolean {
  return b.x0 <= b.x1 && b.y0 <= b.y1;
}

export function boxesOverlap(a: BBox, b: BBox, margin = 0): boolean {
  return a.x0 - margin <= b.x1 && b.x0 - margin <= a.x1 && a.y0 - margin <= b.y1 && b.y0 - margin <= a.y1;
}

export function snap(v: number, grid: number): number {
  if (!grid) return v;
  return clean(Math.round(v / grid) * grid);
}

export function snapPt(p: Pt, grid: number): Pt {
  return { x: snap(p.x, grid), y: snap(p.y, grid) };
}

/** Constrain b relative to a to 0/45/90 degree directions. */
export function constrain45(a: Pt, b: Pt): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const len = Math.abs(Math.cos(ang)) > 0.5 && Math.abs(Math.sin(ang)) > 0.5 ? Math.max(Math.abs(dx), Math.abs(dy)) * Math.SQRT2 : Math.hypot(dx, dy);
  return { x: clean(a.x + Math.cos(ang) * len), y: clean(a.y + Math.sin(ang) * len) };
}

/** Polygon approximating a circle. */
export function circlePoly(cx: number, cy: number, r: number, n = 32): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return out;
}

export function rectPoly(cx: number, cy: number, w: number, h: number, rot: number): Pt[] {
  const hw = w / 2;
  const hh = h / 2;
  return [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ].map((p) => {
    const r = rotatePt(p, rot);
    return { x: r.x + cx, y: r.y + cy };
  });
}

export function octagonPoly(cx: number, cy: number, w: number, h: number, rot: number): Pt[] {
  const hw = w / 2;
  const hh = h / 2;
  const c = Math.min(w, h) * (1 - 1 / (1 + Math.SQRT2)) * 0.5; // corner cut for a regular octagon
  const pts = [
    { x: -hw + c, y: -hh },
    { x: hw - c, y: -hh },
    { x: hw, y: -hh + c },
    { x: hw, y: hh - c },
    { x: hw - c, y: hh },
    { x: -hw + c, y: hh },
    { x: -hw, y: hh - c },
    { x: -hw, y: -hh + c },
  ];
  return pts.map((p) => {
    const r = rotatePt(p, rot);
    return { x: r.x + cx, y: r.y + cy };
  });
}

export function normAngle(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  return clean(a);
}

/** Rectangle with rounded corners (radius r), as a polygon. */
export function roundRectPoly(cx: number, cy: number, w: number, h: number, rot: number, r: number): Pt[] {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  const hw = w / 2 - r;
  const hh = h / 2 - r;
  const pts: Pt[] = [];
  const corners: [number, number, number][] = [
    [hw, -hh, -90],
    [hw, hh, 0],
    [-hw, hh, 90],
    [-hw, -hh, 180],
  ];
  for (const [x, y, a0] of corners)
    for (let i = 0; i <= 4; i++) {
      const a = ((a0 + i * 22.5) * Math.PI) / 180;
      const p = rotatePt({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r }, rot);
      pts.push({ x: p.x + cx, y: p.y + cy });
    }
  return pts;
}

/**
 * Round the corners of a polyline/polygon with arcs of radius r (approximated
 * by short segments). Used for curved traces and rounded board outlines.
 */
export function fillet(pts: Pt[], r: number, closed: boolean, only?: number): Pt[] {
  if (r <= 0 || pts.length < 3) return pts.map((p) => ({ ...p }));
  const n = pts.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const isEnd = !closed && (i === 0 || i === n - 1);
    if (isEnd || (only !== undefined && only !== i)) {
      out.push({ ...p });
      continue;
    }
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const v1 = { x: a.x - p.x, y: a.y - p.y };
    const v2 = { x: b.x - p.x, y: b.y - p.y };
    const l1 = Math.hypot(v1.x, v1.y);
    const l2 = Math.hypot(v2.x, v2.y);
    if (l1 < 1e-9 || l2 < 1e-9) {
      out.push({ ...p });
      continue;
    }
    const u1 = { x: v1.x / l1, y: v1.y / l1 };
    const u2 = { x: v2.x / l2, y: v2.y / l2 };
    const cos = u1.x * u2.x + u1.y * u2.y;
    const ang = Math.acos(Math.max(-1, Math.min(1, cos)));
    if (ang < 1e-3 || Math.PI - ang < 1e-3) {
      out.push({ ...p });
      continue;
    }
    // Distance from the corner to the tangent points, limited to half of each leg.
    let t = r / Math.tan(ang / 2);
    t = Math.min(t, l1 / 2, l2 / 2);
    const rr = t * Math.tan(ang / 2);
    const t1 = { x: p.x + u1.x * t, y: p.y + u1.y * t };
    const t2 = { x: p.x + u2.x * t, y: p.y + u2.y * t };
    const bis = { x: u1.x + u2.x, y: u1.y + u2.y };
    const bl = Math.hypot(bis.x, bis.y);
    const d = rr / Math.sin(ang / 2);
    const c = { x: p.x + (bis.x / bl) * d, y: p.y + (bis.y / bl) * d };
    const a0 = Math.atan2(t1.y - c.y, t1.x - c.x);
    let a1 = Math.atan2(t2.y - c.y, t2.x - c.x);
    let span = a1 - a0;
    while (span > Math.PI) span -= 2 * Math.PI;
    while (span < -Math.PI) span += 2 * Math.PI;
    a1 = a0 + span;
    const steps = Math.max(2, Math.ceil(Math.abs(span) / (Math.PI / 16)));
    for (let k = 0; k <= steps; k++) {
      const aa = a0 + (span * k) / steps;
      out.push({ x: clean(c.x + Math.cos(aa) * rr), y: clean(c.y + Math.sin(aa) * rr) });
    }
  }
  return out;
}
