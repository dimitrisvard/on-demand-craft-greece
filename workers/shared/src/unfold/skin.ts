// Walking over one side ("skin") of the sheet and laying every flat and every bend into the plane.
//
// The walk starts on a flat face and goes on over every bend: a round face that runs smoothly out of the face before it
// and has a parallel round face one sheet thickness away. A flat keeps its shape. A bend is unrolled: unchanged along its
// axis, and around it with angle * (inner radius + K * thickness), so both skins of the sheet give the same pattern.
// Neighbouring pieces share the corners of their common edge, so the pieces fit together without any joining of shapes:
// the outline is simply the chain of edges where the walked skin ends.
//
// Rules
//   - Nothing is guessed. Where the walk may not go on it stops, and what lies behind is found missing later (assemble.ts).
//   - Two ways to the same place must lead to the same spot in the plane, or the part is a closed ring.

import { nextEdge, triOf, type Region, type Solid } from './solid';
import { coaxial, distanceTo, normalAt, type Cone, type Cylinder } from './surfaces';
import { add, add2, along, cross, cross2, dist, dist2, dot, len, mul, range, square, sub, sub2, unit, type Pt, type V3 } from './vec';

/** Radii and thickness of a bend may differ by this much from inside to outside (mm). */
export const LENGTH_TOLERANCE = 0.02;
/** Two faces run smoothly into each other below this angle (rad). */
const SMOOTH = Math.cos(0.01);
/** Flats that meet smoothly but not quite level: from this angle on the person is told (rad, a tenth of a degree). */
const KINK = 1.8e-3;
/** Two ways to the same corner may differ by this much in the plane (mm). */
const MEET = 5e-3;

/** beyond: the point lies behind the line where a bend begins, or past the end of a bend, so another piece knows it better. */
export interface Spot { at: Pt; depth: number; beyond: boolean; /** The piece that knows it. */ region: number }

/** Where the points of one region lie in the plane. */
export interface Placement {
  corner(c: number): Pt;
  /** Any point at or below the region: its place in the plane and how deep it lies under the skin; null when beside it. */
  point(p: V3): Spot | null;
}

export interface Fold {
  /** The round face, or null when the inside of the bend is a sharp edge and this is the inner skin. */
  region: number | null;
  from: number;
  /** Where the sheet goes on at the far end; null when it ends in the bend. */
  to: number | null;
  /** Everything else beside the bend: a cut-out may leave several flats at one end. near: at the end where from lies. */
  near: number[];
  far: number[];
  inner: number;
  angle: number;
  allowance: number;
  /** This skin is the hollow side: seen from it the sheet comes up. */
  hollow: boolean;
  axis: V3;
  /** Line on the axis, to compare bends with each other. */
  origin: V3;
  /** Middle line of the bend in the plane, one piece per stretch of material. */
  lines: [Pt, Pt][];
}

export interface Skin {
  solid: Solid;
  /** 1 when the plane is seen from outside this skin, -1 when it is seen through the sheet. */
  hand: 1 | -1;
  placed: Map<number, Placement>;
  folds: Fold[];
  /** Smooth neighbours the walk could not cross, for the reason given to the person. */
  stops: { region: number; why: 'no_partner' | 'free_form' }[];
  /** The walk came back to a place it had already laid out somewhere else. */
  ring: boolean;
  /** Largest angle between two flats that were laid down as one, in radians; 0 when it is no more than rounded numbers. */
  kink: number;
}

export interface WalkOptions { thickness: number; k: number }

/** Turning angle of every corner of a round region about its axis, counted on without a jump at 360 degrees. */
function unwind(solid: Solid, region: Region, s: Cylinder | Cone): { of: Map<number, number>; min: number; max: number; closed: boolean; u: V3; v: V3 } {
  const u = square(s.a), v = cross(s.a, u), o = s.kind === 'cylinder' ? s.o : s.tip;
  const raw = (c: number): number => { const d = sub(solid.points[c], o); return Math.atan2(dot(d, v), dot(d, u)); };
  const of = new Map<number, number>();
  let closed = false, min = Infinity, max = -Infinity;
  const inside = new Set(region.tris);
  const start = region.tris[0];
  of.set(solid.tri[3 * start], raw(solid.tri[3 * start]));
  const stack = [start], seen = new Set([start]);
  while (stack.length) {
    const t = stack.pop() as number;
    // A corner of this triangle is known already; the others follow by the shorter way round.
    const cs = [solid.tri[3 * t], solid.tri[3 * t + 1], solid.tri[3 * t + 2]];
    const known = cs.find((c) => of.has(c)) as number, base = of.get(known) as number, r0 = raw(known);
    for (const c of cs) {
      let d = raw(c) - r0;
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      const old = of.get(c);
      if (old === undefined) of.set(c, base + d);
      else if (Math.abs(old - base - d) > 1) closed = true;
    }
    for (let e = 3 * t; e < 3 * t + 3; e++) {
      const n = triOf(solid.twin[e]);
      if (inside.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); }
    }
  }
  for (const a of of.values()) { min = Math.min(min, a); max = Math.max(max, a); }
  return { of, min, max, closed, u, v };
}

/** A straight common edge of two regions, in the direction in which it borders the first one (material on its left). */
interface Crossing { from: number; to: number; p: number; q: number }

const crossingsOf = new WeakMap<Solid, Map<number, Crossing[]>>();

/** Common edges of each pair of regions; one crossing per pair, spanned by the two corners that lie farthest apart. */
function crossings(solid: Solid): Map<number, Crossing[]> {
  const known = crossingsOf.get(solid);
  if (known) return known;
  const pairs = new Map<number, { from: number; to: number; edges: number[] }>();
  const n = solid.regions.length;
  for (const e of solid.borders) {
    const a = solid.regionOf[triOf(e)], b = solid.regionOf[triOf(solid.twin[e])];
    const key = a * n + b, old = pairs.get(key);
    if (old) old.edges.push(e); else pairs.set(key, { from: a, to: b, edges: [e] });
  }
  const out = new Map<number, Crossing[]>();
  for (const { from, to, edges } of pairs.values()) {
    const pts = solid.points;
    const long = edges.reduce((x, e) => (edgeLength(solid, e) > edgeLength(solid, x) ? e : x));
    const a = solid.tri[long], dir = unit(sub(pts[solid.tri[nextEdge(long)]], pts[a]));
    let p = a, q = a, lo = 0, hi = 0;
    for (const e of edges) for (const c of [solid.tri[e], solid.tri[nextEdge(e)]]) {
      const d = sub(pts[c], pts[a]), s = dot(d, dir);
      if (len(along(d, dir, -s)) > 1e-4) continue; // Not on the same line: the hole next to it, for example.
      if (s < lo) { lo = s; p = c; }
      if (s > hi) { hi = s; q = c; }
    }
    if (p === q) continue;
    const list = out.get(from);
    if (list) list.push({ from, to, p, q }); else out.set(from, [{ from, to, p, q }]);
  }
  crossingsOf.set(solid, out);
  return out;
}

const edgeLength = (solid: Solid, e: number): number => dist(solid.points[solid.tri[e]], solid.points[solid.tri[nextEdge(e)]]);

/** Inner radius of the bend this round face belongs to, or null when no parallel face lies one thickness away. */
function innerRadius(solid: Solid, s: Cylinder, t: number): number | null {
  const other = s.out > 0 ? s.r - t : s.r + t;
  if (s.out > 0 && other < -LENGTH_TOLERANCE) return null;
  if (s.out > 0 && other < LENGTH_TOLERANCE) return 0; // Sharp on the inside.
  const found = solid.regions.some((g) => g.surface.kind === 'cylinder' && g.surface.out !== s.out
    && Math.abs(g.surface.r - other) <= LENGTH_TOLERANCE && coaxial(s, g.surface, LENGTH_TOLERANCE));
  return found ? Math.min(s.r, other) : null;
}

/** Two cones of one bent sheet: same axis and angle, tips shifted so that the surfaces are one thickness apart. */
function innerCone(solid: Solid, s: Cone, t: number): boolean {
  return solid.regions.some(({ surface: g }) => {
    if (g.kind !== 'cone' || g.out === s.out || Math.abs(g.half - s.half) > 1e-4 || dot(g.a, s.a) < 1 - 1e-7) return false;
    const d = sub(g.tip, s.tip), h = dot(d, s.a);
    return len(along(d, s.a, -h)) <= LENGTH_TOLERANCE && Math.abs(h * Math.sin(s.half) - (s.out > 0 ? t : -t)) <= LENGTH_TOLERANCE;
  });
}

/**
 * Lays out everything that hangs together with the first face. start: a point, and the two directions that become X and Y;
 * the same three for both skins, so that both patterns lie on each other. On a round first face x is a straight line of it.
 */
export function walk(solid: Solid, base: number, hand: 1 | -1, options: WalkOptions, start: { o: V3; x: V3; y: V3 }): Skin {
  const { thickness: t, k } = options;
  const { points, regions } = solid;
  const next = crossings(solid);
  const skin: Skin = { solid, hand, placed: new Map(), folds: [], stops: [], ring: false, kink: 0 };
  /** For a flat that was reached over another flat: the normal of the first one of the row. */
  const level = new Map<number, V3>();
  const onEdge = (region: Region, c: number): V3 => normalAt(region.surface, points[c]);

  const flat = (region: number, o3: V3, x3: V3, y3: V3, o2: Pt, x2: Pt, y2: Pt): Placement => {
    const at = (p: V3): Pt => { const d = sub(p, o3); return add2(add2(o2, x2, dot(d, x3)), y2, dot(d, y3)); };
    const s = regions[region].surface;
    let limits: { p: V3; out: V3 }[] | null = null;
    return {
      corner: (c) => at(points[c]),
      point: (p) => {
        limits = limits ?? (next.get(region) ?? []).filter((x) => skin.placed.has(x.to)).map((x) => ({ p: points[x.p], out: outOf(x) }));
        const depth = -distanceTo(s, p);
        return depth < -1e-3 || depth > t + LENGTH_TOLERANCE ? null : { at: at(p), depth, beyond: limits.some((l) => dot(sub(p, l.p), l.out) > 1e-3), region };
      },
    };
  };
  /** Direction that leads out of the first region of a crossing, in its surface. */
  const outOf = (x: Crossing): V3 => cross(unit(sub(points[x.q], points[x.p])), onEdge(regions[x.from], x.p));

  /** Lays region x.to next to region x.from; null when the sheet does not go on there. */
  const step = (x: Crossing): { placement: Placement; fold?: Fold; shift?: Pt } | null => {
    const from = regions[x.from], to = regions[x.to], here = skin.placed.get(x.from) as Placement;
    const p2 = here.corner(x.p), q2 = here.corner(x.q);
    const a3 = unit(sub(points[x.q], points[x.p]));
    const l2 = dist2(p2, q2);
    if (!(l2 > 1e-9)) return null;
    const a2: Pt = [(q2[0] - p2[0]) / l2, (q2[1] - p2[1]) / l2];
    const d2: Pt = [a2[1] * hand, -a2[0] * hand];
    if (from.surface.kind === 'other') return null;
    if (to.surface.kind === 'other') {
      if (smoothAcross(solid, x.from, x.to)) skin.stops.push({ region: x.to, why: 'free_form' });
      return null;
    }
    const nf = onEdge(from, x.p), nt = onEdge(to, x.p);
    const into = cross(a3, nt); // Into the next region, in its surface.
    const smooth = dot(nf, nt) > SMOOTH;
    if (!smooth) {
      // The inside of a bend may be a sharp edge: then the round outer face turns about exactly this edge.
      if (from.surface.kind !== 'plane' || to.surface.kind !== 'plane' || dot(into, nf) < 1e-3) return null;
      const outer = regions.find((g) => g.surface.kind === 'cylinder' && g.surface.out > 0 && Math.abs(g.surface.r - t) <= LENGTH_TOLERANCE
        && coaxial(g.surface, { kind: 'cylinder', o: points[x.p], a: a3, r: 0, out: 1 }, LENGTH_TOLERANCE));
      if (!outer) return null;
      const angle = Math.atan2(len(cross(nf, nt)), dot(nf, nt)), allowance = angle * k * t;
      const o2 = add2(p2, d2, allowance), mid = add2(p2, d2, allowance / 2);
      return {
        placement: flat(x.to, points[x.p], a3, into, o2, a2, d2),
        shift: add2([0, 0], d2, allowance),
        fold: { region: null, from: x.from, to: x.to, near: [], far: [], inner: 0, angle, allowance, hollow: true, axis: a3, origin: points[x.p], lines: [[mid, add2(mid, a2, l2)]] },
      };
    }
    if (to.surface.kind === 'plane') {
      // Several narrow flats in a row may turn step by step, so each one is held against the first.
      const first = level.get(x.from) ?? nf, turned = Math.atan2(len(cross(first, nt)), dot(first, nt));
      if (from.surface.kind === 'plane') { level.set(x.to, first); if (turned > KINK) skin.kink = Math.max(skin.kink, turned); }
      return { placement: flat(x.to, points[x.p], a3, into, p2, a2, d2) };
    }

    // A bend begins on a straight line of its surface.
    const s = to.surface, ruling = s.kind === 'cylinder' ? s.a : unit(sub(points[x.p], s.tip));
    if (Math.abs(dot(ruling, a3)) < 1 - 1e-6) return null;
    return roll(to, s, x.from, points[x.p], a3, into, p2, a2, d2);
  };

  /** Unrolls a round region: p3, a3 and into3 are a point, the straight line and the way on in space, p2, a2, d2 the same in the plane. */
  const roll = (to: Region, s: Cylinder | Cone, from: number, p3: V3, a3: V3, into3: V3, p2: Pt, a2: Pt, d2: Pt): { placement: Placement; fold: Fold } | null => {
    const turn = unwind(solid, to, s);
    if (turn.closed) { skin.ring = true; return null; }
    const o = s.kind === 'cylinder' ? s.o : s.tip;
    const sign = dot(cross(s.a, sub(p3, o)), into3) > 0 ? 1 : -1; // Does the turning angle grow while we walk on?
    const angleAt = (p: V3): number => {
      const d = sub(p, o), a = Math.atan2(dot(d, turn.v), dot(d, turn.u)), m = (turn.min + turn.max) / 2;
      return a - Math.round((a - m) / (2 * Math.PI)) * 2 * Math.PI;
    };
    const t0 = angleAt(p3);
    const span = turn.max - turn.min;
    let place: (p: V3, angle: number) => Pt, inner: number, allowance: number;
    if (s.kind === 'cylinder') {
      const r = innerRadius(solid, s, t);
      if (r === null) { skin.stops.push({ region: to.id, why: 'no_partner' }); return null; }
      const neutral = r + k * t;
      inner = r;
      allowance = span * neutral;
      place = (p, angle) => add2(add2(p2, a2, dot(sub(p, p3), a3)), d2, (angle - t0) * sign * neutral);
    } else {
      if (!innerCone(solid, s, t)) { skin.stops.push({ region: to.id, why: 'no_partner' }); return null; }
      // The neutral cone has the same axis and angle; its tip is shifted. It unrolls to a sector about that tip.
      const lift = (s.out > 0 ? (1 - k) * t : -k * t) / Math.sin(s.half);
      const tip = along(s.tip, s.a, lift);
      const g0 = dot(unit(sub(p3, s.tip)), a3) > 0 ? 1 : -1; // Does our edge lead away from the tip?
      const tip2 = add2(p2, a2, dot(sub(tip, p3), a3));
      const x2: Pt = [a2[0] * g0, a2[1] * g0];
      place = (p, angle) => {
        const e = add(mul(turn.u, Math.cos(angle)), mul(turn.v, Math.sin(angle)));
        const g = add(mul(s.a, Math.cos(s.half)), mul(e, Math.sin(s.half)));
        const far = dot(sub(p, tip), g), w = (angle - t0) * sign * Math.sin(s.half);
        return add2(add2(tip2, x2, far * Math.cos(w)), d2, far * Math.sin(w));
      };
      // Values of a cone are those in the middle of its length.
      const sin = Math.sin(s.half);
      const [near, far] = range(to.corners.map((c) => { const d = sub(points[c], tip), h = dot(d, s.a); return h * Math.cos(s.half) + len(along(d, s.a, -h)) * sin; }));
      const neutral = ((near + far) / 2) * sin;
      inner = Math.max(0, neutral - k * t * Math.cos(s.half));
      allowance = span * neutral;
    }
    const slack = 1e-3 / (s.kind === 'cylinder' ? Math.max(1e-3, s.r) : 1);
    // Where two bends meet at a corner, each would also take the points at the end of the other. Below a cone the height along
    // the axis changes with the depth, so only cylinders know their ends.
    const [low, high] = s.kind === 'cylinder' ? range(to.corners.map((c) => dot(sub(points[c], o), s.a))) : [-Infinity, Infinity], ends = [low - 1e-3, high + 1e-3];
    const placement: Placement = {
      corner: (c) => place(points[c], turn.of.get(c) ?? angleAt(points[c])),
      point: (p) => {
        const depth = -distanceTo(s, p), angle = angleAt(p);
        return depth < -1e-3 || depth > t + LENGTH_TOLERANCE || angle < turn.min - slack || angle > turn.max + slack ? null
          : { at: place(p, angle), depth, beyond: dot(sub(p, o), s.a) < ends[0] || dot(sub(p, o), s.a) > ends[1], region: to.id };
      },
    };
    const middle = (turn.min + turn.max) / 2;
    const lines = middleLine(solid, to, turn.of, middle).map(([a, b]): [Pt, Pt] => [place(a, middle), place(b, middle)]);
    return {
      placement,
      fold: { region: to.id, from, to: null, near: [], far: [], inner, angle: span, allowance, hollow: s.out < 0, axis: s.a, origin: o, lines },
    };
  };

  const x2: Pt = [1, 0], y2: Pt = [0, 1];
  const first = regions[base].surface;
  if (first.kind === 'plane') skin.placed.set(base, flat(base, start.o, start.x, start.y, [0, 0], x2, y2));
  else if (first.kind !== 'other') {
    const made = roll(regions[base], first, base, start.o, start.x, start.y, [0, 0], x2, y2);
    if (!made) return skin;
    skin.placed.set(base, made.placement);
    skin.folds.push(made.fold);
  }
  const queue = [base];
  const shifts = new Map<number, Pt>();
  const n = regions.length;
  while (queue.length) {
    const i = queue.shift() as number;
    for (const x of next.get(i) ?? []) {
      if (skin.placed.has(x.to)) {
        // The way back, or a second way to the same place (two bends side by side): both must agree.
        const a = skin.placed.get(x.from) as Placement, b = skin.placed.get(x.to) as Placement;
        const known = shifts.get(x.from * n + x.to);
        if (known === undefined && !continues(x)) continue;
        goesOn(x);
        const gap = known ?? [0, 0];
        for (const c of [x.p, x.q]) if (dist2(add2(a.corner(c), gap), b.corner(c)) > MEET) skin.ring = true;
        continue;
      }
      const made = step(x);
      if (!made) continue;
      skin.placed.set(x.to, made.placement);
      if (made.shift) { shifts.set(x.from * n + x.to, made.shift); shifts.set(x.to * n + x.from, sub2([0, 0], made.shift)); }
      if (made.fold) skin.folds.push(made.fold);
      goesOn(x);
      queue.push(x.to);
    }
  }
  return skin;

  /** Notes what lies beside a bend, and at which end of it. */
  function goesOn(x: Crossing): void {
    const f = skin.folds.find((g) => g.region === x.from);
    if (!f || x.to === f.from) return;
    if (f.from !== f.region && atStart(f, x)) { if (!f.near.includes(x.to)) f.near.push(x.to); return; }
    if (f.to === null) f.to = x.to; else if (f.to !== x.to && !f.far.includes(x.to)) f.far.push(x.to);
  }

  /** At the near end the sheet looks the way it looked before the bend, at the far end it is turned by the bend. */
  function atStart(f: Fold, x: Crossing): boolean {
    const way = (next.get(f.from) ?? []).find((y) => y.to === f.region);
    if (!way) return false;
    const s = regions[x.from].surface, across = s.kind === 'cone' ? Math.cos(s.half) ** 2 : 1;
    const d = dot(onEdge(regions[x.from], way.p), onEdge(regions[x.from], x.p)), turned = 1 - across * (1 - Math.cos(f.angle));
    return Math.abs(d - 1) < Math.abs(d - turned);
  }

  function continues(x: Crossing): boolean {
    const f = regions[x.from], g = regions[x.to];
    return dot(onEdge(f, x.p), onEdge(g, x.p)) > SMOOTH;
  }
}

/** Stretches of a round region along its line at one angle, as pairs of points on the axis direction. */
function middleLine(solid: Solid, region: Region, angle: Map<number, number>, at: number): [V3, V3][] {
  const s = region.surface as Cylinder | Cone;
  const o = s.kind === 'cylinder' ? s.o : s.tip;
  const cuts: { a: V3; b: V3; lo: number; hi: number }[] = [];
  for (const t of region.tris) {
    const hits: V3[] = [];
    for (let e = 3 * t; e < 3 * t + 3; e++) {
      const p = solid.tri[e], q = solid.tri[nextEdge(e)];
      const u = (angle.get(p) as number) - at, v = (angle.get(q) as number) - at;
      if (u === 0) hits.push(solid.points[p]);
      if ((u < 0 && v > 0) || (u > 0 && v < 0)) hits.push(along(solid.points[p], sub(solid.points[q], solid.points[p]), u / (u - v)));
    }
    if (hits.length < 2) continue;
    hits.sort((x, y) => dot(sub(x, o), s.a) - dot(sub(y, o), s.a));
    const a = hits[0], b = hits[hits.length - 1];
    cuts.push({ a, b, lo: dot(sub(a, o), s.a), hi: dot(sub(b, o), s.a) });
  }
  cuts.sort((x, y) => x.lo - y.lo);
  const out: typeof cuts = [];
  for (const c of cuts) {
    const l = out[out.length - 1];
    if (l && c.lo <= l.hi + 1e-3) { if (c.hi > l.hi) { l.hi = c.hi; l.b = c.b; } } else out.push({ ...c });
  }
  return out.filter((c) => c.hi - c.lo > 1e-6).map((c) => [c.a, c.b]);
}

/** Do the triangles on both sides of the common edges face nearly the same way? */
function smoothAcross(solid: Solid, a: number, b: number): boolean {
  const normal = (t: number): V3 => {
    const [p, q, r] = [0, 1, 2].map((i) => solid.points[solid.tri[3 * t + i]]);
    return unit(cross(sub(q, p), sub(r, p)));
  };
  let sum = 0, n = 0;
  for (const t of solid.regions[a].tris) for (let e = 3 * t; e < 3 * t + 3; e++) {
    const o = triOf(solid.twin[e]);
    if (solid.regionOf[o] === b) { sum += dot(normal(t), normal(o)); n++; }
  }
  return n > 0 && sum / n > 0.98;
}

const orders = new WeakMap<Skin, Map<number, number[]>>();

/** All pieces of the skin, those first that are fewest bends away from the given one. */
function nearestFirst(skin: Skin, from: number | undefined): number[] {
  if (from === undefined || !skin.placed.has(from)) return [...skin.placed.keys()];
  const known = orders.get(skin) ?? new Map<number, number[]>();
  orders.set(skin, known);
  const old = known.get(from);
  if (old) return old;
  const list = [from], seen = new Set(list), next = crossings(skin.solid);
  for (const r of list) for (const x of next.get(r) ?? []) if (skin.placed.has(x.to) && !seen.has(x.to)) { seen.add(x.to); list.push(x.to); }
  for (const r of skin.placed.keys()) if (!seen.has(r)) list.push(r);
  known.set(from, list);
  return list;
}

/**
 * Where a point of the part lies in the plane; null when no piece has it within the sheet. from: the piece it lies next to.
 * A flat knows places far beyond its own rim, and a flange may stand level with it there. So the pieces around the point are
 * asked first, and one that lies elsewhere only when nobody else answers.
 */
export function locate(skin: Skin, p: V3, thickness: number, from?: number): Spot | null {
  const { regions } = skin.solid, rim = 2 * thickness;
  let beyond: Spot | null = null, far: Spot | null = null;
  for (const r of nearestFirst(skin, from)) {
    const s = (skin.placed.get(r) as Placement).point(p);
    if (!s) continue;
    const { lo, hi } = regions[r];
    if (![0, 1, 2].every((i) => p[i] > lo[i] - rim && p[i] < hi[i] + rim)) far = far ?? s;
    else if (s.beyond) beyond = beyond ?? s;
    else return s;
  }
  return beyond ?? far;
}

/** Place in the plane and depth below the front skin of every corner of the part. */
export class Places {
  /** Undefined: not asked yet. */
  private readonly known: ({ at: Pt; depth: number } | null | undefined)[];
  /** The skin region each corner belongs to, or lies nearest to along the surface; -1 for none. */
  private readonly near: Int32Array;

  constructor(private readonly solid: Solid, private readonly front: Skin, private readonly back: Skin, private readonly thickness: number) {
    const n = solid.points.length;
    this.known = new Array(n).fill(undefined);
    const near = this.near = new Int32Array(n).fill(-1);
    let edge: number[] = [];
    for (const [skin, depth] of [[back, thickness], [front, 0]] as const) {
      for (const [r, place] of skin.placed) for (const c of solid.regions[r].corners) { this.known[c] = { at: place.corner(c), depth }; if (near[c] < 0) edge.push(c); near[c] = r; }
    }
    // Every other corner is first looked for at the piece of skin that lies nearest along the surface: a flange may stand
    // so close to another one that a point in space alone does not say to which of them it belongs.
    const next = new Map<number, number[]>();
    for (let e = 0; e < solid.tri.length; e++) {
      const a = solid.tri[e], b = solid.tri[nextEdge(e)];
      if (near[b] >= 0) continue;
      const l = next.get(a);
      if (l) l.push(b); else next.set(a, [b]);
    }
    while (next.size && edge.length) {
      const more: number[] = [];
      for (const a of edge) for (const b of next.get(a) ?? []) if (near[b] < 0) { near[b] = near[a]; more.push(b); }
      edge = more;
    }
  }

  /** The piece of skin a corner belongs to, or lies next to; -1 for none. */
  beside(c: number): number { return this.near[c]; }

  of(c: number): { at: Pt; depth: number } | null {
    const old = this.known[c];
    if (old !== undefined) return old;
    return (this.known[c] = this.at(this.solid.points[c], this.near[c]));
  }

  /** Any point within the sheet next to the given piece of skin; the depth is that below the front. */
  at(p: V3, region: number): { at: Pt; depth: number; region: number } | null {
    const t = this.thickness;
    // First the side of the sheet the point hangs together with, then the other one.
    const sides: [Skin, boolean][] = this.front.placed.has(region) ? [[this.front, false], [this.back, true]] : [[this.back, true], [this.front, false]];
    let s: Spot | null = null, fromBack = false;
    for (const [skin, isBack] of sides) {
      const q: Spot | null = !s || s.beyond ? locate(skin, p, t, region) : null;
      if (q && (!s || !q.beyond)) { s = q; fromBack = isBack; }
    }
    return s ? { at: s.at, depth: fromBack ? t - s.depth : s.depth, region: s.region } : null;
  }
}

/** Area of a triangle seen square to the sheet; positive when it faces the front. */
export function shadow(solid: Solid, t: number, places: Places): number {
  const [a, b, c] = [0, 1, 2].map((i) => places.of(solid.tri[3 * t + i])?.at);
  return a && b && c ? cross2(sub2(b, a), sub2(c, a)) / 2 : 0;
}

/** One closed chain of edges where a set of regions ends; the edges keep the material on their left. */
export function boundaryLoops(solid: Solid, inside: ReadonlySet<number>): number[][] {
  const isIn = solid.regions.map((r) => inside.has(r.id));
  const outer = (e: number): boolean => !isIn[solid.regionOf[triOf(solid.twin[e])]];
  const seen = new Uint8Array(solid.tri.length), loops: number[][] = [];
  for (const first of solid.borders) {
    if (!isIn[solid.regionOf[triOf(first)]] || !outer(first) || seen[first]) continue;
    const loop: number[] = [];
    let e = first;
    do {
      loop.push(e);
      seen[e] = 1;
      // Turn about the end of the edge through the triangles inside until the next edge of the boundary.
      let f = nextEdge(e);
      while (!outer(f)) f = nextEdge(solid.twin[f]);
      e = f;
    } while (e !== first);
    loops.push(loop);
  }
  return loops;
}
