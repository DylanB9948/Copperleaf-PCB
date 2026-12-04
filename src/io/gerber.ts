// Gerber RS-274X (with X2 file attributes) and Excellon drill writers.
import { buildArtwork, type Artwork, type Prim } from '../model/artwork';
import { copperLayers } from '../model/doc';
import type { CopperLayer, Doc, Pt, Side } from '../model/types';

const APP = 'Copperleaf PCB';

class GerberWriter {
  private apertures = new Map<string, number>();
  private body: string[] = [];
  private nextD = 10;
  private curAp = -1;
  private polarity: 'D' | 'C' = 'D';

  constructor(private attrs: string[]) {}

  private ap(def: string): number {
    let d = this.apertures.get(def);
    if (d === undefined) {
      d = this.nextD++;
      this.apertures.set(def, d);
    }
    return d;
  }

  private select(def: string) {
    const d = this.ap(def);
    if (d !== this.curAp) {
      this.body.push(`D${d}*`);
      this.curAp = d;
    }
  }

  setPolarity(p: 'D' | 'C') {
    if (p !== this.polarity) {
      this.body.push(`%LP${p}*%`);
      this.polarity = p;
    }
  }

  circleDef(d: number) {
    return `C,${fmtSize(d)}`;
  }

  flash(def: string, x: number, y: number) {
    this.select(def);
    this.body.push(`${xy(x, y)}D03*`);
  }

  line(def: string, a: Pt, b: Pt) {
    this.select(def);
    this.body.push(`${xy(a.x, a.y)}D02*`);
    this.body.push(`${xy(b.x, b.y)}D01*`);
  }

  polyline(def: string, pts: Pt[], close = false) {
    if (pts.length < 2) return;
    this.select(def);
    this.body.push(`${xy(pts[0].x, pts[0].y)}D02*`);
    for (let i = 1; i < pts.length; i++) this.body.push(`${xy(pts[i].x, pts[i].y)}D01*`);
    if (close) this.body.push(`${xy(pts[0].x, pts[0].y)}D01*`);
  }

  region(pts: Pt[]) {
    if (pts.length < 3) return;
    this.body.push('G36*');
    this.body.push(`${xy(pts[0].x, pts[0].y)}D02*`);
    for (let i = 1; i < pts.length; i++) this.body.push(`${xy(pts[i].x, pts[i].y)}D01*`);
    this.body.push(`${xy(pts[0].x, pts[0].y)}D01*`);
    this.body.push('G37*');
  }

  prim(p: Prim) {
    switch (p.t) {
      case 'circle':
        if (p.d > 0) this.flash(this.circleDef(p.d), p.x, p.y);
        break;
      case 'seg':
        if (p.w <= 0) break;
        if (Math.hypot(p.a.x - p.b.x, p.a.y - p.b.y) < 1e-6) this.flash(this.circleDef(p.w), p.a.x, p.a.y);
        else this.line(this.circleDef(p.w), p.a, p.b);
        break;
      case 'rect': {
        const r = ((p.rot % 360) + 360) % 360;
        if (Math.abs(r % 90) < 1e-6) {
          const swap = Math.round(r / 90) % 2 === 1;
          const w = swap ? p.h : p.w;
          const h = swap ? p.w : p.h;
          this.flash(`R,${fmtSize(w)}X${fmtSize(h)}`, p.x, p.y);
        } else {
          const a = (p.rot * Math.PI) / 180;
          const c = Math.cos(a);
          const s = Math.sin(a);
          const corners = [
            [-p.w / 2, -p.h / 2],
            [p.w / 2, -p.h / 2],
            [p.w / 2, p.h / 2],
            [-p.w / 2, p.h / 2],
          ].map(([x, y]) => ({ x: p.x + x * c - y * s, y: p.y + x * s + y * c }));
          this.region(corners);
        }
        break;
      }
      case 'poly':
        this.region(p.pts);
        break;
    }
  }

  toString(): string {
    const head = [
      ...this.attrs.map((a) => `%${a}*%`),
      `%TF.GenerationSoftware,Copperleaf,${APP},0.1*%`,
      '%FSLAX46Y46*%',
      '%MOMM*%',
      'G01*',
    ];
    const aps = [...this.apertures.entries()].map(([def, d]) => {
      const [type, params] = def.split(',');
      return `%ADD${d}${type},${params}*%`;
    });
    return [...head, ...aps, '%LPD*%', ...this.body, 'M02*', ''].join('\n');
  }
}

function fmtSize(v: number): string {
  return (Math.round(v * 1e4) / 1e4).toFixed(4).replace(/\.?0+$/, '') || '0';
}

function coord(v: number): string {
  return String(Math.round(v * 1e6));
}

function xy(x: number, y: number): string {
  return `X${coord(x)}Y${coord(y)}`;
}

export interface OutputFile {
  name: string;
  content: string;
  description: string;
}

function copperFile(doc: Doc, art: Artwork, layer: CopperLayer, index: number, count: number): string {
  const kind = layer === 'top' ? 'Top' : layer === 'bottom' ? 'Bot' : 'Inr';
  const g = new GerberWriter([`TF.FileFunction,Copper,L${index},${kind}`, `TF.FilePolarity,Positive`, `TF.Part,Single`, `TF.SameCoordinates,Original`, `TF.ProjectId,${safe(doc.board.name)},0,${count}`]);
  const L = art.copper[layer];
  g.setPolarity('D');
  for (const f of L.fills) g.region(f);
  if (L.clears.length) {
    g.setPolarity('C');
    for (const p of L.clears) g.prim(p);
  }
  g.setPolarity('D');
  for (const p of L.spokes) g.prim(p);
  for (const p of L.items) g.prim(p);
  return g.toString();
}

function simpleFile(attrs: string[], prims: Prim[]): string {
  const g = new GerberWriter(attrs);
  for (const p of prims) g.prim(p);
  return g.toString();
}

function outlineFile(outline: Pt[], cutouts: Pt[][]): string {
  const g = new GerberWriter(['TF.FileFunction,Profile,NP', 'TF.FilePolarity,Positive', 'TF.SameCoordinates,Original']);
  g.polyline(g.circleDef(0.1), outline, true);
  for (const c of cutouts) g.polyline(g.circleDef(0.1), c, true);
  return g.toString();
}

function safe(s: string): string {
  return (s || 'board').replace(/[^A-Za-z0-9_.-]+/g, '_');
}

/** Excellon drill file. Uses metric, decimal coordinates (widely supported). */
export function excellon(drills: { x: number; y: number; d: number; slot?: { a: Pt; b: Pt } }[], plated: boolean): string {
  const sizes = [...new Set(drills.map((d) => Math.round(d.d * 1000) / 1000))].sort((a, b) => a - b);
  const lines = ['M48', `; DRILL file ${APP} - ${plated ? 'plated' : 'non-plated'} holes`, `; #@! TF.FileFunction,${plated ? 'Plated' : 'NonPlated'},1,2,${plated ? 'PTH' : 'NPTH'}`, 'FMAT,2', 'METRIC,TZ'];
  sizes.forEach((s, i) => lines.push(`T${i + 1}C${s.toFixed(3)}`));
  lines.push('%', 'G90', 'G05');
  sizes.forEach((s, i) => {
    lines.push(`T${i + 1}`);
    for (const d of drills) {
      if (Math.round(d.d * 1000) / 1000 !== s) continue;
      // Slots are routed with G85 (start point, G85, end point) - understood by all major fabs.
      if (d.slot) lines.push(`X${d.slot.a.x.toFixed(3)}Y${d.slot.a.y.toFixed(3)}G85X${d.slot.b.x.toFixed(3)}Y${d.slot.b.y.toFixed(3)}`);
      else lines.push(`X${d.x.toFixed(3)}Y${d.y.toFixed(3)}`);
    }
  });
  lines.push('T0', 'M30', '');
  return lines.join('\n');
}

/** Produce the full manufacturing file set. Protel-style extensions are used as most fabs auto-detect them. */
export function exportGerbers(doc: Doc): OutputFile[] {
  const art = buildArtwork(doc);
  const base = safe(doc.board.name);
  const layers = copperLayers(doc);
  const n = layers.length;
  const files: OutputFile[] = [];
  const ext: Record<CopperLayer, string> = { top: 'GTL', in1: 'G2', in2: 'G3', bottom: 'GBL' };
  layers.forEach((l, i) => files.push({ name: `${base}.${ext[l]}`, content: copperFile(doc, art, l, i + 1, n), description: `${l} copper` }));
  const sides: [Side, string, string][] = [
    ['top', 'T', 'Top'],
    ['bottom', 'B', 'Bot'],
  ];
  for (const [s, c, k] of sides) {
    files.push({ name: `${base}.G${c}S`, content: simpleFile([`TF.FileFunction,Soldermask,${k}`, 'TF.FilePolarity,Negative', 'TF.SameCoordinates,Original'], art.mask[s]), description: `${s} solder mask` });
    files.push({ name: `${base}.G${c}O`, content: simpleFile([`TF.FileFunction,Legend,${k}`, 'TF.FilePolarity,Positive', 'TF.SameCoordinates,Original'], art.silk[s]), description: `${s} silkscreen` });
    files.push({ name: `${base}.G${c}P`, content: simpleFile([`TF.FileFunction,Paste,${k}`, 'TF.FilePolarity,Positive', 'TF.SameCoordinates,Original'], art.paste[s]), description: `${s} solder paste` });
  }
  files.push({ name: `${base}.GKO`, content: outlineFile(doc.board.outline, doc.board.cutouts ?? []), description: 'board outline' });
  const pth = art.drills.filter((d) => d.plated);
  const npth = art.drills.filter((d) => !d.plated);
  files.push({ name: `${base}.DRL`, content: excellon(pth, true), description: 'plated drill' });
  if (npth.length) files.push({ name: `${base}-NPTH.DRL`, content: excellon(npth, false), description: 'non-plated drill' });
  files.push({
    name: 'README.txt',
    description: 'readme',
    content: [
      `Manufacturing files for "${doc.board.name}" generated by ${APP}.`,
      '',
      `Layers: ${n}   Board thickness: ${doc.board.thickness} mm   Units: millimetres`,
      '',
      ...files.map((f) => `${f.name.padEnd(28)} ${f.description}`),
      '',
      'Gerber format: RS-274X (X2 attributes), 4.6 metric. Drill: Excellon, metric, decimal.',
      '',
    ].join('\n'),
  });
  return files;
}
