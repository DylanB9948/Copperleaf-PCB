import { snap } from '../model/geometry';
import type { SymbolDef, SymPin } from './types';

/** Build a box symbol from pin lists ("1:VCC" or just names). */
export function boxSymbol(left: SymPin[], right: SymPin[], top: SymPin[] = [], bottom: SymPin[] = []): Pick<SymbolDef, 'graphics' | 'pins' | 'refPos' | 'valuePos'> {
  const P = 2.54;
  const rows = Math.max(left.length, right.length, 1);
  const cols = Math.max(top.length, bottom.length, 0);
  const hgt = (rows + 1) * P;
  const half = Math.max(5.08, Math.ceil(((cols + 1) * P) / 2 / P) * P, Math.ceil((Math.max(0, ...[...left, ...right].map((p) => p.name.length)) * 1.2) / P) * P);
  const topY = Math.ceil(hgt / 2 / P) * P;
  const pins: SymPin[] = [];
  left.forEach((p, i) => pins.push({ ...p, x: -half - P, y: topY - (i + 1) * P, dir: 0, len: P }));
  right.forEach((p, i) => pins.push({ ...p, x: half + P, y: topY - (i + 1) * P, dir: 180, len: P }));
  const tx0 = -((top.length - 1) * P) / 2;
  top.forEach((p, i) => pins.push({ ...p, x: snap(tx0 + i * P, 1.27), y: topY + P, dir: 270, len: P }));
  const bx0 = -((bottom.length - 1) * P) / 2;
  const botY = topY - (rows + 1) * P;
  bottom.forEach((p, i) => pins.push({ ...p, x: snap(bx0 + i * P, 1.27), y: botY - P, dir: 90, len: P }));
  return { graphics: [{ t: 'rect', x0: -half, y0: topY, x1: half, y1: botY }], pins, refPos: { x: 0, y: topY + (top.length ? P * 2 : 1.6) }, valuePos: { x: 0, y: botY - (bottom.length ? P * 2 : 1.6) } };
}
