// Cuts that lean inside a bend: a hole drilled through the finished bend, a flange cut off at an angle there.
//
// Such a cut is wider on one side of the sheet than on the other. The blank is cut square, and in bending only the neutral
// line keeps its length. So the contour on the neutral line is the one that comes out best on both sides: it is the line in
// which the walls of the cut meet the neutral surface of the sheet. The walls are cut at that depth triangle by triangle, and
// every point found is then put exactly on the wall (a plane or a cylinder) and exactly at that depth.

import type { Places, Skin } from './skin';
import { nextEdge, triOf, type Solid } from './solid';
import { normalAt } from './surfaces';
import { along, cross2, dot, len, mul, sub, sub2, type Pt, type V3 } from './vec';

/** Depth of the neutral line below the front skin, in each bend. Over a flat any depth is right: walls are square there. */
function neutralDepth(front: Skin, back: Skin, t: number, k: number): (region: number) => number {
  const of = new Map<number, number>();
  for (const f of front.folds) if (f.region !== null) of.set(f.region, f.hollow ? k * t : (1 - k) * t);
  for (const f of back.folds) if (f.region !== null) of.set(f.region, f.hollow ? (1 - k) * t : k * t);
  return (region) => of.get(region) ?? t / 2;
}

/**
 * The closed line at which the walls around one cut lie on the neutral line, as stretches of points in the plane; it starts at
 * an edge of the cut on the front. Null when the walls are not all square or leaning ones, or when a point cannot be found.
 */
export function neutralLine(solid: Solid, start: number, walls: ReadonlySet<number>, front: Skin, back: Skin, places: Places, t: number, k: number): Pt[][] | null {
  const { tri, twin, regionOf, regions, points } = solid;
  const wanted = neutralDepth(front, back, t, k), isBend = (r: number): boolean => regions[r]?.surface.kind === 'cylinder';
  const deep = (c: number): boolean => (places.of(c)?.depth ?? 0) > wanted(places.beside(c));

  /** The point of a mesh edge on the neutral line. */
  const onEdge = (e: number): { at: Pt; bend: boolean } | null => {
    const a = tri[e], b = tri[nextEdge(e)], sides = [places.beside(a), places.beside(b)], region = sides.find(isBend) ?? sides[0];
    const want = wanted(region), p = points[a], way = sub(points[b], p), l = len(way), dir = mul(way, 1 / l);
    const spot = (q: V3): { at: Pt; depth: number } | null => places.at(q, region);
    let lo = 0, hi = l, s = l / 2, here = spot(along(p, dir, s));
    const rising = !deep(a);
    for (let i = 0; i < 60 && here && Math.abs(here.depth - want) > 1e-10; i++) {
      if (here.depth < want === rising) lo = s; else hi = s;
      s = (lo + hi) / 2;
      here = spot(along(p, dir, s));
    }
    if (!here) return null;
    // Inside a round wall the edge is a chord: out to the wall, then along the wall back to the depth.
    const wall = regionOf[triOf(e)], g = regions[wall].surface;
    if (g.kind === 'cylinder' && regionOf[triOf(twin[e])] === wall) {
      let q = along(p, dir, s);
      const d = sub(q, g.o), foot = along(g.o, g.a, dot(d, g.a)), r = sub(q, foot);
      q = along(foot, r, g.r / len(r));
      for (let i = 0; i < 20; i++) {
        const now = spot(q), next = spot(along(q, g.a, 1e-4));
        if (!now || !next) return null;
        here = now;
        if (Math.abs(now.depth - want) < 1e-9) break;
        const rate = (next.depth - now.depth) / 1e-4;
        if (Math.abs(rate) < 0.2) return null; // The wall runs along the sheet, not through it.
        q = along(q, g.a, (want - now.depth) / rate);
      }
    }
    return { at: here.at, bend: isBend(region) };
  };

  // From the edge on the front down into the walls, to the first mesh edge that crosses the neutral line.
  let first = -1;
  const seen = new Set([triOf(twin[start])]), stack = [...seen];
  while (stack.length && first < 0) {
    const f = stack.pop() as number;
    for (let e = 3 * f; e < 3 * f + 3; e++) {
      if (!deep(tri[e]) && deep(tri[nextEdge(e)])) { first = e; break; }
      const n = triOf(twin[e]);
      if (!seen.has(n) && walls.has(regionOf[n])) { seen.add(n); stack.push(n); }
    }
  }
  if (first < 0) return null;

  const stretches: Pt[][] = [];
  let e = first, last = onEdge(e), kind = '';
  for (let steps = 0; steps < tri.length; steps++) {
    const wall = regionOf[triOf(e)];
    if (!walls.has(wall) || !last) return null;
    // In through this edge, out through the other one that crosses.
    const f = nextEdge(e), g = nextEdge(f), out = deep(tri[f]) !== deep(tri[nextEdge(f)]) ? f : g;
    const now = onEdge(out);
    if (!now) return null;
    const what = `${wall} ${last.bend || now.bend}`;
    if (what === kind) stretches[stretches.length - 1].push(now.at); else stretches.push([last.at, now.at]);
    kind = what;
    last = now;
    e = twin[out];
    if (e === first) return stretches;
  }
  return null;
}

/** How square a wall stands on the flat under it, at one point of its edge: 0 for square, 1 for 45 degrees. */
export function slope(solid: Solid, skin: Skin, e: number): number {
  const flat = skin.solid.regions[solid.regionOf[triOf(e)]].surface, wall = solid.regions[solid.regionOf[triOf(solid.twin[e])]].surface;
  const p = solid.points[solid.tri[e]], n = normalAt(flat, p), w = normalAt(wall, p);
  const s = Math.abs(dot(n, w));
  return s / Math.sqrt(Math.max(1e-12, 1 - s * s));
}

/**
 * Material between the leaning walls and square walls on the neutral line, in mm3; positive when the part has more than the
 * blank. Known from the shape of the walls alone, so the check of the volume can allow for it.
 */
export function leanVolume(solid: Solid, leaning: ReadonlySet<number>, front: Skin, back: Skin, places: Places, t: number, k: number): number {
  const wanted = neutralDepth(front, back, t, k), { points, tri, regions } = solid, N = 4;
  let sum = 0;
  for (const id of leaning) {
    const wall = regions[id].surface;
    for (const tr of regions[id].tris) {
      const c = [tri[3 * tr], tri[3 * tr + 1], tri[3 * tr + 2]], [a, b, d] = c.map((x) => points[x]);
      // The triangle in small ones, their corners put on the wall itself: around a bend neither the place in the plane nor the
      // depth changes evenly along a straight line.
      const at = (i: number, j: number): { at: Pt; depth: number; region: number } | null => {
        let p: V3 = along(along(a, sub(b, a), i / N), sub(d, a), j / N);
        if (wall.kind === 'cylinder') {
          const foot = along(wall.o, wall.a, dot(sub(p, wall.o), wall.a)), r = sub(p, foot);
          p = along(foot, r, wall.r / len(r));
        }
        return places.at(p, places.beside(c[i > N / 2 ? 1 : j > N / 2 ? 2 : 0]));
      };
      const spots = Array.from({ length: N + 1 }, (_, i) => Array.from({ length: N + 1 - i }, (__, j) => at(i, j)));
      for (let i = 0; i < N; i++) for (let j = 0; j < N - i; j++) for (const up of i + j < N - 1 ? [false, true] : [false]) {
        const three = up ? [spots[i + 1][j], spots[i + 1][j + 1], spots[i][j + 1]] : [spots[i][j], spots[i + 1][j], spots[i][j + 1]];
        const [p, q, r] = three;
        if (!p || !q || !r) continue;
        const area = cross2(sub2(q.at, p.at), sub2(r.at, p.at)) / 2, bend = [p, q, r].find((x) => regions[x.region].surface.kind === 'cylinder') ?? p;
        // Seen from above the wall makes the sheet wider from its own depth downwards; the blank ends at the neutral line.
        sum += area * (t * shareBelow([p.depth, q.depth, r.depth], wanted(bend.region)) - (p.depth + q.depth + r.depth) / 3);
      }
    }
  }
  return sum;
}

/** Share of a triangle that lies deeper than the given depth. */
function shareBelow(depths: readonly number[], limit: number): number {
  const [lo, mid, hi] = [...depths].sort((a, b) => a - b);
  if (limit <= lo) return 1;
  if (limit >= hi) return 0;
  return limit < mid ? 1 - (limit - lo) ** 2 / ((mid - lo) * (hi - lo)) : (hi - limit) ** 2 / ((hi - mid) * (hi - lo));
}
