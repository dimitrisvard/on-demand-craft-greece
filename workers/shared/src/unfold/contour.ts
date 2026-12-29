// Closed contours in the plane: straight lines, arcs and full circles with exact values.
//
// The engine finds a contour as a chain of points. Points that lie on one line or one circle become one line or one arc,
// so a hole is a circle for the laser and not a polygon. A true free curve stays a chain of short lines through points
// that lie exactly on the curve.

import { add2, cross2, dist2, dot2, fitCircle, sub2, type Pt } from './vec';

export type Segment =
  | { kind: 'line'; from: Pt; to: Pt }
  /** sweep in radians, positive to the left (counter-clockwise). */
  | { kind: 'arc'; from: Pt; to: Pt; center: Pt; radius: number; sweep: number }
  | { kind: 'circle'; center: Pt; radius: number }
  /** A free curve: points on it, first and last included. */
  | { kind: 'polyline'; points: Pt[] };

/** Points on a line or circle: how far one may lie off it (mm). */
const ON = 2e-4;
const TAU = 2 * Math.PI;

export const startOf = (s: Segment): Pt => (s.kind === 'circle' ? [s.center[0] + s.radius, s.center[1]] : s.kind === 'polyline' ? s.points[0] : s.from);
export const endOf = (s: Segment): Pt => (s.kind === 'circle' ? startOf(s) : s.kind === 'polyline' ? s.points[s.points.length - 1] : s.to);

function lineDistance(p: Pt, a: Pt, b: Pt): number {
  const d = sub2(b, a), l2 = dot2(d, d);
  const h = l2 > 0 ? Math.min(1, Math.max(0, dot2(sub2(p, a), d) / l2)) : 0;
  return dist2(p, add2(a, d, h));
}

/** Angle from point a to point b about the centre, the short way round. */
const turnOf = (c: Pt, a: Pt, b: Pt): number => { const u = sub2(a, c), v = sub2(b, c); return Math.atan2(cross2(u, v), dot2(u, v)); };

/** Points of one smooth stretch as one line, one arc, one circle, or a free curve. */
function stretch(points: readonly Pt[]): Segment {
  const a = points[0], b = points[points.length - 1];
  const closed = dist2(a, b) < 1e-6 && points.length > 3;
  if (!closed && points.every((p) => lineDistance(p, a, b) <= ON)) return { kind: 'line', from: a, to: b };
  const c = points.length >= 3 ? fitCircle(closed ? points.slice(1) : points) : null;
  if (c && c.error <= ON && c.radius < 1e5) {
    let sweep = 0;
    for (let i = 1; i < points.length; i++) sweep += turnOf(c.center, points[i - 1], points[i]);
    if (closed && Math.abs(Math.abs(sweep) - TAU) < 1e-3 && points.length > 6) return { kind: 'circle', center: c.center, radius: c.radius };
    if (!closed && Math.abs(sweep) < TAU) return { kind: 'arc', from: a, to: b, center: c.center, radius: c.radius, sweep };
  }
  return { kind: 'polyline', points: [...points] };
}

function join(a: Segment, b: Segment): Segment | null {
  if (a.kind === 'line' && b.kind === 'line') {
    const straight = lineDistance(a.to, a.from, b.to) <= ON && dot2(sub2(a.to, a.from), sub2(b.to, b.from)) > 0;
    return straight && dist2(a.from, b.to) > ON ? { kind: 'line', from: a.from, to: b.to } : null;
  }
  if (a.kind === 'arc' && b.kind === 'arc' && a.sweep * b.sweep > 0 && dist2(a.center, b.center) < 2e-3 && Math.abs(a.radius - b.radius) < 2e-3) {
    // The longer arc knows the circle better.
    const c = Math.abs(a.sweep) >= Math.abs(b.sweep) ? a : b, sweep = a.sweep + b.sweep;
    if (Math.abs(Math.abs(sweep) - TAU) < 1e-4) return { kind: 'circle', center: c.center, radius: c.radius };
    return Math.abs(sweep) < TAU ? { kind: 'arc', from: a.from, to: b.to, center: c.center, radius: c.radius, sweep } : null;
  }
  return null;
}

/** A closed contour from its smooth stretches; each stretch starts where the one before it ends. */
export function contourOf(stretches: readonly (readonly Pt[])[]): Segment[] {
  let segments: Segment[] = [];
  for (const points of stretches) {
    const clean = points.filter((p, i) => i === 0 || dist2(p, points[i - 1]) > 1e-7);
    if (clean.length >= 2) segments.push(stretch(clean));
  }
  // Specks (much shorter than a laser beam is wide) go into the segment before them.
  const speck = (s: Segment): boolean => s.kind === 'line' && dist2(s.from, s.to) < 1e-4;
  if (segments.some(speck) && segments.filter((s) => !speck(s)).length > 1) segments = segments.filter((s) => !speck(s));
  for (let i = 0; segments.length > 1 && i < segments.length;) {
    const j = (i + 1) % segments.length;
    const one = join(segments[i], segments[j]);
    if (!one) { i++; continue; }
    segments[i] = one;
    segments.splice(j, 1);
    if (j < i) i--;
    if (i > 0) i--;
  }
  // The end of each segment is the start of the next one, to the last digit.
  if (segments.length > 1) {
    segments = segments.map((s, i) => {
      const to = startOf(segments[(i + 1) % segments.length]);
      return s.kind === 'polyline' ? { ...s, points: [...s.points.slice(0, -1), to] } : s.kind === 'circle' ? s : { ...s, to };
    });
  }
  return segments;
}

/** Points along a contour, the first one not repeated; round segments with at most the given distance to the true curve. */
export function pointsOf(segments: readonly Segment[], error = 0.002): Pt[] {
  const out: Pt[] = [];
  const round = (center: Pt, radius: number, from: number, sweep: number): void => {
    const step = 2 * Math.acos(Math.max(0.5, 1 - error / Math.max(radius, 1e-9)));
    const n = Math.max(2, Math.ceil(Math.abs(sweep) / step));
    for (let i = 1; i < n; i++) out.push([center[0] + radius * Math.cos(from + (sweep * i) / n), center[1] + radius * Math.sin(from + (sweep * i) / n)]);
  };
  for (const s of segments) {
    if (s.kind === 'circle') { out.push(startOf(s)); round(s.center, s.radius, 0, TAU); }
    else if (s.kind === 'polyline') { for (let i = 0; i < s.points.length - 1; i++) out.push(s.points[i]); }
    else {
      out.push(s.from);
      if (s.kind === 'arc') round(s.center, s.radius, Math.atan2(s.from[1] - s.center[1], s.from[0] - s.center[0]), s.sweep);
    }
  }
  return out;
}

/** Enclosed area, exact for lines and arcs; positive when the contour runs to the left. */
export function areaOf(segments: readonly Segment[]): number {
  let twice = 0;
  for (const s of segments) {
    if (s.kind === 'circle') { twice += TAU * s.radius * s.radius; continue; }
    if (s.kind === 'polyline') { for (let i = 1; i < s.points.length; i++) twice += cross2(s.points[i - 1], s.points[i]); continue; }
    twice += cross2(s.from, s.to);
    if (s.kind === 'arc') twice += s.radius * s.radius * (s.sweep - Math.sin(s.sweep));
  }
  return twice / 2;
}

export interface Box { x0: number; y0: number; x1: number; y1: number }

export function boxOf(segments: readonly Segment[]): Box {
  const b: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const take = (p: Pt): void => { b.x0 = Math.min(b.x0, p[0]); b.y0 = Math.min(b.y0, p[1]); b.x1 = Math.max(b.x1, p[0]); b.y1 = Math.max(b.y1, p[1]); };
  for (const s of segments) {
    if (s.kind === 'polyline') { s.points.forEach(take); continue; }
    if (s.kind !== 'circle') { take(s.from); take(s.to); }
    if (s.kind === 'line') continue;
    for (let q = 0; q < 4; q++) {
      const p: Pt = [s.center[0] + [s.radius, 0, -s.radius, 0][q], s.center[1] + [0, s.radius, 0, -s.radius][q]];
      if (s.kind === 'circle' || onArc(s, p)) take(p);
    }
  }
  return b;
}

/** Does the direction of p from the centre lie within the arc? */
function onArc(s: Extract<Segment, { kind: 'arc' }>, p: Pt): boolean {
  let a = turnOf(s.center, s.from, p) * Math.sign(s.sweep);
  if (a < 0) a += TAU;
  return a <= Math.abs(s.sweep) + 1e-12;
}

export function distanceToContour(segments: readonly Segment[], p: Pt): number {
  let best = Infinity;
  for (const s of segments) {
    let d: number;
    if (s.kind === 'line') d = lineDistance(p, s.from, s.to);
    else if (s.kind === 'polyline') { d = Infinity; for (let i = 1; i < s.points.length; i++) d = Math.min(d, lineDistance(p, s.points[i - 1], s.points[i])); }
    else if (s.kind === 'circle' || onArc(s, p)) d = Math.abs(dist2(p, s.center) - s.radius);
    else d = Math.min(dist2(p, s.from), dist2(p, s.to));
    if (d < best) best = d;
  }
  return best;
}

/** Is the point inside the polygon (crossing count)? */
export function insidePolygon(polygon: readonly Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Turned by an angle, mirrored first when asked, then moved. */
export interface Move { cos: number; sin: number; mirror: boolean; dx: number; dy: number }

const clean = (n: number): number => Math.round(n * 1e7) / 1e7 + 0;

export function movePoint(m: Move, p: Pt): Pt {
  const x = m.mirror ? -p[0] : p[0];
  return [clean(m.cos * x - m.sin * p[1] + m.dx), clean(m.sin * x + m.cos * p[1] + m.dy)];
}

export function moveSegments(m: Move, segments: readonly Segment[]): Segment[] {
  const go = (p: Pt): Pt => movePoint(m, p);
  return segments.map((s): Segment => {
    if (s.kind === 'circle') return { ...s, center: go(s.center), radius: clean(s.radius) };
    if (s.kind === 'polyline') return { ...s, points: s.points.map(go) };
    if (s.kind === 'line') return { ...s, from: go(s.from), to: go(s.to) };
    return { ...s, from: go(s.from), to: go(s.to), center: go(s.center), radius: clean(s.radius), sweep: m.mirror ? -s.sweep : s.sweep };
  });
}

/** The same contour the other way round. */
export function reversed(segments: readonly Segment[]): Segment[] {
  return [...segments].reverse().map((s): Segment => {
    if (s.kind === 'circle') return s;
    if (s.kind === 'polyline') return { ...s, points: [...s.points].reverse() };
    if (s.kind === 'line') return { ...s, from: s.to, to: s.from };
    return { ...s, from: s.to, to: s.from, sweep: -s.sweep };
  });
}

/** Finds the boxes that hold a point without looking at all of them: a plate may have thousands of holes. */
export class BoxIndex {
  private readonly cells = new Map<number, number[]>();
  private readonly step: number;

  constructor(private readonly boxes: readonly Box[], private readonly rim: number) {
    // Cells of about the size of a middling box, so that most points meet only a few.
    const sizes = boxes.map((b) => Math.max(b.x1 - b.x0, b.y1 - b.y0)).sort((a, b) => a - b);
    const all = boxes.reduce((m, b) => Math.max(m, b.x1 - b.x0, b.y1 - b.y0), 0);
    this.step = Math.max((sizes[sizes.length >> 1] ?? 1) + 2 * rim, all / 100, 1e-3);
    boxes.forEach((b, i) => {
      for (let x = this.cell(b.x0 - rim); x <= this.cell(b.x1 + rim); x++) for (let y = this.cell(b.y0 - rim); y <= this.cell(b.y1 + rim); y++) {
        const k = x * 0x4000000 + y, l = this.cells.get(k);
        if (l) l.push(i); else this.cells.set(k, [i]);
      }
    });
  }

  private cell(v: number): number { return Math.floor(v / this.step); }

  /** Numbers of the boxes, made larger by the rim, in which the point lies. */
  at(p: Pt): number[] {
    const { boxes, rim } = this;
    return (this.cells.get(this.cell(p[0]) * 0x4000000 + this.cell(p[1])) ?? [])
      .filter((i) => p[0] >= boxes[i].x0 - rim && p[0] <= boxes[i].x1 + rim && p[1] >= boxes[i].y0 - rim && p[1] <= boxes[i].y1 + rim);
  }
}
