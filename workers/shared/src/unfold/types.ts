// Input and output of the flat pattern engine. The input has the same shape as StepMesh in src/lib/occt.ts.

import type { Segment } from './contour';
import type { Pt } from './vec';

export type { Segment } from './contour';
export type { Pt } from './vec';

/** Triangles of one solid, in mm. The corners lie on the true surfaces; faces names the triangles of each CAD face. */
export interface SolidMesh {
  name?: string;
  positions: ArrayLike<number>;
  normals?: ArrayLike<number> | null;
  indices: ArrayLike<number>;
  faces: readonly { readonly first: number; readonly last: number }[];
}

export interface UnfoldOptions {
  /** Position of the neutral line in the sheet, 0 to 1 from the inside of the bend. Wins over the material. */
  kFactor?: number;
  /** Name of the material as in the request ("Aluminium 5754"); gives the K-factor when none is set. */
  material?: string;
  /** Thickness the customer entered, in mm: another thickness in the model gives a warning. */
  expectedThickness?: number;
}

export type RefuseCode =
  | 'empty' // nothing to read
  | 'unread_face' // the reader gave no triangles for a face
  | 'open_surface' // the faces do not close to a solid
  | 'touching' // the solid touches itself along an edge
  | 'several_bodies' // more than one solid in one mesh
  | 'not_sheet' // no two parallel faces a sheet apart
  | 'too_thick'
  | 'closed_ring' // a tube or a box that is closed all round
  | 'free_form' // curved in two directions
  | 'sharp_bend' // bends without any radius
  | 'uneven_bend' // inside and outside of a bend are not parallel
  | 'raised' // boss, stud, extruded hole, louver
  | 'slanted_cut' // a cut that is not square to the sheet
  | 'edge_shape' // rounded, bevelled or stepped edges
  | 'uneven_thickness' // the two sides of the sheet do not give the same pattern
  | 'internal';

export interface Refusal { ok: false; reason: RefuseCode; /** One plain sentence for the shop. */ message: string }

export interface Contour { role: 'outer' | 'hole'; segments: Segment[]; /** Enclosed area in mm2. */ area: number }

export interface Bend {
  number: number;
  /** Ends of the middle line of the bend. */
  start: Pt;
  end: Pt;
  /** The same line without the stretches where a cut-out interrupts it. */
  lines: [Pt, Pt][];
  /** How far the sheet is bent out of the flat, in degrees: 90 for an L. */
  angle: number;
  innerRadius: number;
  /** Seen from the drawn side: up is towards the viewer. */
  direction: 'up' | 'down';
  kFactor: number;
  allowance: number;
  /** Outer lengths minus this give the flat length; null at 180 degrees and more, where the outer edges do not meet. */
  deduction: number | null;
  length: number;
  /** A cone: the radius changes along the bend; innerRadius and allowance are those of its middle. */
  conical: boolean;
}

/** Work on the sheet that is not a cut: shown on its own layer. */
export interface Mark {
  /** edge: chamfer or radius that only breaks the edges; not drawn. */
  kind: 'countersink' | 'counterbore' | 'recess' | 'bevel' | 'edge';
  side: 'drawn' | 'back';
  segments: Segment[];
  /** Largest diameter of a round one. */
  diameter: number | null;
  depth: number;
  /** Material it takes away besides the cut-outs, in mm3. */
  volume: number;
}

export interface Check { ok: boolean; problems: string[] }

export interface FlatPattern {
  ok: true;
  name: string;
  thickness: number;
  kFactor: number;
  width: number;
  height: number;
  /** Area of the blank without the cut-outs, in mm2. */
  area: number;
  /** Outer contour first. */
  contours: Contour[];
  bends: Bend[];
  marks: Mark[];
  warnings: string[];
  check: Check;
}

export type UnfoldResult = FlatPattern | Refusal;
