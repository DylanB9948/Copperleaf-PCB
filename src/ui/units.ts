export type Units = 'mm' | 'in';

/** Format a length (mm) for display. */
export function fmtLen(mm: number, units: Units, withUnit = true): string {
  if (units === 'in') {
    const mil = mm / 0.0254;
    const v = Math.abs(mil) >= 1000 ? (mil / 1000).toFixed(3) + (withUnit ? '"' : '') : trim(mil.toFixed(1)) + (withUnit ? ' mil' : '');
    return v;
  }
  return trim(mm.toFixed(3)) + (withUnit ? ' mm' : '');
}

/** Number shown in an input box, in the user's units (mm or mil). */
export function toUnits(mm: number, units: Units): string {
  return units === 'in' ? trim((mm / 0.0254).toFixed(2)) : trim(mm.toFixed(4));
}

function trim(s: string): string {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** Parse user input. Accepts suffixes: mm, mil, in, ", th. Bare numbers use the current units (mm or mil). */
export function parseLen(s: string, units: Units): number | null {
  const m = /^\s*(-?\d*\.?\d+(?:e-?\d+)?)\s*(mm|mil|mils|th|thou|in|inch|"|)\s*$/i.exec(s);
  if (!m) return null;
  const v = parseFloat(m[1]);
  const u = m[2].toLowerCase();
  if (u === 'mm') return v;
  if (u === 'mil' || u === 'mils' || u === 'th' || u === 'thou') return v * 0.0254;
  if (u === 'in' || u === 'inch' || u === '"') return v * 25.4;
  return units === 'in' ? v * 0.0254 : v;
}

export function unitLabel(units: Units): string {
  return units === 'in' ? 'mil' : 'mm';
}
