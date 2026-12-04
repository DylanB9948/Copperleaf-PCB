// Schematic data model. Millimetres, Y axis up, angles CCW in degrees
// (same conventions as the PCB side).
import type { Pt } from '../model/types';

/** Symbol body graphics, in symbol-local coordinates. */
export type SymGraphic =
  | { t: 'line'; pts: Pt[]; w?: number; fill?: boolean }
  | { t: 'rect'; x0: number; y0: number; x1: number; y1: number; w?: number; fill?: boolean }
  | { t: 'circle'; x: number; y: number; r: number; w?: number; fill?: boolean }
  | { t: 'arc'; x: number; y: number; r: number; a0: number; a1: number; w?: number }
  | { t: 'text'; x: number; y: number; text: string; size: number };

export interface SymPin {
  num: string; // pad number on the PCB footprint
  name: string;
  x: number; // connection point
  y: number;
  len: number;
  dir: number; // direction from the connection point towards the body (0, 90, 180, 270)
  hidden?: boolean; // hidden power pin: connects to the net named `name`
}

export interface SymbolDef {
  name: string;
  category: string;
  prefix: string;
  value: string;
  footprint: string; // default PCB footprint name
  description: string;
  graphics: SymGraphic[];
  pins: SymPin[];
  power?: boolean; // power port: its value is a global net name
  showPinNames?: boolean;
  showPinNumbers?: boolean;
  refPos: Pt;
  valuePos: Pt;
}

export interface SchSymbol {
  type: 'symbol';
  id: string;
  def: SymbolDef; // embedded so files are self-contained
  ref: string;
  value: string;
  footprint: string;
  x: number;
  y: number;
  rot: number;
  mirror: boolean;
}

export interface SchWire {
  type: 'wire';
  id: string;
  pts: Pt[];
}

export interface SchLabel {
  type: 'label';
  id: string;
  x: number;
  y: number;
  text: string;
  rot: number;
}

export interface SchText {
  type: 'stext';
  id: string;
  x: number;
  y: number;
  text: string;
  size: number;
}

export type SchItem = SchSymbol | SchWire | SchLabel | SchText;

export interface Schematic {
  items: SchItem[];
  title: string;
  /** Keep the PCB updated automatically as the schematic changes (default on). */
  autoSync?: boolean;
}

export interface NetNode {
  ref: string;
  pin: string;
}

export interface Net {
  name: string;
  nodes: NetNode[];
}

export interface NetlistPart {
  /** Id of the schematic symbol this part comes from (links it to its PCB part). */
  id?: string;
  ref: string;
  value: string;
  footprint: string;
}

export interface Netlist {
  parts: NetlistPart[];
  nets: Net[];
}

export function emptySchematic(): Schematic {
  return { items: [], title: '' };
}
