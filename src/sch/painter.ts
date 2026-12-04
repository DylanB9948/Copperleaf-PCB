// A tiny drawing interface so the schematic can be drawn to a canvas (screen)
// or to SVG (export / print) with the same code. World units are mm, Y up.
import type { Pt } from '../model/types';

export type Align = 'left' | 'center' | 'right';

export interface Painter {
  line(pts: Pt[], w: number, color: string, closed?: boolean, fill?: string | null): void;
  circle(x: number, y: number, r: number, w: number, color: string, fill?: string | null): void;
  arc(x: number, y: number, r: number, a0: number, a1: number, w: number, color: string): void;
  text(s: string, x: number, y: number, size: number, color: string, align?: Align, vertical?: boolean, bold?: boolean): void;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Ubuntu, sans-serif';

export class CanvasPainter implements Painter {
  constructor(private ctx: CanvasRenderingContext2D) {}

  line(pts: Pt[], w: number, color: string, closed = false, fill: string | null = null) {
    if (pts.length < 2) return;
    const c = this.ctx;
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    if (closed) c.closePath();
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (w > 0) {
      c.strokeStyle = color;
      c.lineWidth = w;
      c.stroke();
    }
  }

  circle(x: number, y: number, r: number, w: number, color: string, fill: string | null = null) {
    const c = this.ctx;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (w > 0) {
      c.strokeStyle = color;
      c.lineWidth = w;
      c.stroke();
    }
  }

  arc(x: number, y: number, r: number, a0: number, a1: number, w: number, color: string) {
    const c = this.ctx;
    c.beginPath();
    c.arc(x, y, r, (a0 * Math.PI) / 180, (a1 * Math.PI) / 180, a1 < a0);
    c.strokeStyle = color;
    c.lineWidth = w;
    c.stroke();
  }

  text(s: string, x: number, y: number, size: number, color: string, align: Align = 'center', vertical = false, bold = false) {
    const c = this.ctx;
    c.save();
    c.translate(x, y);
    // The world transform flips Y; flip back so glyphs are upright, and scale
    // up the font so tiny mm sizes render crisply.
    c.scale(0.1, -0.1);
    if (vertical) c.rotate(-Math.PI / 2);
    c.font = `${bold ? '600 ' : ''}${size * 10}px ${FONT}`;
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillText(s, 0, 0);
    c.restore();
  }
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
}

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();

/** Collects SVG elements. Y is flipped (SVG is Y-down). */
export class SvgPainter implements Painter {
  parts: string[] = [];

  line(pts: Pt[], w: number, color: string, closed = false, fill: string | null = null) {
    if (pts.length < 2) return;
    const d = pts.map((p) => `${f(p.x)},${f(-p.y)}`).join(' ');
    this.parts.push(`<${closed ? 'polygon' : 'polyline'} points="${d}" fill="${fill ?? 'none'}" stroke="${w > 0 ? color : 'none'}" stroke-width="${f(w)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }

  circle(x: number, y: number, r: number, w: number, color: string, fill: string | null = null) {
    this.parts.push(`<circle cx="${f(x)}" cy="${f(-y)}" r="${f(r)}" fill="${fill ?? 'none'}" stroke="${w > 0 ? color : 'none'}" stroke-width="${f(w)}"/>`);
  }

  arc(x: number, y: number, r: number, a0: number, a1: number, w: number, color: string) {
    const p0 = { x: x + r * Math.cos((a0 * Math.PI) / 180), y: y + r * Math.sin((a0 * Math.PI) / 180) };
    const p1 = { x: x + r * Math.cos((a1 * Math.PI) / 180), y: y + r * Math.sin((a1 * Math.PI) / 180) };
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    const sweep = a1 > a0 ? 0 : 1; // CCW in Y-up is counter-clockwise on paper too, but SVG is Y-down
    this.parts.push(`<path d="M${f(p0.x)},${f(-p0.y)} A${f(r)},${f(r)} 0 ${large} ${sweep} ${f(p1.x)},${f(-p1.y)}" fill="none" stroke="${color}" stroke-width="${f(w)}" stroke-linecap="round"/>`);
  }

  text(s: string, x: number, y: number, size: number, color: string, align: Align = 'center', vertical = false, bold = false) {
    const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
    const rot = vertical ? ` transform="rotate(-90 ${f(x)} ${f(-y)})"` : '';
    this.parts.push(`<text x="${f(x)}" y="${f(-y)}" font-family='${FONT}' font-size="${f(size)}" fill="${color}" text-anchor="${anchor}" dominant-baseline="central"${bold ? ' font-weight="600"' : ''}${rot}>${esc(s)}</text>`);
  }
}
