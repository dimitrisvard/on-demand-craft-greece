// From loose triangles to a body: corners joined, neighbours known, the faces recognised and split faces put together.
//
// A "region" is what a person would call one face: a flat, a bend, the wall of a hole. The CAD file often holds it in
// several pieces. The triangles are kept as they are; every later step works on regions and on the edges between them.

import { between, distanceTo, isExact, recognise, sameSurface, type Facet, type Surface, type Touch } from './surfaces';
import { dot, len, mul, sub, unit, type V3 } from './vec';
import type { SolidMesh } from './types';

export interface Region {
  id: number;
  surface: Surface;
  /** Triangle numbers. */
  tris: number[];
  /** Corner numbers, each once. */
  corners: number[];
  area: number;
  /** Box around it in space. */
  lo: V3;
  hi: V3;
}

export interface Solid {
  points: V3[];
  /** Three corner numbers per triangle, turning left seen from outside. */
  tri: Uint32Array;
  /** Edge e runs from tri[e] to the next corner of the same triangle; twin[e] is the same edge in the neighbour. */
  twin: Int32Array;
  regions: Region[];
  regionOf: Int32Array;
  /** The edges with another region on their far side. */
  borders: number[];
  volume: number;
}

export type SolidProblem = 'empty' | 'open' | 'touching';

/** The corner at the end of an edge. */
export const nextEdge = (e: number): number => (e % 3 === 2 ? e - 2 : e + 1);
export const triOf = (e: number): number => (e / 3) | 0;

const WELD = 2e-5;

/** Joins equal corners. Neighbouring faces repeat the corners of their common edge with the same numbers. */
function weld(mesh: SolidMesh, tolerance: number): { points: V3[]; of: Int32Array } {
  const pos = mesh.positions, n = Math.floor(pos.length / 3), cell = tolerance * 100;
  const mask = (1 << Math.max(8, Math.ceil(Math.log2(n + 1)) + 1)) - 1;
  const head = new Int32Array(mask + 1).fill(-1), next = new Int32Array(n);
  const points: V3[] = [], of = new Int32Array(n);
  const slot = (x: number, y: number, z: number): number => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
  // A corner close to the wall of its cell may have its double behind that wall.
  const step = (v: number, c: number): number => { const rest = v - c * cell; return rest < tolerance ? -1 : rest > cell - tolerance ? 1 : 0; };
  for (let i = 0; i < n; i++) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    const sx = step(x, cx), sy = step(y, cy), sz = step(z, cz);
    let found = -1;
    for (let m = 0; m < 8 && found < 0; m++) {
      if ((m & 1 && !sx) || (m & 2 && !sy) || (m & 4 && !sz)) continue;
      for (let k = head[slot(m & 1 ? cx + sx : cx, m & 2 ? cy + sy : cy, m & 4 ? cz + sz : cz)]; k >= 0; k = next[k]) {
        const q = points[k];
        if (Math.abs(q[0] - x) <= tolerance && Math.abs(q[1] - y) <= tolerance && Math.abs(q[2] - z) <= tolerance) { found = k; break; }
      }
    }
    if (found < 0) {
      found = points.length;
      points.push([x, y, z]);
      const s = slot(cx, cy, cz);
      next[found] = head[s];
      head[s] = found;
    }
    of[i] = found;
  }
  return { points, of };
}

/** Joined corners and matched edges, or the reason why the triangles do not close. */
function close(mesh: SolidMesh, tolerance: number): { points: V3[]; tri: Uint32Array; twin: Int32Array; face: Int32Array } | SolidProblem {
  const { points, of } = weld(mesh, tolerance);
  const count = Math.floor(mesh.indices.length / 3);
  const faceOf = new Int32Array(count).fill(-1);
  mesh.faces.forEach((f, i) => { for (let t = Math.max(0, f.first); t <= f.last && t < count; t++) faceOf[t] = i; });
  const corners = new Uint32Array(count * 3), owner = new Int32Array(count);
  let kept = 0;
  for (let t = 0; t < count; t++) {
    const a = of[mesh.indices[3 * t]], b = of[mesh.indices[3 * t + 1]], c = of[mesh.indices[3 * t + 2]];
    if (a === b || b === c || c === a || a === undefined || b === undefined || c === undefined) continue;
    corners[3 * kept] = a; corners[3 * kept + 1] = b; corners[3 * kept + 2] = c;
    owner[kept++] = faceOf[t];
  }
  if (kept === 0) return 'empty';
  const tri = corners.slice(0, 3 * kept), face = owner.slice(0, kept);

  // The edges that leave each corner, as a chain; most corners have about six. A corner with many (the middle of a disc)
  // gets its edges into a table as well, or a chain would be walked thousands of times.
  const LONG = 32, table = new Map<number, number>(), key = (from: number, to: number): number => from * points.length + to;
  const first = new Int32Array(points.length).fill(-1), after = new Int32Array(tri.length), out = new Int32Array(points.length), twin = new Int32Array(tri.length);
  const edge = (from: number, to: number): number => {
    if (out[from] > LONG) return table.get(key(from, to)) ?? -1;
    let e = first[from];
    while (e >= 0 && tri[nextEdge(e)] !== to) e = after[e];
    return e;
  };
  for (let e = 0; e < tri.length; e++) {
    const from = tri[e];
    if (edge(from, tri[nextEdge(e)]) >= 0) return 'touching';
    after[e] = first[from];
    first[from] = e;
    out[from]++;
    if (out[from] === LONG + 1) for (let o = e; o >= 0; o = after[o]) table.set(key(from, tri[nextEdge(o)]), o);
    else if (out[from] > LONG) table.set(key(from, tri[nextEdge(e)]), e);
  }
  for (let e = 0; e < tri.length; e++) {
    const other = edge(tri[nextEdge(e)], tri[e]);
    if (other < 0) return 'open';
    twin[e] = other;
  }
  return { points, tri, twin, face };
}

export function buildSolid(mesh: SolidMesh): Solid | SolidProblem {
  let made = close(mesh, WELD);
  // Files with rounded numbers: the same corner differs by some micrometres between two faces.
  if (made === 'open') made = close(mesh, 1e-3);
  if (typeof made === 'string') return made;
  const { points, twin, face } = made;
  const { tri } = made;

  let volume = 0;
  for (let t = 0; t < face.length; t++) {
    const a = points[tri[3 * t]], b = points[tri[3 * t + 1]], c = points[tri[3 * t + 2]];
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  const turn = volume < 0 ? -1 : 1; // Turned inside out as a whole: the edges still match, only the outside is the other side.
  if (!(Math.abs(volume) > 1e-9)) return 'empty';

  // Written out, here and below: this runs for every triangle of the part.
  const normals = new Float64Array(tri.length);
  for (let t = 0; t < face.length; t++) {
    const a = points[tri[3 * t]], b = points[tri[3 * t + 1]], c = points[tri[3 * t + 2]], h = turn / 2;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    normals[3 * t] = (uy * vz - uz * vy) * h; normals[3 * t + 1] = (uz * vx - ux * vz) * h; normals[3 * t + 2] = (ux * vy - uy * vx) * h;
  }
  const facet = (t: number): Facet => {
    const a = points[tri[3 * t]], b = points[tri[3 * t + 1]], c = points[tri[3 * t + 2]];
    return { c: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], an: [normals[3 * t], normals[3 * t + 1], normals[3 * t + 2]] };
  };

  // One group of triangles per face of the CAD model; triangles without a face each stand alone.
  const groups = new Map<number, number[]>();
  face.forEach((f, t) => {
    const key = f >= 0 ? f : -1 - t;
    const g = groups.get(key);
    if (g) g.push(t); else groups.set(key, [t]);
  });
  const stamp = new Int32Array(points.length);
  let round = 0;
  const cornersOf = (tris: readonly number[]): number[] => {
    const list: number[] = [];
    round++;
    for (const t of tris) for (let e = 3 * t; e < 3 * t + 3; e++) if (stamp[tri[e]] !== round) { stamp[tri[e]] = round; list.push(tri[e]); }
    return list;
  };
  interface Piece { tris: number[]; corners: number[]; area: number; sum: V3; surface: Surface }
  const pieces: Piece[] = [];
  const hints: V3[] = [];
  const addHint = (v: V3): void => { if (hints.length < 12 && !hints.some((h) => Math.abs(dot(h, v)) > 1 - 1e-9)) hints.push(v); };
  for (const tris of groups.values()) {
    let area = 0, x = 0, y = 0, z = 0;
    for (const t of tris) {
      const nx = normals[3 * t], ny = normals[3 * t + 1], nz = normals[3 * t + 2];
      x += nx; y += ny; z += nz;
      area += Math.sqrt(nx * nx + ny * ny + nz * nz);
    }
    pieces.push({ tris, corners: cornersOf(tris), area, sum: [x, y, z], surface: { kind: 'other' } });
  }
  pieces.sort((a, b) => b.area - a.area);
  for (const p of pieces) {
    p.surface = recognise(p.corners.map((c) => points[c]), p.sum, p.area, () => p.tris.map(facet), hints);
    if (p.surface.kind === 'plane') addHint(p.surface.n);
  }

  const pieceOf = new Int32Array(face.length);
  pieces.forEach((p, i) => { for (const t of p.tris) pieceOf[t] = i; });
  // A bend whose ends were only approximated is worked out anew from the two flats it touches.
  for (const [i, p] of pieces.entries()) {
    if (p.surface.kind === 'plane' || p.surface.kind === 'cone') continue;
    const at = p.corners.map((c) => points[c]);
    if (isExact(p.surface, at)) continue;
    const touches = new Map<number, Touch>();
    for (const t of p.tris) for (let e = 3 * t; e < 3 * t + 3; e++) {
      const o = pieceOf[triOf(twin[e])], s = pieces[o].surface;
      if (o === i || s.kind !== 'plane') continue;
      const a = points[tri[e]], b = points[tri[nextEdge(e)]], n = unit(facet(t).an);
      if (dot(n, s.n) < 0.95 || len(sub(b, a)) < 1e-3) continue;
      const old = touches.get(o);
      if (!old || len(sub(b, a)) > len(old.along)) touches.set(o, { p: a, along: sub(b, a), n: s.n });
    }
    const lines = [...touches.values()].map((l) => ({ ...l, along: unit(l.along) }));
    for (let a = 0; a < lines.length; a++) for (let b = 0; b < a; b++) {
      const found = between(lines[a], lines[b], at);
      if (found) p.surface = found;
    }
  }

  // Put split faces together: neighbours on the same surface, and slivers that lie on the surface of their neighbour.
  const root = pieces.map((_, i) => i);
  const find = (i: number): number => { while (root[i] !== i) { root[i] = root[root[i]]; i = root[i]; } return i; };
  const tried = new Set<number>();
  for (let e = 0; e < tri.length; e++) {
    let a = find(pieceOf[triOf(e)]), b = find(pieceOf[triOf(twin[e])]);
    if (a === b) continue;
    if (a > b) [a, b] = [b, a]; // a is the larger one
    const key = a * pieces.length + b;
    if (tried.has(key)) continue;
    tried.add(key);
    const sa = pieces[a].surface, sb = pieces[b].surface;
    // Same kind: rounded numbers in the file count as equal. Another kind: a sliver too narrow to show its own shape. Its
    // corners alone say nothing then: those of the flat side of a D-shaped hole, or of a hexagon, lie on a circle as well.
    const like = sa.kind === sb.kind, on = like ? 5e-4 : 2e-5;
    const middles = (t: number): boolean => [0, 1, 2].every((i) => {
      const p = points[tri[3 * t + i]], q = points[tri[3 * t + ((i + 1) % 3)]];
      return Math.abs(distanceTo(sa, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2])) < 1e-3;
    });
    const lies = (): boolean => sa.kind !== 'other' && pieces[b].corners.every((c) => Math.abs(distanceTo(sa, points[c])) < on)
      && pieces[b].tris.every((t) => facesSame(sa, facet(t)) && (like || middles(t)));
    if (sameSurface(sa, sb) || lies()) root[b] = a;
  }

  const regions: Region[] = [];
  const regionOf = new Int32Array(face.length);
  const idOf = new Map<number, number>();
  pieces.forEach((p, i) => {
    const r = find(i);
    let id = idOf.get(r);
    if (id === undefined) {
      id = regions.length;
      idOf.set(r, id);
      regions.push({ id, surface: pieces[r].surface, tris: [], corners: [], area: 0, lo: [0, 0, 0], hi: [0, 0, 0] });
    }
    regions[id].area += p.area;
    for (const t of p.tris) { regions[id].tris.push(t); regionOf[t] = id; }
  });
  for (const r of regions) {
    r.corners = cornersOf(r.tris);
    const at = (i: 0 | 1 | 2, pick: (a: number, b: number) => number): number => { let m = points[r.corners[0]][i]; for (const c of r.corners) m = pick(m, points[c][i]); return m; };
    r.lo = [at(0, Math.min), at(1, Math.min), at(2, Math.min)];
    r.hi = [at(0, Math.max), at(1, Math.max), at(2, Math.max)];
  }

  if (turn < 0) turnAround(tri, twin);
  const borders: number[] = [];
  for (let e = 0; e < tri.length; e++) if (regionOf[triOf(e)] !== regionOf[triOf(twin[e])]) borders.push(e);
  return { points, tri, twin, regions, regionOf, borders, volume: Math.abs(volume) };
}

/** The normal of the triangle fits the surface (within the step between two triangles of a round face). */
function facesSame(s: Surface, f: Facet): boolean {
  const n = unit(f.an);
  if (s.kind === 'plane') return dot(s.n, n) > 0.9999 || len(f.an) < 1e-6;
  if (s.kind === 'cylinder') {
    const d = sub(f.c, s.o);
    const r = unit(sub(d, mul(s.a, dot(d, s.a))));
    return dot(r, n) * s.out > 0.9;
  }
  return false;
}

/** Swaps two corners of every triangle; the edge numbers move with them. */
function turnAround(tri: Uint32Array, twin: Int32Array): void {
  // Edge 0 (a-b), 1 (b-c), 2 (c-a) of a, b, c become 1, 0, 2 of c, b, a.
  const moved = (e: number): number => (e % 3 === 0 ? e + 1 : e % 3 === 1 ? e - 1 : e);
  const old = Int32Array.from(twin);
  for (let e = 0; e < twin.length; e++) twin[moved(e)] = moved(old[e]);
  for (let t = 0; t < tri.length; t += 3) { const a = tri[t]; tri[t] = tri[t + 2]; tri[t + 2] = a; }
}
