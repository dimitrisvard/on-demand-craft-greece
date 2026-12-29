// The flat pattern a browser sends with its request for the shop drawing (field `flat_pattern` of
// /functions/v1/generate-manufacturing-pdf): the result of workers/shared/src/unfold, made by src/lib/flatPattern.
//
//   readFlatPattern(raw)        a pattern, a refusal, or null when the value has not the exact shape
//   unfoldOf(result, box)       the same as the data the drawing is built from
//
// Rules
//   - Nothing is taken over by reference: the pattern is built anew from the known fields, every number finite and within
//     the limits below, every text cut to a length, every list counted. One value out of place refuses the whole pattern.
//   - The verdict of the browser is not enough. What can be seen in the drawing itself is checked here again: closed
//     contours that do not cross, cut-outs inside, the overall size, and the allowance of each bend. A pattern that fails
//     here or there is drawn with "PREVIEW ONLY, NOT FOR PRODUCTION" and the reason.
//   - The area is worked out from the contours, not taken over: the weight on the drawing depends on it.

import { areaOf, bendAllowance, boxOf, type Bend, type Contour, type FlatPattern, type Mark, type Pt, type Refusal, type Segment, type UnfoldResult } from '../../../shared/src/unfold';
import { contourProblems } from '../../../shared/src/unfold/check';
import type { UnfoldData } from './inline/mesh-analyzer';

/** Largest blank and largest coordinate (mm); no sheet is longer. */
export const MAX_SIZE_MM = 20_000;
export const MAX_THICKNESS_MM = 25;
/** No blank is smaller. */
const MIN_SIZE_MM = 0.5;
export const MAX_CONTOURS = 5000;
/** Corners of all contours and marks together. */
export const MAX_POINTS = 60_000;
export const MAX_BENDS = 300;
/** Stretches of one bend line. */
const MAX_LINES = 200;
const MAX_NOTES = 50;
const MAX_TEXT = 400;

/** Thrown inside readFlatPattern only. */
class Malformed extends Error {}

type Rec = Record<string, unknown>;

function rec(v: unknown): Rec {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Malformed();
  return v as Rec;
}
function list(v: unknown, max: number): unknown[] {
  if (!Array.isArray(v) || v.length > max) throw new Malformed();
  return v;
}
function num(v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Malformed();
  return v;
}
function text(v: unknown): string {
  if (typeof v !== 'string') throw new Malformed();
  return v.slice(0, MAX_TEXT);
}
function oneOf<T extends string>(v: unknown, all: readonly T[]): T {
  if (!all.includes(v as T)) throw new Malformed();
  return v as T;
}

const size = (v: unknown): number => num(v, 0, MAX_SIZE_MM);
const at = (v: unknown): number => num(v, -MAX_SIZE_MM, MAX_SIZE_MM);
const pt = (v: unknown): Pt => {
  const p = list(v, 2);
  if (p.length !== 2) throw new Malformed();
  return [at(p[0]), at(p[1])];
};

/** Reads the segments of closed contours and counts their corners. */
function segmentReader(): (v: unknown) => Segment[] {
  let points = 0;
  const count = (n: number): void => { if ((points += n) > MAX_POINTS) throw new Malformed(); };
  return (v) => {
    const raw = list(v, MAX_POINTS);
    if (raw.length === 0) throw new Malformed();
    count(raw.length);
    return raw.map((s): Segment => {
      const r = rec(s);
      switch (oneOf(r.kind, ['line', 'arc', 'circle', 'polyline'] as const)) {
        case 'line': return { kind: 'line', from: pt(r.from), to: pt(r.to) };
        // A flat arc has its centre far away and a large radius.
        case 'arc': return { kind: 'arc', from: pt(r.from), to: pt(r.to), center: far(r.center), radius: num(r.radius, 0, FAR), sweep: num(r.sweep, -2 * Math.PI, 2 * Math.PI) };
        case 'circle': return { kind: 'circle', center: pt(r.center), radius: num(r.radius, 0, MAX_SIZE_MM) };
        case 'polyline': {
          const p = list(r.points, MAX_POINTS);
          if (p.length < 2) throw new Malformed();
          count(p.length);
          return { kind: 'polyline', points: p.map(pt) };
        }
      }
    });
  };
}
const FAR = 200_000;
function far(v: unknown): Pt {
  const p = list(v, 2);
  if (p.length !== 2) throw new Malformed();
  return [num(p[0], -FAR, FAR), num(p[1], -FAR, FAR)];
}

function bendOf(v: unknown): Bend {
  const b = rec(v);
  if (typeof b.conical !== 'boolean') throw new Malformed();
  const lines = list(b.lines, MAX_LINES).map((l): [Pt, Pt] => {
    const ends = list(l, 2);
    return [pt(ends[0]), pt(ends[1])];
  });
  if (lines.length === 0) throw new Malformed();
  return {
    number: num(b.number, 1, MAX_BENDS), start: pt(b.start), end: pt(b.end), lines, angle: num(b.angle, 0, 360), innerRadius: size(b.innerRadius),
    direction: oneOf(b.direction, ['up', 'down'] as const), kFactor: num(b.kFactor, 0, 1), allowance: size(b.allowance),
    deduction: b.deduction === null ? null : num(b.deduction, -1e6, 1e6), length: size(b.length), conical: b.conical,
  };
}

function markOf(v: unknown, segments: (v: unknown) => Segment[]): Mark {
  const m = rec(v);
  return {
    kind: oneOf(m.kind, ['countersink', 'counterbore', 'recess', 'bevel', 'edge'] as const), side: oneOf(m.side, ['drawn', 'back'] as const),
    segments: segments(m.segments), diameter: m.diameter === null ? null : size(m.diameter), depth: num(m.depth, 0, MAX_THICKNESS_MM), volume: num(m.volume, 0, 1e12),
  };
}

/** What the drawing itself can tell, added to the verdict of the browser. */
function recheck(p: FlatPattern): string[] {
  const out = contourProblems(p);
  // The allowance of a cone follows from its own neutral surface, not from this formula.
  const wrong = p.bends.find((b) => b.kFactor !== p.kFactor || (!b.conical && Math.abs(bendAllowance((b.angle * Math.PI) / 180, b.innerRadius, p.thickness, b.kFactor) - b.allowance) > 0.02));
  if (wrong) out.push(`The numbers of bend ${wrong.number} do not belong together.`);
  if (p.area <= 0) out.push('The cut-outs are larger than the blank.');
  return out;
}

/** The pattern or refusal in a request; null when it is not exactly that. */
export function readFlatPattern(raw: unknown): UnfoldResult | null {
  try {
    const r = rec(raw);
    if (r.ok === false) return { ok: false, reason: 'internal', message: text(r.message) } satisfies Refusal;
    if (r.ok !== true) return null;
    const segments = segmentReader();
    const contours = list(r.contours, MAX_CONTOURS).map((c): Contour => {
      const k = rec(c);
      const s = segments(k.segments);
      return { role: oneOf(k.role, ['outer', 'hole'] as const), segments: s, area: Math.abs(areaOf(s)) };
    });
    const check = rec(r.check);
    if (typeof check.ok !== 'boolean') return null;
    const pattern: FlatPattern = {
      ok: true, name: text(r.name), thickness: num(r.thickness, 0.05, MAX_THICKNESS_MM), kFactor: num(r.kFactor, 0, 1), width: size(r.width), height: size(r.height),
      area: contours.reduce((s, c) => s + (c.role === 'outer' ? c.area : -c.area), 0), contours,
      bends: list(r.bends, MAX_BENDS).map(bendOf), marks: list(r.marks, MAX_CONTOURS).map((m) => markOf(m, segments)),
      warnings: list(r.warnings, MAX_NOTES).map(text), check: { ok: check.ok, problems: list(check.problems, MAX_NOTES).map(text) },
    };
    // The drawing takes its scale, and with it the number of points of an arc, from the stated size.
    if (!(pattern.width >= MIN_SIZE_MM && pattern.height >= MIN_SIZE_MM)) return null;
    const room = Math.max(pattern.width, pattern.height);
    const outside = ({ segments: s }: { segments: Segment[] }): boolean => {
      const b = boxOf(s);
      return b.x0 < -room || b.y0 < -room || b.x1 > pattern.width + room || b.y1 > pattern.height + room;
    };
    if ([...pattern.contours, ...pattern.marks].some(outside)) return null;
    const problems = [...pattern.check.problems, ...recheck(pattern)];
    pattern.check = { ok: pattern.check.ok && problems.length === 0, problems };
    return pattern;
  } catch (error) {
    if (error instanceof Malformed) return null;
    throw error;
  }
}

/** Size of the bent part, [x, y, z] in mm; undefined when the request does not say it. */
export function readFoldedBox(raw: unknown): { x: number; y: number; z: number } | undefined {
  try {
    const [x, y, z] = list(raw, 3).map((v) => num(v, 0, MAX_SIZE_MM));
    return x + y + z > 0 && z !== undefined ? { x, y, z } : undefined;
  } catch {
    return undefined;
  }
}

const UPRIGHT = 0.01;

/** The result as the data of the drawing (pdf-builder.ts). A refusal gives no pattern, only its reason. */
export function unfoldOf(r: UnfoldResult, fileName: string, box?: { x: number; y: number; z: number }): UnfoldData {
  const part_name = fileName.replace(/\.[^.]+$/, '');
  if (!r.ok) return { success: false, part_name, thickness_mm: 0, bends: [], unfold_method: 'refused', preview_note: r.message, bounding_box_mm: box };
  return {
    success: true,
    part_name,
    thickness_mm: r.thickness,
    flat_pattern: { width_mm: r.width, height_mm: r.height, area_mm2: r.area, contours: r.contours.map((c) => c.segments), marks: r.marks.filter((m) => m.kind !== 'edge').map((m) => m.segments) },
    bends: r.bends.map((b) => ({
      index: b.number,
      angle_deg: b.angle,
      inner_radius_mm: b.innerRadius,
      direction: b.direction.toUpperCase(),
      length_mm: b.length,
      k_factor: b.kFactor,
      bend_allowance_mm: b.allowance,
      bend_deduction_mm: b.deduction,
      bend_line_on_flat: { start: b.start, end: b.end },
      bend_lines_on_flat: b.lines.map(([start, end]) => ({ start, end })),
      // Only a bend square to an edge of the blank has one distance from it.
      distance_from_left_edge_mm: Math.abs(b.start[0] - b.end[0]) < UPRIGHT ? b.start[0] : 0,
      distance_from_bottom_edge_mm: Math.abs(b.start[1] - b.end[1]) < UPRIGHT ? b.start[1] : 0,
    })),
    k_factor: r.bends.length > 0 ? r.kFactor : undefined,
    warnings: r.warnings,
    unfold_method: r.bends.length > 0 ? `K-factor ${parseFloat(r.kFactor.toFixed(3))}` : 'no bends',
    bounding_box_mm: box,
    ...(r.check.ok ? {} : { preview_note: r.check.problems[0] ?? 'The flat pattern failed its check.' }),
  };
}
