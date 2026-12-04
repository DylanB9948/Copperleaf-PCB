// File-format detection and import for parts, symbols, schematics and netlists.
import { importEagleLbr, importEagleSch } from '../io/eagle';
import { importEasyedaFootprint, importEasyedaSymbol } from '../io/easyeda';
import { matchFootprint } from '../io/fpmatch';
import { importKicadMod } from '../io/kicad';
import { importKicadNet, importKicadSch, importKicadSym } from '../io/kicad_sch';
import { openFiles, saveFile } from '../io/platform';
import type { Footprint } from '../model/footprints';
import type { Netlist, Schematic, SymbolDef } from '../sch/types';
import { addUserParts, allParts, loadUserParts } from './library';
import { addUserSymbols, loadUserSymbols } from './sch_panels';

export interface PartImport {
  footprints: Footprint[];
  symbols: SymbolDef[];
  errors: string[];
}

const LIB_FILTERS = [
  { name: 'Part libraries', extensions: ['kicad_mod', 'kicad_sym', 'lbr', 'json', 'clparts'] },
  { name: 'All files', extensions: ['*'] },
];

/** Read any supported library file into footprints and/or symbols. */
export function readLibraryFile(name: string, text: string): PartImport {
  const out: PartImport = { footprints: [], symbols: [], errors: [] };
  const lower = name.toLowerCase();
  const fail = (e: unknown) => out.errors.push(`${name}: ${(e as Error).message}`);
  try {
    if (lower.endsWith('.kicad_mod') || /^\s*\((footprint|module)\s/.test(text)) out.footprints.push(importKicadMod(text));
    else if (lower.endsWith('.kicad_sym') || /^\s*\(kicad_symbol_lib/.test(text)) out.symbols.push(...importKicadSym(text, allParts()));
    else if (lower.endsWith('.lbr') || (text.includes('<eagle') && text.includes('<library'))) {
      const r = importEagleLbr(text);
      out.footprints.push(...r.footprints);
      out.symbols.push(...r.symbols);
    } else if (lower.endsWith('.clparts') || text.includes('"copperleaf-parts"')) {
      const v = JSON.parse(text);
      out.footprints.push(...((Array.isArray(v) ? v : v.parts) ?? []).filter((p: Footprint) => p?.name && Array.isArray(p.pads)));
      out.symbols.push(...(v.symbols ?? []).filter((s: SymbolDef) => s?.name && Array.isArray(s.pins)));
    } else if (lower.endsWith('.json')) {
      const v = JSON.parse(text);
      let any = false;
      try {
        out.footprints.push(importEasyedaFootprint(v));
        any = true;
      } catch {
        /* not a footprint */
      }
      try {
        out.symbols.push(importEasyedaSymbol(v));
        any = true;
      } catch {
        /* not a symbol */
      }
      if (!any) throw new Error('not an EasyEDA / LCSC part file');
    } else throw new Error('unknown file type');
  } catch (e) {
    fail(e);
  }
  return out;
}

export async function importLibraries(): Promise<PartImport> {
  const files = await openFiles(LIB_FILTERS, true);
  const all: PartImport = { footprints: [], symbols: [], errors: [] };
  for (const f of files) {
    const r = readLibraryFile(f.name, f.text);
    all.footprints.push(...r.footprints);
    all.symbols.push(...r.symbols);
    all.errors.push(...r.errors);
  }
  if (all.footprints.length) addUserParts(all.footprints);
  if (all.symbols.length) addUserSymbols(all.symbols);
  return all;
}

/** Save the user's own parts and symbols to one shareable file. */
export async function shareLibrary() {
  return saveFile('my-parts.clparts', JSON.stringify({ format: 'copperleaf-parts', version: 2, parts: loadUserParts(), symbols: loadUserSymbols() }, null, 1), [{ name: 'Copperleaf parts', extensions: ['clparts'] }]);
}

export type DesignImport =
  | { kind: 'schematic'; schematic: Schematic; footprints: Footprint[]; warnings: string[]; name: string }
  | { kind: 'netlist'; netlist: Netlist; warnings: string[]; name: string };

export async function importDesign(): Promise<DesignImport | null> {
  const [f] = await openFiles([
    { name: 'Schematics & netlists', extensions: ['kicad_sch', 'sch', 'net'] },
    { name: 'All files', extensions: ['*'] },
  ]);
  if (!f) return null;
  return readDesign(f.name, f.text);
}

export function readDesign(name: string, text: string): DesignImport {
  const lower = name.toLowerCase();
  if (lower.endsWith('.kicad_sch') || /^\s*\(kicad_sch/.test(text)) {
    const r = importKicadSch(text, allParts());
    return { kind: 'schematic', schematic: r.schematic, footprints: [], warnings: r.warnings, name };
  }
  if (lower.endsWith('.sch') && text.includes('<eagle')) {
    const r = importEagleSch(text, allParts());
    return { kind: 'schematic', schematic: r.schematic, footprints: r.footprints, warnings: r.warnings, name };
  }
  if (lower.endsWith('.net') || /^\s*\(export/.test(text)) {
    const net = importKicadNet(text);
    const warnings: string[] = [];
    const pins = new Map<string, number>();
    for (const n of net.nets) for (const nd of n.nodes) pins.set(nd.ref, Math.max(pins.get(nd.ref) ?? 0, parseInt(nd.pin, 10) || 0));
    for (const p of net.parts) {
      if (allParts().some((f) => f.name === p.footprint)) continue;
      const m = matchFootprint(p.footprint, pins.get(p.ref) ?? 0, allParts());
      if (m) p.footprint = m;
      else warnings.push(`${p.ref}: no matching footprint for "${p.footprint}" — import it or pick one later`);
    }
    return { kind: 'netlist', netlist: net, warnings, name };
  }
  throw new Error('Unsupported file. Choose a KiCad .kicad_sch, Eagle .sch or KiCad .net file.');
}
