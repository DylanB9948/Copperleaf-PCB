import { boxAdd, emptyBox, boxValid } from '../model/geometry';
import { symWorldBox } from './netlist';
import { SvgPainter } from './painter';
import { drawSchematic } from './render';
import type { Schematic } from './types';

/** The whole schematic as an SVG drawing with a small title block. */
export function schematicSvg(sch: Schematic, opts: { monochrome?: boolean } = {}): string {
  const b = emptyBox();
  for (const it of sch.items) {
    if (it.type === 'symbol') {
      const sb = symWorldBox(it);
      boxAdd(boxAdd(b, sb.x0, sb.y0, 3), sb.x1, sb.y1, 3);
    } else if (it.type === 'wire') for (const p of it.pts) boxAdd(b, p.x, p.y, 2);
    else boxAdd(b, it.x, it.y, 8);
  }
  if (!boxValid(b)) boxAdd(boxAdd(b, 0, 0), 100, 70);
  const m = 8;
  const x0 = b.x0 - m;
  const y0 = b.y0 - m - 8; // room for the title block
  const w = b.x1 - b.x0 + 2 * m;
  const h = b.y1 - b.y0 + 2 * m + 8;
  const p = new SvgPainter();
  drawSchematic(p, sch, { monochrome: opts.monochrome });
  const date = new Date().toISOString().slice(0, 10);
  p.text(sch.title || 'Schematic', x0 + 4, y0 + 4, 2.2, '#000', 'left', false, true);
  p.text(`${date} · Copperleaf PCB`, x0 + w - 4, y0 + 4, 1.4, '#555', 'right');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="${x0} ${-(y0 + h)} ${w} ${h}">\n<rect x="${x0}" y="${-(y0 + h)}" width="${w}" height="${h}" fill="#fff"/>\n<rect x="${x0 + 1}" y="${-(y0 + h) + 1}" width="${w - 2}" height="${h - 2}" fill="none" stroke="#999" stroke-width="0.25"/>\n${p.parts.join('\n')}\n</svg>\n`;
}
