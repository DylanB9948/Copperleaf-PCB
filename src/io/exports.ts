import { zipSync, strToU8 } from 'fflate';
import { buildArtwork, drillPrim, type Prim } from '../model/artwork';
import { itemBox } from '../model/doc';
import { boxAdd, emptyBox } from '../model/geometry';
import type { Component, CopperLayer, Doc, Pt } from '../model/types';
import { exportGerbers } from './gerber';

export function gerberZip(doc: Doc): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  for (const f of exportGerbers(doc)) files[f.name] = strToU8(f.content);
  return zipSync(files, { level: 6 });
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function components(doc: Doc): Component[] {
  return doc.items.filter((i): i is Component => i.type === 'component');
}

function naturalRefSort(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

/** Bill of materials grouped by value + footprint. */
export function bomCsv(doc: Doc): string {
  const groups = new Map<string, Component[]>();
  for (const c of components(doc)) {
    if (c.footprint.startsWith('Mounting hole')) continue;
    const key = `${c.value}\u0000${c.footprint}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(c);
  }
  const rows = [['Item', 'Qty', 'References', 'Value', 'Footprint']];
  let n = 1;
  const sorted = [...groups.values()].sort((a, b) => naturalRefSort(a[0].ref, b[0].ref));
  for (const g of sorted) {
    const refs = g.map((c) => c.ref).sort(naturalRefSort);
    rows.push([String(n++), String(g.length), refs.join(' '), g[0].value, g[0].footprint]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

/** Pick-and-place (centroid) file for SMT assembly. */
export function pickPlaceCsv(doc: Doc): string {
  const rows = [['Designator', 'Value', 'Footprint', 'Mid X (mm)', 'Mid Y (mm)', 'Rotation', 'Layer', 'Type']];
  for (const c of components(doc).sort((a, b) => naturalRefSort(a.ref, b.ref))) {
    const smd = c.pads.every((p) => p.drill === 0);
    rows.push([c.ref, c.value, c.footprint, c.x.toFixed(4), c.y.toFixed(4), String(((c.rot % 360) + 360) % 360), c.side === 'top' ? 'Top' : 'Bottom', smd ? 'SMD' : 'THT']);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

export interface SvgOptions {
  layers: string[]; // copper layer ids, 'silkTop', 'silkBottom', 'outline', 'drill'
  mirror: boolean;
  blackAndWhite: boolean;
}

const SVG_COLORS: Record<string, string> = { top: '#c8352f', in1: '#c9a227', in2: '#8e5bb5', bottom: '#2f8f49', silkTop: '#d9c62b', silkBottom: '#8a7fd6', outline: '#555', drill: '#fff' };

function primSvg(p: Prim, fill: string): string {
  const f = (n: number) => n.toFixed(4);
  switch (p.t) {
    case 'circle':
      return `<circle cx="${f(p.x)}" cy="${f(-p.y)}" r="${f(p.d / 2)}" fill="${fill}"/>`;
    case 'seg':
      return `<line x1="${f(p.a.x)}" y1="${f(-p.a.y)}" x2="${f(p.b.x)}" y2="${f(-p.b.y)}" stroke="${fill}" stroke-width="${f(p.w)}" stroke-linecap="round"/>`;
    case 'rect':
      return `<rect x="${f(-p.w / 2)}" y="${f(-p.h / 2)}" width="${f(p.w)}" height="${f(p.h)}" fill="${fill}" transform="translate(${f(p.x)} ${f(-p.y)}) rotate(${f(-p.rot)})"/>`;
    case 'poly':
      return `<polygon points="${p.pts.map((q) => `${f(q.x)},${f(-q.y)}`).join(' ')}" fill="${fill}"/>`;
  }
}

function polySvg(pts: Pt[], fill: string): string {
  return `<polygon points="${pts.map((q) => `${q.x.toFixed(4)},${(-q.y).toFixed(4)}`).join(' ')}" fill="${fill}"/>`;
}

/** 1:1 scale SVG (units: mm). Useful for printing, toner transfer and documentation. */
export function boardSvg(doc: Doc, opts: SvgOptions): string {
  const art = buildArtwork(doc);
  const b = emptyBox();
  for (const p of doc.board.outline) boxAdd(b, p.x, p.y);
  for (const it of doc.items) {
    const ib = itemBox(it);
    boxAdd(boxAdd(b, ib.x0, ib.y0), ib.x1, ib.y1);
  }
  const m = 2;
  const w = b.x1 - b.x0 + 2 * m;
  const h = b.y1 - b.y0 + 2 * m;
  const color = (k: string) => (opts.blackAndWhite ? '#000' : SVG_COLORS[k]);
  const parts: string[] = [];
  let maskId = 0;
  const order: CopperLayer[] = ['bottom', 'in2', 'in1', 'top'];
  for (const l of order) {
    if (!opts.layers.includes(l) || !art.layers.includes(l)) continue;
    const L = art.copper[l];
    const id = `m${maskId++}`;
    const c = color(l);
    if (L.fills.length) {
      parts.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="${b.x0 - m}" y="${-b.y1 - m}" width="${w}" height="${h}"><rect x="${b.x0 - m}" y="${-b.y1 - m}" width="${w}" height="${h}" fill="#000"/>${L.fills.map((f) => polySvg(f, '#fff')).join('')}${L.clears.map((p) => primSvg(p, '#000')).join('')}${L.spokes.map((p) => primSvg(p, '#fff')).join('')}</mask>`);
      parts.push(`<g mask="url(#${id})"><rect x="${b.x0 - m}" y="${-b.y1 - m}" width="${w}" height="${h}" fill="${c}"/></g>`);
    }
    parts.push(`<g opacity="${opts.blackAndWhite ? 1 : 0.85}">${L.items.map((p) => primSvg(p, c)).join('')}</g>`);
  }
  for (const [k, side] of [
    ['silkBottom', 'bottom'],
    ['silkTop', 'top'],
  ] as const) {
    if (opts.layers.includes(k)) parts.push(`<g>${art.silk[side].map((p) => primSvg(p, color(k))).join('')}</g>`);
  }
  if (opts.layers.includes('outline')) {
    parts.push(`<polygon points="${doc.board.outline.map((q) => `${q.x},${-q.y}`).join(' ')}" fill="none" stroke="${opts.blackAndWhite ? '#000' : '#555'}" stroke-width="0.1"/>`);
  }
  if (opts.layers.includes('outline')) for (const c of art.cutouts) parts.push(`<polygon points="${c.map((q) => `${q.x},${-q.y}`).join(' ')}" fill="#fff" stroke="${opts.blackAndWhite ? '#000' : '#555'}" stroke-width="0.1"/>`);
  if (opts.layers.includes('drill')) parts.push(`<g>${art.drills.map((d) => primSvg(drillPrim(d), '#fff')).join('')}</g>`);
  const flip = opts.mirror ? ` transform="translate(${2 * b.x0 + b.x1 - b.x0} 0) scale(-1 1)"` : '';
  const vb = `${b.x0 - m} ${-b.y1 - m} ${w} ${h}`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="${vb}">\n<rect x="${b.x0 - m}" y="${-b.y1 - m}" width="${w}" height="${h}" fill="#fff"/>\n<g${flip}>${parts.join('\n')}</g>\n</svg>\n`;
}
