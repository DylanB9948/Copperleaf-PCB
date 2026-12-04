// A small original stroke (vector) font, released under the project's MIT licence.
// Glyph grid: x 0..4, y 0..9 where y=2 is the baseline, 6 the x-height and 8
// the cap height. Each glyph is a list of strokes separated by ',', each
// stroke a run of two-digit "xy" points. A single point draws a dot.
import { rotatePt } from './geometry';
import type { Pt } from './types';

const G: Record<string, string> = {
  ' ': '',
  '!': '2824,22',
  '"': '1817,3837',
  '#': '1218,3238,0444,0646',
  $: '473818070615354443321203,2921',
  '%': '0248,0708181707,3233434232',
  '&': '4216172837360403122244',
  "'": '2827',
  '(': '38262432',
  ')': '18262412',
  '*': '2327,0446,0644',
  '+': '2327,0545',
  ',': '222110',
  '-': '0545',
  '.': '22',
  '/': '0248',
  '0': '123243473818070312,0347',
  '1': '172822,1232',
  '2': '07183847460242',
  '3': '07183847463515,354443321203',
  '4': '32380444',
  '5': '480805354443321203',
  '6': '473818070312324344351504',
  '7': '084812',
  '8': '15060718384746351504031232434435',
  '9': '0312324347381807061545',
  ':': '25,22',
  ';': '25,222110',
  '<': '470543',
  '=': '0444,0646',
  '>': '074503',
  '?': '07183847462524,22',
  '@': '3515133335,334447381807031232',
  A: '022842,1535',
  B: '02083847463505,3544433202',
  C: '4738180703123243',
  D: '02083847433202',
  E: '48080242,0535',
  F: '480802,0535',
  G: '47381807031232434525',
  H: '0208,4842,0545',
  I: '1838,2822,1232',
  J: '4843321203,2848',
  K: '0208,4804,1542',
  L: '080242',
  M: '0208254842',
  N: '02084248',
  O: '123243473818070312',
  P: '02083847463505',
  Q: '123243473818070312,2442',
  R: '02083847463505,2542',
  S: '473818070615354443321203',
  T: '0848,2822',
  U: '080312324348',
  V: '082248',
  W: '0812253248',
  X: '0842,0248',
  Y: '082548,2522',
  Z: '08480242',
  '[': '38282232',
  '\\': '0842',
  ']': '18383212',
  '^': '062846',
  _: '0141',
  '`': '1827',
  a: '16364542,441403123243',
  b: '0802,0516364543321203',
  c: '4536160503123243',
  d: '4842,4536160503123243',
  e: '044445361605031232',
  f: '48382722,1636',
  g: '4641301001,4536160503123243',
  h: '0802,0516364542',
  i: '2622,28',
  j: '36312010,38',
  k: '0802,3603,1442',
  l: '18282332',
  m: '0206,05162522,25364542',
  n: '0206,0516364542',
  o: '163645433212030516',
  p: '0600,0516364543321203',
  q: '4640,4536160503123243',
  r: '0602,042646',
  s: '45361605143443321203',
  t: '28233242,1636',
  u: '0603123243,4642',
  v: '062246',
  w: '0612243246',
  x: '0642,0246',
  y: '0622,4610',
  z: '06460242',
  '{': '38272615242332',
  '|': '2921',
  '}': '18272635242312',
  '~': '0516253445',
  'Ω': '021213050718384745333242',
  'µ': '0600,03123243,4642',
  '°': '1728372617',
  '±': '2428,0646,0343',
};

const ADV = 5.6; // advance per character, in glyph units
const LINE = 10; // line spacing, in glyph units

function glyph(ch: string): Pt[][] {
  const src = G[ch] ?? G['?'];
  if (!src) return [];
  return src.split(',').map((s) => {
    const pts: Pt[] = [];
    for (let i = 0; i + 1 < s.length; i += 2) pts.push({ x: +s[i], y: +s[i + 1] - 2 });
    return pts;
  });
}

export interface TextLayout {
  strokes: Pt[][]; // world coordinates
  width: number; // local box width (mm)
  height: number; // local box height (mm)
  stroke: number; // stroke width (mm)
}

export function defaultStroke(size: number): number {
  return Math.max(0.12, size / 7);
}

/** Size of the text block in mm (unrotated). */
export function measureText(text: string, size: number): { w: number; h: number } {
  const u = size / 6;
  const lines = text.split('\n');
  const maxLen = Math.max(1, ...lines.map((l) => l.length));
  return { w: (maxLen * ADV - (ADV - 4)) * u, h: (6 + (lines.length - 1) * LINE) * u };
}

/** Lay out text centred on (x, y). */
export function layoutText(text: string, x: number, y: number, size: number, rot: number, mirror: boolean, strokeW?: number): TextLayout {
  const u = size / 6;
  const { w, h } = measureText(text, size);
  const lines = text.split('\n');
  const strokes: Pt[][] = [];
  lines.forEach((line, li) => {
    const lineW = (line.length * ADV - (ADV - 4)) * u;
    const ox = -lineW / 2;
    const oy = h / 2 - 6 * u - li * LINE * u;
    [...line].forEach((ch, ci) => {
      for (const s of glyph(ch)) {
        strokes.push(
          s.map((p) => {
            let lx = ox + (ci * ADV + p.x) * u;
            const ly = oy + p.y * u;
            if (mirror) lx = -lx;
            const r = rotatePt({ x: lx, y: ly }, rot);
            return { x: r.x + x, y: r.y + y };
          }),
        );
      }
    });
  });
  return { strokes, width: w, height: h, stroke: strokeW ?? defaultStroke(size) };
}
