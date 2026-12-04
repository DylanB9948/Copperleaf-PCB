import { describe, expect, test } from 'vitest';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { buildArtwork } from '../src/model/artwork';
import { componentFromFootprint, newDoc, worldPads } from '../src/model/doc';
import { runDrc } from '../src/model/drc';
import { LIBRARY } from '../src/model/footprints';
import { fillet, polyArea } from '../src/model/geometry';
import { excellon, exportGerbers } from '../src/io/gerber';
import { bomCsv, pickPlaceCsv, boardSvg } from '../src/io/exports';
import { importKicadMod } from '../src/io/kicad';
import { parseLen } from '../src/ui/units';
import type { Doc } from '../src/model/types';

const demo = (): Doc => JSON.parse(readFileSync(new URL('../examples/555-blinker.clpcb', import.meta.url), 'utf8'));

describe('geometry', () => {
  test('polygon area is positive for counter-clockwise polygons', () => {
    expect(polyArea([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }])).toBe(1);
  });
});

describe('footprints', () => {
  test('every built-in footprint has unique-name and valid pads', () => {
    const names = new Set<string>();
    for (const fp of LIBRARY) {
      expect(names.has(fp.name), fp.name).toBe(false);
      names.add(fp.name);
      expect(fp.pads.length).toBeGreaterThan(0);
      for (const p of fp.pads) {
        expect(p.w).toBeGreaterThan(0);
        expect(p.h).toBeGreaterThan(0);
        if (p.drill > 0 && p.plated !== false) expect(Math.min(p.w, p.h)).toBeGreaterThan(p.drill);
      }
    }
  });

  test('bottom-side components are mirrored and SMD pads move to the bottom', () => {
    const doc = newDoc();
    const fp = LIBRARY.find((f) => f.name === 'SOT-23')!;
    const c = componentFromFootprint(doc, fp, 10, 10, 0, 'bottom');
    const pads = worldPads(c);
    expect(pads[0].x).toBeCloseTo(10 + 1.1375);
    expect(pads.every((p) => p.side === 'bottom')).toBe(true);
  });
});

describe('artwork & DRC', () => {
  test('demo board has a clipped ground plane with thermal reliefs', () => {
    const art = buildArtwork(demo());
    expect(art.copper.bottom.fills.length).toBe(1);
    expect(art.copper.bottom.spokes.length).toBe(16); // 4 connected pads x 4 spokes
  });

  test('demo board passes DRC', () => {
    expect(runDrc(demo())).toEqual([]);
  });

  test('DRC catches a trace that is too close to a pad', () => {
    const doc = demo();
    // U1 pin 2 is at (17.78, 22.86); run a trace right past it.
    doc.items.push({ type: 'track', id: 'x1', layer: 'top', width: 0.4, pts: [{ x: 16, y: 21.85 }, { x: 19.5, y: 21.85 }] });
    expect(runDrc(doc).some((v) => v.message.startsWith('Clearance'))).toBe(true);
  });
});

describe('manufacturing output', () => {
  test('Gerber files are well formed', () => {
    const files = exportGerbers(demo());
    const names = files.map((f) => f.name);
    for (const ext of ['GTL', 'GBL', 'GTS', 'GBS', 'GTO', 'GBO', 'GTP', 'GBP', 'GKO', 'DRL']) expect(names.some((n) => n.endsWith('.' + ext)), ext).toBe(true);
    for (const f of files.filter((f) => /\.G..$/.test(f.name))) {
      expect(f.content).toContain('%FSLAX46Y46*%');
      expect(f.content).toContain('%MOMM*%');
      expect(f.content.trim().endsWith('M02*')).toBe(true);
      // every used aperture is defined
      const defined = new Set([...f.content.matchAll(/%ADD(\d+)/g)].map((m) => m[1]));
      for (const m of f.content.matchAll(/^D(\d+)\*$/gm)) expect(defined.has(m[1]), `${f.name} D${m[1]}`).toBe(true);
      // regions are balanced
      expect((f.content.match(/G36\*/g) ?? []).length).toBe((f.content.match(/G37\*/g) ?? []).length);
    }
    const out = process.env.GERBER_OUT;
    if (out) {
      mkdirSync(out, { recursive: true });
      for (const f of files) writeFileSync(`${out}/${f.name}`, f.content);
    }
  });

  test('copper layer with a fill uses clear polarity for clearances', () => {
    const gbl = exportGerbers(demo()).find((f) => f.name.endsWith('.GBL'))!.content;
    expect(gbl.indexOf('%LPC*%')).toBeGreaterThan(gbl.indexOf('G36*'));
    expect(gbl.lastIndexOf('%LPD*%')).toBeGreaterThan(gbl.indexOf('%LPC*%'));
  });

  test('Excellon drill groups holes by tool', () => {
    const d = excellon([{ x: 1, y: 2, d: 0.8 }, { x: 3, y: 4, d: 1.0 }, { x: 5, y: 6, d: 0.8 }], true);
    expect(d).toContain('T1C0.800');
    expect(d).toContain('T2C1.000');
    expect(d).toContain('X5.000Y6.000');
    expect(d.trim().endsWith('M30')).toBe(true);
  });

  test('BOM, pick & place and SVG', () => {
    const doc = demo();
    const bom = bomCsv(doc);
    expect(bom.split('\n')[0]).toBe('Item,Qty,References,Value,Footprint');
    expect(bom).toContain('NE555');
    expect(bom).not.toContain('Mounting hole');
    expect(pickPlaceCsv(doc)).toContain('U1,NE555,DIP-8');
    expect(boardSvg(doc, { layers: ['top', 'bottom', 'silkTop', 'outline', 'drill'], mirror: false, blackAndWhite: false })).toMatch(/^<\?xml[\s\S]*<\/svg>\n$/);
  });
});

describe('slots, cut-outs and fillets', () => {
  test('slots are routed with G85 in the drill file', () => {
    const d = excellon([{ x: 0, y: 0, d: 1, slot: { a: { x: -1, y: 0 }, b: { x: 1, y: 0 } } }], true);
    expect(d).toContain('X-1.000Y0.000G85X1.000Y0.000');
  });

  test('cut-outs appear in the outline Gerber and clear copper fills', () => {
    const doc = demo();
    doc.board.cutouts = [[{ x: 2, y: 10 }, { x: 4, y: 10 }, { x: 4, y: 14 }, { x: 2, y: 14 }]];
    const gko = exportGerbers(doc).find((f) => f.name.endsWith('.GKO'))!.content;
    expect((gko.match(/D02\*/g) ?? []).length).toBe(2);
    const art = buildArtwork(doc);
    expect(art.copper.bottom.clears.some((c) => c.t === 'poly' && c.pts.length === 4)).toBe(true);
  });

  test('teardrops are added where traces meet round pads', () => {
    const doc = demo();
    const before = buildArtwork(doc).copper.top.items.filter((p) => p.t === 'poly').length;
    doc.settings.rules.teardrops = true;
    const after = buildArtwork(doc).copper.top.items.filter((p) => p.t === 'poly').length;
    expect(after).toBeGreaterThan(before);
    expect(runDrc(doc)).toEqual([]);
  });

  test('keep-out areas clear fills and are checked by DRC', () => {
    const doc = demo();
    doc.items.push({ type: 'fill', id: 'k1', layer: 'bottom', keepout: true, clearance: 0, pts: [{ x: 1, y: 1 }, { x: 6, y: 1 }, { x: 6, y: 6 }, { x: 1, y: 6 }] });
    const art = buildArtwork(doc);
    expect(art.copper.bottom.fills).toHaveLength(1); // the keep-out is not a copper fill
    expect(art.copper.bottom.clears.some((c) => c.t === 'poly' && c.pts[0].x === 1)).toBe(true);
    expect(runDrc(doc)).toEqual([]);
    doc.items.push({ type: 'via', id: 'v9', x: 3, y: 3, d: 1, drill: 0.5 });
    expect(runDrc(doc).some((v) => v.message.startsWith('Copper inside a keep-out'))).toBe(true);
  });

  test('fillet rounds a corner without moving the end points', () => {
    const pts = fillet([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 2, false);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 10, y: 10 });
    expect(pts.length).toBeGreaterThan(4);
    // every arc point is 2 mm from the arc centre (8, 2)
    for (const p of pts.slice(1, -1)) expect(Math.hypot(p.x - 8, p.y - 2)).toBeCloseTo(2, 5);
  });
});

describe('import', () => {
  test('KiCad footprint import', () => {
    const fp = importKicadMod(`(footprint "R_0805_2012Metric" (version 20221018)
      (descr "Resistor SMD 0805")
      (fp_text reference "REF**" (at 0 -1.65) (layer "F.SilkS"))
      (fp_line (start -0.227064 -0.735) (end 0.227064 -0.735) (stroke (width 0.12) (type solid)) (layer "F.SilkS"))
      (pad "1" smd roundrect (at -0.9125 0) (size 1.025 1.4) (layers "F.Cu" "F.Paste" "F.Mask") (roundrect_rratio 0.243902))
      (pad "2" smd roundrect (at 0.9125 0) (size 1.025 1.4) (layers "F.Cu" "F.Paste" "F.Mask")))`);
    expect(fp.prefix).toBe('R');
    expect(fp.pads).toHaveLength(2);
    expect(fp.pads[0]).toMatchObject({ num: '1', x: -0.9125, shape: 'roundrect', w: 1.025, h: 1.4, drill: 0, side: 'top' });
    expect(fp.graphics[0]).toMatchObject({ t: 'line' });
    expect(fp.refPos.y).toBeCloseTo(1.65);
  });

  test('KiCad oval drills become slots', () => {
    const fp = importKicadMod(`(footprint "Jack" (pad "1" thru_hole oval (at 0 0) (size 2 3.5) (drill oval 1 2.5) (layers "*.Cu" "*.Mask")))`);
    expect(fp.pads[0]).toMatchObject({ drill: 1, slot: 2.5, rot: 90, w: 3.5, h: 2 });
  });

  test('length parsing with units', () => {
    expect(parseLen('10mil', 'mm')).toBeCloseTo(0.254);
    expect(parseLen('0.1"', 'mm')).toBeCloseTo(2.54);
    expect(parseLen('2', 'mm')).toBe(2);
    expect(parseLen('10', 'in')).toBeCloseTo(0.254);
    expect(parseLen('abc', 'mm')).toBeNull();
  });
});
