// Core data model. All coordinates are in millimetres, Y axis points UP
// (same convention as Gerber), angles are degrees counter-clockwise.

export interface Pt {
  x: number;
  y: number;
}

export type CopperLayer = 'top' | 'in1' | 'in2' | 'bottom';
export type SilkLayer = 'silkTop' | 'silkBottom';
export type DrawLayer = CopperLayer | SilkLayer;
export type Side = 'top' | 'bottom';

export type PadShape = 'round' | 'rect' | 'oval' | 'octagon' | 'roundrect';

/** A pad definition. Used both inside components (local coords) and standalone. */
export interface PadDef {
  num: string; // pin number / name
  x: number;
  y: number;
  shape: PadShape;
  w: number;
  h: number;
  rot?: number; // degrees, relative to parent
  drill: number; // 0 = SMD pad; for slots this is the slot width
  /** Slot (oval hole) length along the pad's local X axis, before rotation. Omit for round holes. */
  slot?: number;
  plated?: boolean; // default true; false = non-plated hole (mounting hole)
  /** SMD pads only: which side (relative to the component). */
  side?: Side;
  /** Connect this pad to any copper fill it sits in (with thermal relief). */
  fill?: boolean;
  /** Net name, assigned from the schematic / netlist. */
  net?: string;
}

/** Silkscreen graphics inside a component (local coordinates). */
export type Graphic =
  | { t: 'line'; pts: Pt[]; w: number }
  | { t: 'circle'; x: number; y: number; r: number; w: number }
  | { t: 'arc'; x: number; y: number; r: number; a0: number; a1: number; w: number };

export interface Component {
  type: 'component';
  id: string;
  ref: string;
  value: string;
  footprint: string;
  x: number;
  y: number;
  rot: number;
  side: Side;
  pads: PadDef[];
  graphics: Graphic[];
  /** Reference designator label position (local coords). */
  refPos: Pt;
  refSize: number;
  showRef: boolean;
  showValue: boolean;
  /** Id of the schematic symbol this part belongs to (set by schematic sync). */
  schId?: string;
}

export interface Track {
  type: 'track';
  id: string;
  layer: DrawLayer;
  width: number;
  pts: Pt[];
}

export interface Via {
  type: 'via';
  id: string;
  x: number;
  y: number;
  d: number;
  drill: number;
  fill?: boolean;
}

export interface FreePad extends PadDef {
  type: 'pad';
  id: string;
}

export interface TextItem {
  type: 'text';
  id: string;
  x: number;
  y: number;
  text: string;
  size: number; // cap height in mm
  rot: number;
  layer: DrawLayer;
  width?: number; // stroke width; default size/8
}

export interface Fill {
  type: 'fill';
  id: string;
  layer: CopperLayer;
  pts: Pt[];
  clearance: number;
  /** Pads/vias on this net join the fill automatically. */
  net?: string;
  /** A keep-out area: no copper fill here, and the DRC flags any copper inside. */
  keepout?: boolean;
}

export type Item = Component | Track | Via | FreePad | TextItem | Fill;
export type ItemType = Item['type'];

export interface DesignRules {
  clearance: number;
  minTrace: number;
  minDrill: number;
  minAnnular: number;
  maskExpansion: number;
  tentVias: boolean;
  edgeClearance: number;
  /** Add teardrops where traces meet through-hole pads and vias. */
  teardrops?: boolean;
}

export interface Settings {
  units: 'mm' | 'in';
  grid: number; // mm
  traceWidth: number;
  viaDiameter: number;
  viaDrill: number;
  padShape: PadShape;
  padSize: number;
  padDrill: number;
  textSize: number;
  rules: DesignRules;
}

export interface Board {
  name: string;
  outline: Pt[];
  /** Internal cut-outs (holes in the board), each a closed polygon. */
  cutouts?: Pt[][];
  layers: 2 | 4;
  thickness: number;
}

export interface Doc {
  format: 'copperleaf-pcb';
  version: 1;
  board: Board;
  settings: Settings;
  items: Item[];
  nextId: number;
  schematic?: import('../sch/types').Schematic;
}

export const COPPER_LAYERS: CopperLayer[] = ['top', 'in1', 'in2', 'bottom'];

export const LAYER_NAMES: Record<string, string> = {
  top: 'Top copper',
  in1: 'Inner 1',
  in2: 'Inner 2',
  bottom: 'Bottom copper',
  silkTop: 'Top silkscreen',
  silkBottom: 'Bottom silkscreen',
  outline: 'Board outline',
  maskTop: 'Top solder mask',
  maskBottom: 'Bottom solder mask',
  drill: 'Drill holes',
};
