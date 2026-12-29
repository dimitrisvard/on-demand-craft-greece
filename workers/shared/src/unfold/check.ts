// Is this pattern fit to cut? Worked out anew from the finished pattern and the model, not from the steps that built it.
// Two things it takes over: which surface a face lies on, and where the walk put each corner. A mistake in either shows in
// the shapes, the edges and the volume below, because these are measured on the triangles as they came from the reader.
//
//   - one closed outer contour, no edge crosses or touches another, cut-outs inside it and clear of each other; a slit without
//     width, or next to none, fails too, with a message of its own: the drawing would hold the same line twice
//   - every triangle of the walked skin has its true shape in the plane (flats unchanged, bends by their allowance)
//   - every edge at which a side of the sheet ends lies on a contour with its whole length, not only with its two ends
//   - the length across the bends is the sum of the flats and the allowances
//   - area and sheet thickness give the volume of the model; only the known difference in the bends is allowed for
//   - every face of the model is a side of the sheet, a wall that ends on a contour, or part of a named mark
// Where a cut leans inside a bend (lean.ts) the contour lies on the neutral line. There, and only on the edges of that cut, the
// sides of the sheet may end beside the contour, and the volume between them is worked out and allowed for.

import { areaOf, BoxIndex, distanceToContour, endOf, insidePolygon, pointsOf, startOf, type Box, type Segment } from './contour';
import { locate, type Places, type Skin } from './skin';
import { nextEdge, triOf, type Solid } from './solid';
import { distanceTo, normalAt } from './surfaces';
import type { Check, FlatPattern } from './types';
import { along, cross, cross2, dist, dist2, dot, len, mul, sub, sub2, unit, type Pt, type V3 } from './vec';

/** Square of the widest step between two corners of a round face, for a radius of 1: about 17 degrees (0.3 rad). */
const WIDE_STEP = 0.09;
/** Share of the volume that may stay unexplained: chords of free curves, rounded numbers in the file. */
const VOLUME_SHARE = 3e-4;
const SIZE = 0.02;
/** A corner of a wall lies on a contour below this distance (mm). */
const NEAR = 0.05;
/** Two cut lines side by side: closer than this they count as one line drawn twice, up to CLOSE the pattern warns (mm). */
const TOO_CLOSE = 0.02;
const CLOSE = 0.1;

export interface CheckContext {
  front: Skin;
  back: Skin;
  /** The faces of each side of the sheet, with those of the work on it (a countersink, a pocket). All others are walls. */
  own: { front: ReadonlySet<number>; back: ReadonlySet<number> };
  places: Places;
  /** Walls that lean inside a bend; their contours are those on the neutral line. */
  lean: { regions: ReadonlySet<number>; off: number; volume: number };
  /** From the plane of the walk to the finished pattern. */
  move: (p: Pt) => Pt;
}

/** gap: the smallest distance between two cut lines that run side by side, when it is below a tenth of a millimetre. */
export function checkPattern(p: FlatPattern, solid: Solid, c: CheckContext): Check & { gap: number | null } {
  const drawing = lookAt(p);
  const problems = [...drawing.problems, ...shapeProblems(p, c), ...edgeProblems(p, c), ...lengthProblems(p, solid, c), ...volumeProblems(p, solid, c), ...faceProblems(p, solid, c)];
  return { ok: problems.length === 0, problems, gap: drawing.gap };
}

// ── contours ─────────────────────────────────────────────────────────────

/** Also for patterns from elsewhere: only the drawing itself is looked at. */
export const contourProblems = (p: Pick<FlatPattern, 'contours' | 'width' | 'height'>): string[] => lookAt(p).problems;

function lookAt(p: Pick<FlatPattern, 'contours' | 'width' | 'height'>): { problems: string[]; gap: number | null } {
  const out: string[] = [], only = (problem: string): { problems: string[]; gap: null } => ({ problems: [problem], gap: null });
  const outer = p.contours.filter((k) => k.role === 'outer');
  if (outer.length !== 1 || p.contours[0]?.role !== 'outer') return only(`The pattern has ${outer.length} outer contours instead of one.`);
  const numbers = (s: Segment): number[] => (s.kind === 'polyline' ? s.points.flat() : s.kind === 'circle' ? [...s.center, s.radius] : s.kind === 'arc' ? [...s.from, ...s.to, ...s.center, s.radius, s.sweep] : [...s.from, ...s.to]);
  if (p.contours.some((k) => k.segments.length === 0 || k.segments.some((s) => numbers(s).some((n) => !Number.isFinite(n))))) return only('A contour is empty or holds a number that is not a number.');
  const open = p.contours.some((k) => k.segments.some((s, i) => dist2(endOf(s), startOf(k.segments[(i + 1) % k.segments.length])) > 1e-4));
  if (open) out.push('A contour is not closed.');

  const loops = p.contours.map((k) => pointsOf(k.segments, 0.005));
  const { crossing, gap } = meetings(loops);
  if (crossing) {
    const [a, b] = crossing;
    if (a === b && isSlit(loops[a], a === 0 ? 1 : 0)) out.push(`${a === 0 ? 'The outer contour' : 'A cut-out'} touches itself along a slit without width. Give the slit a width in the model, for example 0.2 mm.`);
    else out.push(a === b ? (a === 0 ? 'The outer contour crosses or touches itself: the blank would overlap itself.' : 'A cut-out crosses itself.')
      : a === 0 || b === 0 ? 'A cut-out crosses the outer contour.' : 'Two cut-outs overlap.');
  } else if (gap !== null && gap < TOO_CLOSE) out.push('Two cut lines lie on each other, like a slit without width. Give the slit a width in the model, for example 0.2 mm.');
  const boxes = loops.map(around), index = new BoxIndex(boxes, 0);
  for (let i = 1; i < loops.length; i++) {
    const q = loops[i][0];
    if (!insidePolygon(loops[0], q)) { out.push('A cut-out lies outside the outer contour.'); break; }
    if (index.at(q).some((j) => j > 0 && j !== i && insidePolygon(loops[j], q))) { out.push('A cut-out lies inside another one.'); break; }
  }
  const { x0, y0, x1, y1 } = boxes[0];
  if (Math.abs(x0) > SIZE || Math.abs(y0) > SIZE || Math.abs(x1 - p.width) > SIZE || Math.abs(y1 - p.height) > SIZE) out.push('The size of the drawing is not the size of its outer contour.');
  return { problems: out, gap };
}

function around(polygon: readonly Pt[]): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const q of polygon) { box.x0 = Math.min(box.x0, q[0]); box.y0 = Math.min(box.y0, q[1]); box.x1 = Math.max(box.x1, q[0]); box.y1 = Math.max(box.y1, q[1]); }
  return box;
}

/**
 * Does a contour that touches itself only do so along a slit, as beside a bend whose relief is a mere cut? Then there is
 * material once, not twice, on the left of every edge. want: how often the contour runs round a point in the material.
 */
function isSlit(contour: readonly Pt[], want: number): boolean {
  const aside = 1e-3, area = contour.reduce((s, p, i) => s + cross2(p, contour[(i + 1) % contour.length]), 0);
  // An outline runs to the left, a cut-out to the right; a drawing from elsewhere may have it the other way round.
  const loop = area !== 0 && area > 0 !== (want === 1) ? [...contour].reverse() : contour;
  return loop.every((a, i) => {
    const b = loop[(i + 1) % loop.length], l = dist2(a, b);
    if (l < 10 * aside) return true;
    const x = (a[0] + b[0]) / 2 - ((b[1] - a[1]) / l) * aside, y = (a[1] + b[1]) / 2 + ((b[0] - a[0]) / l) * aside;
    let rounds = 0;
    loop.forEach((p, j) => {
      const q = loop[(j + 1) % loop.length];
      if (p[1] <= y === q[1] <= y) return;
      const right = p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]) > x;
      if (right) rounds += q[1] > p[1] ? 1 : -1;
    });
    return rounds === want;
  });
}

/**
 * The first pair of contours with edges that cross or touch, and else the smallest gap between two cut lines that run side by
 * side. Found over a grid of cells: a plate may have a hundred thousand edges.
 */
function meetings(loops: readonly (readonly Pt[])[]): { crossing: [number, number] | null; gap: number | null } {
  const edges: { a: Pt; b: Pt; loop: number; i: number; n: number }[] = [];
  let total = 0, gap: number | null = null;
  loops.forEach((l, loop) => l.forEach((a, i) => { const b = l[(i + 1) % l.length]; edges.push({ a, b, loop, i, n: l.length }); total += dist2(a, b); }));
  const cell = Math.max((total / Math.max(1, edges.length)) * 2, 1e-3), rim = CLOSE / 2;
  const grid = new Map<number, number[]>();
  const key = (x: number, y: number): number => x * 0x4000000 + y;
  for (let e = 0; e < edges.length; e++) {
    const { a, b } = edges[e];
    // Every cell the edge runs through: step along its longer direction, take the cells beside it as well.
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / cell));
    const mine = new Set<number>();
    for (let s = 0; s < steps; s++) {
      const x0 = a[0] + ((b[0] - a[0]) * s) / steps, x1 = a[0] + ((b[0] - a[0]) * (s + 1)) / steps;
      const y0 = a[1] + ((b[1] - a[1]) * s) / steps, y1 = a[1] + ((b[1] - a[1]) * (s + 1)) / steps;
      for (let x = Math.floor((Math.min(x0, x1) - rim) / cell); x <= Math.floor((Math.max(x0, x1) + rim) / cell); x++) {
        for (let y = Math.floor((Math.min(y0, y1) - rim) / cell); y <= Math.floor((Math.max(y0, y1) + rim) / cell); y++) mine.add(key(x, y));
      }
    }
    for (const k of mine) {
      const others = grid.get(k);
      if (!others) { grid.set(k, [e]); continue; }
      for (const o of others) {
        const f = edges[o], g = edges[e];
        if (f.loop === g.loop && (Math.abs(f.i - g.i) === 1 || Math.abs(f.i - g.i) === f.n - 1)) {
          // Neighbours share a corner; they may only not run back over each other.
          const [p, q] = (f.i + 1) % f.n === g.i ? [f, g] : [g, f];
          const u = sub2(p.a, p.b), v = sub2(q.b, q.a);
          if (Math.abs(cross2(u, v)) < 1e-9 * Math.max(1, dist2(p.a, p.b) * dist2(q.a, q.b)) && u[0] * v[0] + u[1] * v[1] > 0) return { crossing: [f.loop, g.loop], gap };
          continue;
        }
        if (meet(f.a, f.b, g.a, g.b)) return { crossing: [f.loop, g.loop], gap };
        const apart = sideBySide(f.a, f.b, g.a, g.b);
        if (apart !== null && apart < (gap ?? CLOSE)) gap = apart;
      }
      others.push(e);
    }
  }
  return { crossing: null, gap };
}

/** Largest distance between two edges over the stretch where they run side by side, or null when they do not. */
function sideBySide(a: Pt, b: Pt, c: Pt, d: Pt): number | null {
  const l = dist2(a, b), m = dist2(c, d);
  if (l < 0.5 || m < 0.5) return null;
  const u = sub2(b, a), v = sub2(d, c);
  if (Math.abs(cross2(u, v)) > 0.02 * l * m) return null;
  const at = (p: Pt): number => ((p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]) / l, off = (p: Pt): number => cross2(u, sub2(p, a)) / l;
  const [s, e] = [at(c), at(d)], from = Math.max(0, Math.min(s, e)), to = Math.min(l, Math.max(s, e));
  if (to - from < 0.5) return null;
  const height = (x: number): number => Math.abs(off(c) + ((off(d) - off(c)) * (x - s)) / (e - s));
  return Math.max(height(from), height(to));
}

/** Two edges cross, or come closer than a hundredth of a micrometre. */
function meet(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const near = 1e-5;
  const side = (p: Pt, q: Pt, r: Pt): number => cross2(sub2(q, p), sub2(r, p)) / Math.max(1e-12, dist2(p, q));
  const s1 = side(a, b, c), s2 = side(a, b, d), s3 = side(c, d, a), s4 = side(c, d, b);
  if ((s1 > near && s2 > near) || (s1 < -near && s2 < -near) || (s3 > near && s4 > near) || (s3 < -near && s4 < -near)) return false;
  // On one line: only when they share a stretch or a point.
  const over = (i: 0 | 1): boolean => Math.max(Math.min(a[i], b[i]), Math.min(c[i], d[i])) <= Math.min(Math.max(a[i], b[i]), Math.max(c[i], d[i])) + near;
  return over(0) && over(1);
}

// ── true shape of every piece ────────────────────────────────────────────

function shapeProblems(p: FlatPattern, c: CheckContext): string[] {
  const { solid } = c.front;
  let worst = 0;
  for (const [id, place] of c.front.placed) {
    const s = solid.regions[id].surface;
    for (const t of solid.regions[id].tris) for (let e = 3 * t; e < 3 * t + 3; e++) {
      const a = solid.tri[e], b = solid.tri[nextEdge(e)];
      if (a > b) continue;
      const p3 = solid.points[a], q3 = solid.points[b], flat = dist2(place.corner(a), place.corner(b));
      let want = dist(p3, q3);
      if (s.kind === 'cylinder') {
        const d = sub(q3, p3), h = dot(d, s.a), chord = Math.sqrt(Math.max(0, dot(d, d) - h * h));
        const inner = s.out > 0 ? s.r - p.thickness : s.r;
        want = Math.hypot(h, 2 * Math.asin(Math.min(1, chord / (2 * s.r))) * (inner + p.kFactor * p.thickness));
      } else if (s.kind === 'cone') continue; // Its volume is checked below.
      worst = Math.max(worst, Math.abs(flat - want));
    }
  }
  return worst > SIZE ? [`A piece of the pattern is ${worst.toFixed(2)} mm off its true shape.`] : [];
}

/**
 * The edges of the model against the contours. The corners of a D-shaped hole or of a hexagon lie on a circle, the middles of
 * their sides do not. This finds a wrong shape in a plate of any size, where the volume would hardly change.
 */
function edgeProblems(p: FlatPattern, c: CheckContext): string[] {
  const { solid, placed } = c.front, index = new BoxIndex(p.contours.map((x) => around(pointsOf(x.segments, 0.01))), 1);
  const off = (q: Pt, near: number, chord = 0): boolean => {
    const close = index.at(q), on = (i: number): boolean => p.contours[i].segments.some((s) => distanceToContour([s], q) <= near + sagitta(s, chord));
    // The outer contour last: it has the most pieces, and most edges belong to cut-outs.
    return !close.some((i) => i > 0 && on(i)) && !(close.includes(0) && on(0));
  };
  const beside = besideLeaning(solid, c);
  const sideOf = solid.regions.map((r) => (c.own.front.has(r.id) ? 1 : c.own.back.has(r.id) ? 2 : 0));
  let far = 0;
  // Every edge at which one side of the sheet ends, at a wall or at the other side.
  for (const e of solid.borders) {
    const region = solid.regionOf[triOf(e)], next = solid.regionOf[triOf(solid.twin[e])];
    if (sideOf[region] === 0 || sideOf[region] === sideOf[next]) continue;
    const place = placed.get(region) ?? c.back.placed.get(region);
    const [p2, q2] = [solid.tri[e], solid.tri[nextEdge(e)]].map((k) => (place ? place.corner(k) : c.places.of(k)?.at));
    if (!p2 || !q2) { far++; continue; }
    const a = c.move(p2), b = c.move(q2), near = NEAR + (c.lean.regions.has(next) ? c.lean.off : 0), middle: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (off(middle, near, dist2(a, b)) && !beside(middle)) far++;
  }
  return far ? [`${far} edge${far === 1 ? '' : 's'} of the model ${far === 1 ? 'does' : 'do'} not lie on the contours of the pattern.`] : [];
}

/**
 * An edge of a round face is a chord: its middle lies this far off the arc of the contour. A straight edge and the pieces of
 * a free curve lie on the contour itself, however long they are. An edge wider than any step of the reader is no chord.
 */
function sagitta(s: Segment, chord: number): number {
  if (s.kind !== 'arc' && s.kind !== 'circle') return 0;
  return chord * chord <= WIDE_STEP * s.radius * s.radius ? (chord * chord) / (8 * s.radius) : 0;
}

/**
 * The contour follows a leaning wall on the neutral line, so between there and the two sides of the sheet a point may lie off
 * the contour. Allowed is only a point that lies on the edge of such a wall, seen square to the sheet.
 */
function besideLeaning(solid: Solid, c: CheckContext): (q: Pt) => boolean {
  const edges: Segment[] = [];
  for (const r of c.lean.regions) for (const t of solid.regions[r].tris) for (let e = 3 * t; e < 3 * t + 3; e++) {
    if (solid.regionOf[triOf(solid.twin[e])] === r) continue;
    const a = c.places.of(solid.tri[e]), b = c.places.of(solid.tri[nextEdge(e)]);
    if (a && b && dist2(a.at, b.at) > 1e-9) edges.push({ kind: 'line', from: c.move(a.at), to: c.move(b.at) });
  }
  return (q) => edges.some((s) => distanceToContour([s], q) <= NEAR);
}

/** All bends parallel: the length across them is the flats and the allowances one after the other. */
function lengthProblems(p: FlatPattern, solid: Solid, c: CheckContext): string[] {
  const folds = c.front.folds;
  if (folds.length === 0 || folds[0].from === folds[0].region || folds.some((f) => Math.abs(dot(f.axis, folds[0].axis)) < 1 - 1e-7 || (f.region !== null && solid.regions[f.region].surface.kind !== 'cylinder'))) return [];
  const axis = folds[0].axis;
  // Place of every flat on one line across the bends: value at a point of it, and direction in space that raises it.
  const lines = new Map<number, { at: V3; value: number; dir: V3 }>();
  const first = c.front.placed.keys().next().value as number;
  const n0 = normalAt(solid.regions[first].surface, solid.points[solid.regions[first].corners[0]]);
  lines.set(first, { at: solid.points[solid.regions[first].corners[0]], value: 0, dir: unit(cross(axis, n0)) });
  let lo = Infinity, hi = -Infinity;
  const spread = (id: number): void => {
    const l = lines.get(id);
    if (l) for (const k of solid.regions[id].corners) { const v = l.value + dot(sub(solid.points[k], l.at), l.dir); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  };
  spread(first);
  for (const f of folds) {
    const l = lines.get(f.from);
    if (!l) return []; // Bend after bend without a flat between them: the triangles above are the check.
    const from = solid.regions[f.from], to = f.to === null ? null : solid.regions[f.to];
    const n = normalAt(from.surface, l.at);
    // The bend begins level with its axis.
    const begin = l.value + dot(sub(f.origin, l.at), l.dir);
    const way = Math.sign(dot(outOf(solid, f.from, (f.region ?? f.to) as number), l.dir));
    if (way === 0) return [];
    const end = begin + way * f.angle * (f.inner + p.kFactor * p.thickness);
    lo = Math.min(lo, end); hi = Math.max(hi, end);
    // Other flats at the same end of the bend lie level with the one that is known.
    const level = (known: number, others: readonly number[]): void => others.forEach((r) => {
      const place = lines.get(known);
      if (place && !lines.has(r) && solid.regions[r].surface.kind === 'plane') { lines.set(r, place); spread(r); }
    });
    level(f.from, f.near);
    if (!to || to.surface.kind !== 'plane') { if (to) return []; continue; }
    // Direction of travel turned by the bend: towards the normal when the sheet comes up.
    const up = f.hollow ? 1 : -1, d0 = mul(l.dir, way);
    const d1 = along(mul(d0, Math.cos(f.angle)), n, Math.sin(f.angle) * up);
    const nt = to.surface.n, r = f.region === null ? 0 : (f.hollow ? f.inner : f.inner + p.thickness);
    if (!lines.has(f.to as number)) lines.set(f.to as number, { at: along(f.origin, nt, f.hollow ? -r : r), value: end, dir: mul(d1, way) });
    spread(f.to as number);
    level(f.to as number, f.far);
  }
  // The faces of a sheet with broken edges are a little smaller than the blank.
  const sum = hi - lo, give = (p.marks.some((m) => m.kind === 'edge' || m.kind === 'bevel') ? 2 * p.thickness : 0) + 2 * c.lean.off;
  // The pattern measured square to its bend lines, however it is turned.
  const line = p.bends[0]?.lines[0], l = line ? dist2(line[0], line[1]) : 0;
  if (!line || l < 1e-6) return [];
  const across = pointsOf(p.contours[0].segments, 0.005).map((q) => (q[0] * (line[1][1] - line[0][1]) - q[1] * (line[1][0] - line[0][0])) / l);
  const size = across.reduce((m, v) => Math.max(m, v), -Infinity) - across.reduce((m, v) => Math.min(m, v), Infinity);
  return sum > size + SIZE + 2 * c.lean.off || sum < size - give - SIZE ? [`The flats and bend allowances add up to ${sum.toFixed(2)} mm, the pattern has another length.`] : [];
}

/** The direction that leads out of one region over its longest common edge with the next one. */
function outOf(solid: Solid, from: number, next: number): V3 {
  let best: V3 = [0, 0, 0], long = 0;
  for (const t of solid.regions[from].tris) for (let e = 3 * t; e < 3 * t + 3; e++) {
    if (solid.regionOf[triOf(solid.twin[e])] !== next) continue;
    const a = solid.points[solid.tri[e]], d = sub(solid.points[solid.tri[nextEdge(e)]], a), l = len(d);
    if (l > long) { long = l; best = mul(cross(d, normalAt(solid.regions[from].surface, a)), 1 / l); }
  }
  return best;
}

// ── material ─────────────────────────────────────────────────────────────

/** Volume of the model with its round faces as they are, not as triangles. */
export function trueVolume(solid: Solid): number {
  let extra = 0;
  // Middle points of a triangle and their weights: exact enough for the thin slice between triangle and surface.
  const spots: readonly (readonly [number, number, number, number])[] = [
    [1 / 3, 1 / 3, 1 / 3, 0.225], [0.05971587, 0.47014206, 0.47014206, 0.13239415], [0.47014206, 0.05971587, 0.47014206, 0.13239415], [0.47014206, 0.47014206, 0.05971587, 0.13239415],
    [0.79742699, 0.10128651, 0.10128651, 0.12593918], [0.10128651, 0.79742699, 0.10128651, 0.12593918], [0.10128651, 0.10128651, 0.79742699, 0.12593918],
  ];
  for (const r of solid.regions) {
    const s = r.surface;
    if (s.kind === 'cylinder') {
      // Between triangle and cylinder lies a slice of on average (sum of the squared chords) / 24 r; the last factor is the
      // next term of the series.
      const across = (p: V3, q: V3): number => { const d = sub(q, p), h = dot(d, s.a); return dot(d, d) - h * h; };
      for (const t of r.tris) {
        const a = solid.points[solid.tri[3 * t]], b = solid.points[solid.tri[3 * t + 1]], c = solid.points[solid.tri[3 * t + 2]];
        const x = across(a, b), y = across(b, c), z = across(c, a);
        // A reader never makes steps this wide on a round face. Whatever has them is flat, so no slice is added.
        if (Math.max(x, y, z) > WIDE_STEP * s.r * s.r) continue;
        extra += (s.out * (len(cross(sub(b, a), sub(c, a))) / 2) * (x + y + z)) / (24 * s.r) * (1 + (0.075 * Math.max(x, y, z)) / (s.r * s.r));
      }
      continue;
    }
    if (s.kind !== 'cone') continue;
    for (const t of r.tris) {
      const [a, b, c] = [0, 1, 2].map((i) => solid.points[solid.tri[3 * t + i]]);
      const an = mul(cross(sub(b, a), sub(c, a)), 0.5);
      for (const [u, v, w, weight] of spots) {
        const q: V3 = [a[0] * u + b[0] * v + c[0] * w, a[1] * u + b[1] * v + c[1] * w, a[2] * u + b[2] * v + c[2] * w];
        extra -= distanceTo(s, q) * dot(an, normalAt(s, q)) * weight;
      }
    }
  }
  return solid.volume + extra;
}

function volumeProblems(p: FlatPattern, solid: Solid, c: CheckContext): string[] {
  const { thickness: t, kFactor: k } = p;
  const area = p.contours.reduce((s, x) => s + (x.role === 'outer' ? 1 : -1) * Math.abs(areaOf(x.segments)), 0);
  // In a bend the middle of the sheet, not the neutral line, carries the volume.
  let bends = 0;
  for (const f of c.front.folds) {
    if (f.region === null) { // Sharp inside, seen from the inside: a full round of the sheet over the length of the bend.
      bends += f.lines.reduce((s, [a, b]) => s + dist2(a, b), 0) * f.angle * t * t * (0.5 - k);
      continue;
    }
    const place = c.front.placed.get(f.region), s = solid.regions[f.region].surface;
    if (!place || (s.kind !== 'cylinder' && s.kind !== 'cone')) continue;
    for (const tr of solid.regions[f.region].tris) {
      const cs = [0, 1, 2].map((i) => solid.tri[3 * tr + i]), [a, b, d] = cs.map((x) => place.corner(x));
      const flat = Math.abs(cross2(sub2(b, a), sub2(d, a))) / 2;
      let inner = f.inner, lean = 1;
      if (s.kind === 'cone') {
        lean = Math.cos(s.half);
        const m = mul(cs.reduce<V3>((q, x) => along(q, solid.points[x], 1), [0, 0, 0]), 1 / 3), e = sub(m, s.tip);
        inner = len(along(e, s.a, -dot(e, s.a))) - (s.out > 0 ? t * lean : 0);
      }
      bends += (flat * t * (0.5 - k) * t * lean) / (inner + k * t * lean);
    }
  }
  const marks = p.marks.reduce((s, m) => s + m.volume, 0);
  const want = trueVolume(solid), room = Math.max(want * VOLUME_SHARE, 0.02);
  let have = area * t + bends - marks + c.lean.volume;
  if (Math.abs(have - want) <= room) return [];
  have += unevenness(solid, c, t);
  if (Math.abs(have - want) <= room) return [];
  return [`The pattern holds ${((have / want) * 100).toFixed(2)}% of the material of the model: something is missing or counted twice.`];
}

/**
 * Volume that comes from a sheet that is not equally thick everywhere. Some files hold a flange a hundredth of a millimetre
 * thicker than the rest (one copy of the public NIST part does); the pattern is right all the same. Measured from face to
 * face, and only within the tolerance to which the two sides of the sheet were matched: more than that stays unexplained.
 */
function unevenness(solid: Solid, c: CheckContext, t: number): number {
  let extra = 0;
  const more = new Map<number, number>();
  const at = (k: number): number => {
    let d = more.get(k);
    if (d === undefined) { const s = locate(c.front, solid.points[k], t); d = s && Math.abs(s.depth - t) <= SIZE ? s.depth - t : 0; more.set(k, d); }
    return d;
  };
  for (const id of c.back.placed.keys()) for (const tr of solid.regions[id].tris) {
    const k = [0, 1, 2].map((i) => solid.tri[3 * tr + i]), [a, b, d] = k.map((x) => solid.points[x]);
    extra += (len(cross(sub(b, a), sub(d, a))) / 2) * (at(k[0]) + at(k[1]) + at(k[2])) / 3;
  }
  return extra;
}

// ── faces ────────────────────────────────────────────────────────────────

function faceProblems(p: FlatPattern, solid: Solid, c: CheckContext): string[] {
  const shapes = p.contours.map((x) => ({ segments: x.segments, polygon: pointsOf(x.segments, 0.01) }));
  const index = new BoxIndex(shapes.map((x) => around(x.polygon)), NEAR + 0.2 + c.lean.off);
  const beside = besideLeaning(solid, c);
  let lost = 0;
  for (const r of solid.regions) {
    if (c.front.placed.has(r.id) || c.back.placed.has(r.id)) continue;
    // A few corners spread over the face are enough: the walls were sorted corner by corner before.
    // Walls that are no exact surface may bulge a little between the two sides; the edges on both sides were measured above.
    const bulge = r.surface.kind === 'other' ? Math.min(0.1 * p.thickness, 0.2) : 0;
    const some = r.corners.filter((_, i) => i % Math.ceil(r.corners.length / 12) === 0);
    const fits = some.every((k) => {
      const s = c.places.of(k);
      if (!s) return false;
      const q = c.move(s.at);
      const close = index.at(q), near = NEAR + bulge + (c.lean.regions.has(r.id) ? c.lean.off : 0);
      if (close.some((i) => distanceToContour(shapes[i].segments, q) <= near) || beside(q)) return true;
      // Not on a contour: only work on the sheet that was named may lie there, and never beside the blank or in a cut-out.
      return p.marks.length > 0 && close.includes(0) && insidePolygon(shapes[0].polygon, q) && !close.some((i) => i > 0 && insidePolygon(shapes[i].polygon, q));
    });
    if (!fits) lost++;
  }
  return lost ? [`${lost} face${lost === 1 ? '' : 's'} of the model ${lost === 1 ? 'is' : 'are'} not part of the pattern.`] : [];
}
