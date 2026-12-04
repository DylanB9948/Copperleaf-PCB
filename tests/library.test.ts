import { describe, expect, test } from 'vitest';
import { LIBRARY, type Footprint } from '../src/model/footprints';
import { SYMBOLS } from '../src/sch/symbols';
import type { PadDef } from '../src/model/types';

const EPS = 1e-6;
const byName = new Map<string, Footprint>(LIBRARY.map((f) => [f.name, f]));

function onGrid(v: number, g = 1.27): boolean {
  const k = v / g;
  return Math.abs(k - Math.round(k)) < 1e-6;
}

/** Axis-aligned copper bounds of a pad. */
function bounds(p: PadDef) {
  const rot = ((((p.rot ?? 0) % 180) + 180) % 180);
  const swap = rot === 90;
  const hw = (swap ? p.h : p.w) / 2;
  const hh = (swap ? p.w : p.h) / 2;
  return { x0: p.x - hw, x1: p.x + hw, y0: p.y - hh, y1: p.y + hh };
}

function sameLayer(a: PadDef, b: PadDef): boolean {
  if (a.drill > 0 || b.drill > 0) return true;
  return (a.side ?? 'top') === (b.side ?? 'top');
}

describe('footprint library', () => {
  test('has many unique footprint names', () => {
    const names = LIBRARY.map((f) => f.name);
    const dupes = names.filter((n, i) => names.indexOf(n) !== i);
    expect(dupes).toEqual([]);
    expect(LIBRARY.length).toBeGreaterThan(400);
  });

  test('existing footprint names are still present', () => {
    const legacy = [
      'Resistor 300 mil', 'Resistor 400 mil', 'Resistor 500 mil', 'Trimmer pot (3386)', 'R 0402', 'R 0603', 'R 0805', 'R 1206', 'R 1210', 'R 2512',
      'C 0402', 'C 0603', 'C 0805', 'C 1206', 'C 1210', 'Ceramic cap 2.54mm', 'Ceramic cap 5.08mm', 'Electrolytic 5mm (2mm)', 'Electrolytic 6.3mm (2.5mm)',
      'Electrolytic 8mm (3.5mm)', 'Electrolytic 10mm (5mm)', 'Diode DO-35', 'Diode DO-41', 'LED 3mm', 'LED 5mm', 'LED 0603', 'LED 0805', 'SOD-123',
      'SMA (DO-214AC)', 'TO-92', 'TO-220 vertical', 'SOT-23', 'SOT-23-5', 'SOT-23-6', 'SOT-223', 'DIP-8', 'DIP-14', 'DIP-16', 'DIP-18', 'DIP-20', 'DIP-24',
      'DIP-28', 'DIP-24 (600 mil)', 'DIP-28 (600 mil)', 'DIP-40 (600 mil)', 'SOIC-8', 'SOIC-14', 'SOIC-16', 'TSSOP-8', 'TSSOP-14', 'TSSOP-16', 'TSSOP-20',
      'TSSOP-24', 'TSSOP-28', 'MSOP-8', 'MSOP-10', 'LQFP-32 (7x7, 0.8mm)', 'LQFP-44 (10x10, 0.8mm)', 'LQFP-48 (7x7, 0.5mm)', 'LQFP-64 (10x10, 0.5mm)',
      'QFN-16 (3x3, 0.5mm)', 'QFN-20 (4x4, 0.5mm)', 'QFN-32 (5x5, 0.5mm)', 'Header 1x1', 'Header 1x20', 'Header 2x2', 'Header 2x20', 'Header 1x2 2mm',
      'Header 1x6 2mm', 'Screw terminal 2P 5.08mm', 'Screw terminal 3P 5.08mm', 'Screw terminal 2P 3.5mm', 'Screw terminal 4P 3.5mm', 'Crystal HC-49',
      'Tactile switch 6x6', 'Mounting hole M2.5', 'Mounting hole M3', 'Mounting hole M3 (plated)', 'Mounting hole M4', 'Test point',
    ];
    for (const n of legacy) expect(byName.has(n), n).toBe(true);
  });

  test('every footprint is complete', () => {
    for (const f of LIBRARY) {
      expect(f.category, f.name).toBeTruthy();
      expect(f.prefix, f.name).toBeTruthy();
      expect(f.description, f.name).toBeTruthy();
      expect(f.pads.length, f.name).toBeGreaterThan(0);
      for (const p of f.pads) {
        expect(p.w, `${f.name} pad ${p.num}`).toBeGreaterThan(0);
        expect(p.h, `${f.name} pad ${p.num}`).toBeGreaterThan(0);
        if (p.drill === 0) expect(p.side, `${f.name} pad ${p.num} SMD side`).toBeDefined();
      }
    }
  });

  test('plated holes have an annular ring of at least 0.15 mm and slots are not shorter than their width', () => {
    for (const f of LIBRARY) {
      for (const p of f.pads) {
        const id = `${f.name} pad ${p.num}`;
        if (p.slot !== undefined) expect(p.slot, id).toBeGreaterThanOrEqual(p.drill);
        if (p.drill <= 0 || p.plated === false) continue;
        if (p.slot !== undefined) {
          expect((p.w - p.slot) / 2, id).toBeGreaterThanOrEqual(0.15 - EPS);
          expect((p.h - p.drill) / 2, id).toBeGreaterThanOrEqual(0.15 - EPS);
        } else {
          expect((Math.min(p.w, p.h) - p.drill) / 2, id).toBeGreaterThanOrEqual(0.15 - EPS);
        }
      }
    }
  });

  test('pads with different numbers do not touch', () => {
    for (const f of LIBRARY) {
      const pads = f.pads;
      for (let i = 0; i < pads.length; i++) {
        for (let j = i + 1; j < pads.length; j++) {
          const a = pads[i];
          const b = pads[j];
          if (a.num === b.num || !a.num || !b.num || !sameLayer(a, b)) continue;
          const A = bounds(a);
          const B = bounds(b);
          const gapX = Math.max(A.x0 - B.x1, B.x0 - A.x1);
          const gapY = Math.max(A.y0 - B.y1, B.y0 - A.y1);
          // round pads may sit diagonally closer than their bounding boxes suggest; require a real gap
          const gap = gapX > 0 && gapY > 0 ? Math.hypot(gapX, gapY) : Math.max(gapX, gapY);
          expect(gap, `${f.name}: pads ${a.num} and ${b.num}`).toBeGreaterThanOrEqual(0.1 - EPS);
        }
      }
    }
  });

  test('through-hole footprints with a pad 1 have it at the origin', () => {
    for (const f of LIBRARY) {
      const p1 = f.pads.find((p) => p.num === '1');
      const tht = f.pads.every((p) => p.drill > 0);
      if (!tht || !p1 || f.category === 'Mechanical') continue;
      expect(Math.hypot(p1.x, p1.y), f.name).toBeLessThan(EPS);
    }
  });
});

describe('symbol library', () => {
  test('unique symbol names', () => {
    const names = SYMBOLS.map((s) => s.name);
    const dupes = names.filter((n, i) => names.indexOf(n) !== i);
    expect(dupes).toEqual([]);
    expect(SYMBOLS.length).toBeGreaterThan(150);
  });

  test('default footprints exist and contain every pin number', () => {
    for (const s of SYMBOLS) {
      if (s.power) {
        expect(s.footprint, s.name).toBe('');
        expect(s.pins.length, s.name).toBe(1);
        continue;
      }
      const fp = byName.get(s.footprint);
      expect(fp, `${s.name} -> ${s.footprint}`).toBeDefined();
      const nums = new Set(fp!.pads.map((p) => p.num));
      for (const p of s.pins) expect(nums.has(p.num), `${s.name} pin ${p.num} (${p.name}) in ${s.footprint}`).toBe(true);
    }
  });

  test('pin numbers are unique within a symbol', () => {
    for (const s of SYMBOLS) {
      const nums = s.pins.map((p) => p.num);
      expect(nums.filter((n, i) => nums.indexOf(n) !== i), s.name).toEqual([]);
    }
  });

  test('pin connection points lie on the 1.27 mm grid and do not overlap', () => {
    for (const s of SYMBOLS) {
      const seen = new Set<string>();
      for (const p of s.pins) {
        expect(onGrid(p.x) && onGrid(p.y), `${s.name} pin ${p.num} at (${p.x}, ${p.y})`).toBe(true);
        const key = `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
        expect(seen.has(key), `${s.name} pin ${p.num} overlaps another pin`).toBe(false);
        seen.add(key);
        expect([0, 90, 180, 270]).toContain(p.dir);
      }
    }
  });
});
