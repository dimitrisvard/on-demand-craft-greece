// Which surface is this face? Plane, cylinder or cone, found from the corners of its triangles.
//
// The corners of the triangles lie exactly on the surface of the CAD model, the triangles between them do not. The
// normals that come with the mesh are averages of the triangles, so they only give the first guess; the surface itself is
// then fitted to the corners and accepted only when every corner lies on it. A plane or cylinder that the CAD program
// saved as a free-form surface is recognised as well.

import { add, along, cross, dot, eigen3, fitCircle, len, mul, solve, square, sub, unit, type Pt, type V3 } from './vec';

export interface Plane { kind: 'plane'; /** A point on it. */ o: V3; /** Outward normal. */ n: V3 }
/** out: 1 when the material lies on the side of the axis (a peg), -1 when it lies outside (the wall of a hole). */
export interface Cylinder { kind: 'cylinder'; o: V3; a: V3; r: number; out: 1 | -1 }
/** a points from the tip into the cone; half is the angle between the axis and the surface. */
export interface Cone { kind: 'cone'; tip: V3; a: V3; half: number; out: 1 | -1 }
/** Curved in two directions, or a free form. */
export interface Other { kind: 'other' }
export type Surface = Plane | Cylinder | Cone | Other;

/** Triangle of the face: its centre and its area times unit normal (outwards). */
export interface Facet { c: V3; an: V3 }

/** Corners lie on the surface to about 1e-12 mm in a clean file. LOOSE is for files that keep only a few digits. */
const STRICT = 1e-5;
const LOOSE = 1e-3;
/** Edges that the CAD program only approximated (where two bends meet, for example) lie this far off the surface at most. */
const ROUGH = 0.01;
const MAX_RADIUS = 1e5;

/** Distance of a point from the surface; positive on the outer side. */
export function distanceTo(s: Surface, p: V3): number {
  if (s.kind === 'plane') return dot(sub(p, s.o), s.n);
  if (s.kind === 'cylinder') {
    const d = sub(p, s.o);
    return (len(along(d, s.a, -dot(d, s.a))) - s.r) * s.out;
  }
  if (s.kind === 'cone') {
    const d = sub(p, s.tip);
    const h = dot(d, s.a);
    return (len(along(d, s.a, -h)) * Math.cos(s.half) - h * Math.sin(s.half)) * s.out;
  }
  return Infinity;
}

/** Outward normal of the surface at a point on it. */
export function normalAt(s: Surface, p: V3): V3 {
  if (s.kind === 'plane') return s.n;
  if (s.kind === 'cylinder') {
    const d = sub(p, s.o);
    return mul(unit(along(d, s.a, -dot(d, s.a))), s.out);
  }
  if (s.kind === 'cone') {
    const d = sub(p, s.tip);
    const r = unit(along(d, s.a, -dot(d, s.a)));
    return mul(sub(mul(r, Math.cos(s.half)), mul(s.a, Math.sin(s.half))), s.out);
  }
  return [0, 0, 0];
}

const worst = (s: Surface, points: readonly V3[]): number => {
  let w = 0;
  for (const p of points) w = Math.max(w, Math.abs(distanceTo(s, p)));
  return w;
};

function planeOf(points: readonly V3[], n: V3, area: number): Plane | null {
  if (!(len(n) > area * 0.5)) return null;
  let x = 0, y = 0, z = 0;
  for (const p of points) { x += p[0]; y += p[1]; z += p[2]; }
  const o: V3 = [x / points.length, y / points.length, z / points.length];
  // The normal from the triangles is exact when they are flat; the corners decide the rest.
  return { kind: 'plane', o, n: unit(n) };
}

/** Cylinder with a known direction of the axis. */
function cylinderAlong(a: V3, points: readonly V3[]): Omit<Cylinder, 'out'> | null {
  const u = square(a), v = cross(a, u);
  const flat: Pt[] = points.map((p) => [dot(p, u), dot(p, v)]);
  const c = fitCircle(flat);
  if (!c || c.radius > MAX_RADIUS) return null;
  const h = dot(points[0], a);
  return { kind: 'cylinder', o: add(add(mul(u, c.center[0]), mul(v, c.center[1])), mul(a, h)), a, r: c.radius };
}

/** Point where the normals of the facets meet the axis, seen along the axis. */
function axisPoint(a: V3, facets: readonly Facet[]): V3 | null {
  const u = square(a), v = cross(a, u);
  let xx = 0, xy = 0, yy = 0, bx = 0, by = 0;
  for (const f of facets) {
    const n: Pt = [dot(f.an, u), dot(f.an, v)];
    const l = Math.sqrt(n[0] * n[0] + n[1] * n[1]);
    if (l === 0) continue;
    // Line through the facet along its normal: distance square to it is (p - c) x n.
    const mx = -n[1] / l, my = n[0] / l, w = l;
    const cx = dot(f.c, u), cy = dot(f.c, v), k = mx * cx + my * cy;
    xx += w * mx * mx; xy += w * mx * my; yy += w * my * my; bx += w * mx * k; by += w * my * k;
  }
  const s = solve([[xx, xy], [xy, yy]], [bx, by]);
  return s ? add(mul(u, s[0]), mul(v, s[1])) : null;
}

/**
 * Cylinder or cone by least squares on the corners (Gauss-Newton). Unknown: direction of the axis (2), its position (2),
 * the radius at the start height and, for a cone, how much the radius grows per mm of height.
 */
function refine(a0: V3, o0: V3, points: readonly V3[], cone: boolean, slope0: number): { a: V3; o: V3; r: number; slope: number } | null {
  let a = a0, slope = cone ? slope0 : 0;
  let mid: V3 = [0, 0, 0];
  for (const p of points) mid = along(mid, p, 1 / points.length);
  let o = along(o0, a, dot(sub(mid, o0), a));
  const radial = (p: V3): { rho: number; h: number; e: V3 } => {
    const d = sub(p, o), h = dot(d, a), q = along(d, a, -h);
    const rho = len(q);
    return { rho, h, e: rho > 0 ? mul(q, 1 / rho) : [0, 0, 0] };
  };
  let r = 0;
  for (const p of points) { const q = radial(p); r += (q.rho - slope * q.h) / points.length; }
  const size = cone ? 6 : 5;
  let last = Infinity;
  for (let step = 0; step < 30; step++) {
    const u = square(a), v = cross(a, u);
    const m = Array.from({ length: size }, () => new Array<number>(size).fill(0));
    const b = new Array<number>(size).fill(0);
    let sum = 0;
    for (const p of points) {
      const { rho, h, e } = radial(p);
      const f = rho - r - slope * h;
      sum += f * f;
      const eu = dot(e, u), ev = dot(e, v);
      // Turning the axis towards u by w moves the foot of the point by h * w and the height by rho * eu * w.
      const j = [-(h + slope * rho) * eu, -(h + slope * rho) * ev, -eu, -ev, -1];
      if (cone) j.push(-h);
      for (let i = 0; i < size; i++) {
        b[i] -= j[i] * f;
        for (let k = i; k < size; k++) m[i][k] += j[i] * j[k];
      }
    }
    for (let i = 0; i < size; i++) for (let k = 0; k < i; k++) m[i][k] = m[k][i];
    for (let i = 0; i < size; i++) m[i][i] *= 1 + 1e-12;
    const x = solve(m, b);
    if (!x || x.some((n) => !Number.isFinite(n))) return null;
    a = unit(add(a, add(mul(u, x[0]), mul(v, x[1]))));
    o = add(o, add(mul(u, x[2]), mul(v, x[3])));
    r += x[4];
    if (cone) slope += x[5];
    if (!(r > 0) || r > MAX_RADIUS) return null;
    if (step > 3 && sum >= last * 0.99) break;
    last = sum;
  }
  return { a, o, r, slope };
}

function outward(facets: readonly Facet[], at: (p: V3) => V3): 1 | -1 {
  let s = 0;
  for (const f of facets) s += dot(f.an, at(f.c));
  return s >= 0 ? 1 : -1;
}

function roundOf(points: readonly V3[], facets: readonly Facet[], tolerance: number, hints: readonly V3[]): Surface | null {
  let area = 0, mean: V3 = [0, 0, 0];
  for (const f of facets) { area += len(f.an); mean = add(mean, f.an); }
  if (!(area > 0)) return null;
  mean = mul(mean, 1 / area);
  const all = [0, 0, 0, 0, 0, 0], centred = [0, 0, 0, 0, 0, 0];
  for (const f of facets) {
    const l = len(f.an);
    if (l === 0) continue;
    const n = mul(f.an, 1 / l), c = sub(n, mean);
    let k = 0;
    for (let i = 0; i < 3; i++) for (let j = i; j < 3; j++) { all[k] += l * n[i] * n[j] / area; centred[k] += l * c[i] * c[j] / area; k++; }
  }
  const withSide = (c: Omit<Cylinder, 'out'>): Cylinder => ({ ...c, out: outward(facets, (p) => normalAt({ ...c, out: 1 }, p)) });
  const guess = eigen3(all).vectors[0];
  for (const a of [guess, ...hints]) {
    // A direction along which the normals lean is not the axis of a cylinder.
    if (a !== guess && facets.some((f) => Math.abs(dot(f.an, a)) > len(f.an) * 0.2)) continue;
    const c = cylinderAlong(a, points);
    if (c && worst({ ...c, out: 1 }, points) <= tolerance) return withSide(c);
  }
  const start = axisPoint(guess, facets);
  const c = start && refine(guess, start, points, false, 0);
  if (c) {
    const cyl: Omit<Cylinder, 'out'> = { kind: 'cylinder', o: c.o, a: c.a, r: c.r };
    if (worst({ ...cyl, out: 1 }, points) <= tolerance) return withSide(cyl);
  }
  for (const a of [eigen3(centred).vectors[0], ...hints]) {
    const s = dot(mean, a);
    if (Math.abs(s) > 0.99999) continue;
    // Normal of a cone: cos(half) outwards, -sin(half) along the axis.
    const foot = axisPoint(a, facets);
    if (!foot) continue;
    let flatSum = 0;
    for (const f of facets) { const d = sub(f.c, foot), h = dot(d, a); flatSum += dot(f.an, along(d, a, -h)); }
    const slope = -s / Math.sqrt(Math.max(1e-12, 1 - s * s)) * (flatSum >= 0 ? 1 : -1);
    const k = refine(a, foot, points, true, slope);
    if (!k || Math.abs(k.slope) < 1e-9) continue;
    const axis = k.slope > 0 ? k.a : mul(k.a, -1);
    const cone: Cone = { kind: 'cone', tip: along(k.o, k.a, -k.r / k.slope), a: axis, half: Math.atan(Math.abs(k.slope)), out: 1 };
    if (worst(cone, points) <= tolerance && points.every((p) => dot(sub(p, cone.tip), axis) > -tolerance)) {
      return { ...cone, out: outward(facets, (p) => normalAt(cone, p)) };
    }
  }
  return null;
}

/** The chosen spots reach nearly as far as all of them: a few neighbours lie on some circle by chance. */
function spreadOut(some: readonly Pt[], all: readonly Pt[]): boolean {
  const reach = (l: readonly Pt[]): number => l.reduce((m, q) => Math.max(m, Math.hypot(q[0] - l[0][0], q[1] - l[0][1])), 0);
  return reach(some) > reach(all) * 0.8;
}

/** A line along which a round face runs smoothly into a flat one: a point of it, its direction, and the normal of the flat. */
export interface Touch { p: V3; along: V3; n: V3 }

/**
 * The bend between two flats, from the two lines along which it touches them. These are straight and exact also when the ends
 * of the bend were only approximated by the CAD program. Null when no cylinder touches both.
 */
export function between(a: Touch, b: Touch, points: readonly V3[]): Cylinder | null {
  const turned = cross(a.n, b.n), axis = len(turned) > 0.01 ? unit(turned) : a.along;
  if (Math.abs(dot(axis, a.along)) < 1 - 1e-7 || Math.abs(dot(axis, b.along)) < 1 - 1e-7) return null;
  // Centre = point of touch - radius * normal, on both lines; the radius is negative for a hollow bend.
  const gap = sub(a.p, b.p), across = along(gap, axis, -dot(gap, axis)), n = sub(a.n, b.n), l2 = dot(n, n);
  if (l2 < 1e-6) return null;
  const r = dot(across, n) / l2;
  if (Math.abs(r) < 1e-3 || Math.abs(r) > MAX_RADIUS || len(along(across, n, -r)) > 1e-4) return null;
  const c: Cylinder = { kind: 'cylinder', o: along(a.p, a.n, -r), a: axis, r: Math.abs(r), out: r > 0 ? 1 : -1 };
  return worst(c, points) <= ROUGH ? c : null;
}

/** Every corner lies on the surface to the last digits that matter. */
export const isExact = (s: Surface, points: readonly V3[]): boolean => s.kind !== 'other' && worst(s, points) <= STRICT;

/**
 * A round face some of whose edges were only approximated: their corners lie some micrometres off, all others exactly on it.
 * A fit through all corners would give a slightly wrong radius, so the circle is looked for on which most of them lie.
 */
function mostlyRound(points: readonly V3[], facets: readonly Facet[], hints: readonly V3[]): Cylinder | null {
  const m = [0, 0, 0, 0, 0, 0];
  for (const f of facets) {
    const l = len(f.an);
    if (l === 0) continue;
    let k = 0;
    for (let i = 0; i < 3; i++) for (let j = i; j < 3; j++) m[k++] += (f.an[i] * f.an[j]) / l;
  }
  const about = eigen3(m).vectors[0], axes: V3[] = [];
  // The axis lies square to the flats beside the bend, or is square to one of them itself.
  const offer = (a: V3): void => { if (Math.abs(dot(a, about)) > 0.999 && !axes.some((b) => Math.abs(dot(a, b)) > 1 - 1e-12)) axes.push(a); };
  hints.forEach((h, i) => { offer(h); for (let j = 0; j < i; j++) if (Math.abs(dot(h, hints[j])) < 0.999) offer(unit(cross(h, hints[j]))); });
  let best: { c: Omit<Cylinder, 'out'>; on: number } | null = null;
  for (const a of axes) {
    const u = square(a), v = cross(a, u), h = dot(points[0], a);
    // Seen along the axis; the two ends of a straight edge fall on one spot.
    const flat: Pt[] = [];
    const cells = new Set<string>();
    for (const p of points) {
      const q: Pt = [dot(p, u), dot(p, v)], key = `${Math.round(q[0] * 1e4)} ${Math.round(q[1] * 1e4)}`;
      if (!cells.has(key)) { cells.add(key); flat.push(q); }
    }
    const n = flat.length;
    if (n < 6) continue;
    // Three spots about a third of the list apart give a circle; every start is tried once.
    for (let i = 0; i < Math.min(n, 60); i++) for (const step of [Math.floor(n / 3), Math.floor(n / 4) || 1]) {
      const circle = fitCircle([flat[i], flat[(i + step) % n], flat[(i + 2 * step) % n]]);
      if (!circle || circle.radius > MAX_RADIUS) continue;
      const on = flat.filter((q) => Math.abs(Math.hypot(q[0] - circle.center[0], q[1] - circle.center[1]) - circle.radius) <= STRICT);
      if (on.length < Math.max(5, n * 0.3) || (best && on.length <= best.on) || !spreadOut(on, flat)) continue;
      const exact = fitCircle(on);
      if (!exact || exact.error > STRICT) continue;
      const c: Omit<Cylinder, 'out'> = { kind: 'cylinder', o: add(add(mul(u, exact.center[0]), mul(v, exact.center[1])), mul(a, h)), a, r: exact.radius };
      if (worst({ ...c, out: 1 }, points) <= ROUGH) best = { c, on: on.length };
    }
  }
  if (!best) return null;
  const { c } = best;
  return { ...c, out: outward(facets, (p) => normalAt({ ...c, out: 1 }, p)) };
}

/**
 * The surface through the corners of a face.
 * sum, area: normal times area of all its triangles together, and their area. facetsOf is only asked when it is not flat.
 * hints: directions that are likely axes of round faces (the normals of the flat faces: most holes are square to one).
 */
export function recognise(points: readonly V3[], sum: V3, area: number, facetsOf: () => readonly Facet[], hints: readonly V3[]): Surface {
  if (points.length < 3) return { kind: 'other' };
  const plane = planeOf(points, sum, area), off = plane ? worst(plane, points) : Infinity;
  if (plane && off <= STRICT) return plane;
  const facets = facetsOf();
  // Four corners never tell a round face from a plane whose numbers were rounded, nor does a radius of many metres.
  const real = (r: Surface | null): boolean => r !== null && (off > LOOSE || (r.kind === 'cylinder' && r.r < 2000 && turns(facets)));
  const strict = points.length >= 6 ? roundOf(points, facets, STRICT, hints) : null;
  if (strict && real(strict)) return strict;
  if (plane && off <= LOOSE) return plane;
  if (points.length < 6) return { kind: 'other' };
  return mostlyRound(points, facets, hints) ?? roundOf(points, facets, LOOSE, hints) ?? { kind: 'other' };
}

/** The normals of the face turn by more than half a degree. */
function turns(facets: readonly Facet[]): boolean {
  const first = unit(facets[0].an);
  return facets.some((f) => dot(unit(f.an), first) < Math.cos(0.004));
}

/** Same surface, facing the same way? The faces of one flat or one bend are often split in the CAD file. */
export function sameSurface(a: Surface, b: Surface): boolean {
  if (a.kind === 'plane' && b.kind === 'plane') return dot(a.n, b.n) > 1 - 1e-9 && Math.abs(distanceTo(a, b.o)) < 1e-3;
  if (a.kind === 'cylinder' && b.kind === 'cylinder') return a.out === b.out && Math.abs(a.r - b.r) < 1e-3 && coaxial(a, b, 1e-3);
  if (a.kind === 'cone' && b.kind === 'cone') {
    return a.out === b.out && Math.abs(a.half - b.half) < 1e-5 && dot(a.a, b.a) > 1 - 1e-9 && len(sub(a.tip, b.tip)) < 1e-3;
  }
  return false;
}

export function coaxial(a: Cylinder, b: Cylinder, tolerance: number): boolean {
  if (Math.abs(dot(a.a, b.a)) < 1 - 1e-7) return false;
  const d = sub(b.o, a.o);
  return len(along(d, a.a, -dot(d, a.a))) <= tolerance;
}
