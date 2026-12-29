// What the 3D viewers draw of a part: one triangle mesh with its normals and colours, and the edges of the part.
// Pure (no three.js, no page), so it runs in a worker (partModel.worker.ts) and in tests.
//
// Edges
//   - A STEP file names the triangles of each face of the CAD model. The edges drawn are the borders between those faces.
//     The seam of a cylinder has the same face on both sides and is no edge. Where two faces meet without a corner (a bend
//     running into a flat sheet) the edge is `smooth`, and the viewers draw it lighter.
//   - A mesh file (STL, OBJ, GLB) knows no faces. There an edge is where two triangles meet at more than CREASE.
//   - Every edge is held once, although both faces bring it along.
// Normals
//   - STEP: as the reader delivers them. It averages the triangles of a face, so at the border of a round face they are
//     half a step off. Where two faces meet without a corner both get one direction, that of the flat one if there is one:
//     otherwise a bend has a fine line of other light along each side.
//   - Mesh: averaged over the triangles around a corner that meet at less than CREASE. Averaging all of them, also those of
//     the face around the edge, tilts the light on a flat face towards its corners: star-shaped shadows.
// Lengths are in mm. The part is moved so that the middle of its bounding box is the origin.
import type { StepFace } from '../occt';

export type Rgb = [number, number, number];

export interface RawSolid {
  positions: ArrayLike<number>;
  normals?: ArrayLike<number> | null;
  /** Three corners per triangle; absent: the corners follow each other. */
  indices?: ArrayLike<number> | null;
  /** Triangles of each face of the CAD model; absent for a mesh file. */
  faces?: StepFace[] | null;
  /** Linear RGB, 0 to 1. */
  color?: ArrayLike<number> | null;
}

export interface EdgeSet {
  /** Six numbers per piece: from x, y, z, to x, y, z. */
  positions: Float32Array;
  /** Colour of the face beside each piece (linear), when the part has several colours; three numbers per piece. */
  colors: Float32Array | null;
}

export interface PartModel {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** One colour for the whole part, or one per corner; both null when the file has none. Linear RGB. */
  color: Rgb | null;
  colors: Float32Array | null;
  sharp: EdgeSet;
  smooth: EdgeSet;
  /** Axis that points up in this kind of file: Z in CAD and STL, Y in GLB and OBJ. */
  up: 'y' | 'z';
  size: Rgb;
  radius: number;
  /** Of the closed bodies. A part without any gets the sum of its triangles, which is only close when little is missing. */
  volume: number;
  area: number;
  /** The first `closedIndices` corners belong to bodies without holes in their skin: only those can be shown cut open. */
  closedIndices: number;
}

/** Neutral metal of a part without colours; also used by the viewers for the light on it. */
export const NEUTRAL: Rgb = [0.6, 0.63, 0.66];

const CREASE = Math.cos(Math.PI / 6);
/**
 * Two CAD faces whose normals differ by less than this meet without a corner. Two arcs that run into each other differ by
 * a whole step of the round face, up to 6.7 degrees (viewerQuality in src/lib/occt.ts).
 */
const TANGENT = Math.cos((7.5 * Math.PI) / 180);
/** Share of open edges up to which a body still counts as closed: a scan with one bad triangle can be cut open. */
const OPEN_SHARE = 0.002;

// ---- files that hold plain triangles --------------------------------------------------------------------------------

/** STL, binary or text. Nine numbers per triangle. */
export function parseStl(buffer: ArrayBuffer): Float32Array {
  const view = new DataView(buffer);
  const count = buffer.byteLength >= 84 ? view.getUint32(80, true) : 0;
  // Many binary files also begin with the word "solid", so the length decides.
  if (count > 0 && 84 + count * 50 <= buffer.byteLength) {
    const out = new Float32Array(count * 9);
    for (let t = 0, o = 0; t < count; t++) {
      for (let i = 0; i < 9; i++) out[o++] = view.getFloat32(84 + t * 50 + 12 + i * 4, true);
    }
    return out;
  }
  const out: number[] = [];
  const text = new TextDecoder().decode(buffer);
  for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) out.push(+m[1], +m[2], +m[3]);
  return Float32Array.from(out.slice(0, out.length - (out.length % 9)));
}

/** OBJ: corners and faces. Materials live in a second file nobody uploads, so they are left out. */
export function parseObj(text: string): RawSolid {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const line of text.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === 'v') positions.push(+parts[1], +parts[2], +parts[3]);
    else if (parts[0] === 'f') {
      const corners = parts.slice(1).map((p) => { const i = parseInt(p, 10); return i < 0 ? positions.length / 3 + i : i - 1; });
      for (let i = 2; i < corners.length; i++) indices.push(corners[0], corners[i - 1], corners[i]);
    }
  }
  return { positions, indices };
}

// ---- corners that are the same point --------------------------------------------------------------------------------

/** Number of the point each corner lies on; corners closer than `tol` are one point. */
function weld(p: ArrayLike<number>, tol: number): { id: Uint32Array; points: number } {
  const n = p.length / 3;
  const cell = tol * 8;
  let bits = 8;
  while (1 << bits < n * 2) bits++;
  const mask = (1 << bits) - 1;
  const head = new Int32Array(mask + 1).fill(-1);
  const next = new Int32Array(n);
  const first = new Uint32Array(n); // corner that founded a point
  const id = new Uint32Array(n);
  const slot = (x: number, y: number, z: number) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
  let points = 0;
  const near = tol / cell;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    const fx = x / cell - cx, fy = y / cell - cy, fz = z / cell - cz;
    // A point close to the wall of its cell may have been put into the next one.
    const dx = fx < near ? -1 : fx > 1 - near ? 1 : 0;
    const dy = fy < near ? -1 : fy > 1 - near ? 1 : 0;
    const dz = fz < near ? -1 : fz > 1 - near ? 1 : 0;
    let found = -1;
    for (let k = 0; k < 8 && found < 0; k++) {
      if ((k & 1 && !dx) || (k & 2 && !dy) || (k & 4 && !dz)) continue;
      for (let q = head[slot(cx + (k & 1 ? dx : 0), cy + (k & 2 ? dy : 0), cz + (k & 4 ? dz : 0))]; q >= 0; q = next[q]) {
        const c = first[q] * 3;
        if (Math.abs(p[c] - x) <= tol && Math.abs(p[c + 1] - y) <= tol && Math.abs(p[c + 2] - z) <= tol) { found = q; break; }
      }
    }
    if (found < 0) {
      found = points++;
      first[found] = i;
      const s = slot(cx, cy, cz);
      next[found] = head[s];
      head[s] = found;
    }
    id[i] = found;
  }
  return { id, points };
}

// ---- one body -------------------------------------------------------------------------------------------------------

/** Numbers collected without knowing how many there will be. */
class Floats {
  data = new Float32Array(3072);
  length = 0;
  push3(x: number, y: number, z: number): void {
    if (this.length + 3 > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    this.data[this.length++] = x;
    this.data[this.length++] = y;
    this.data[this.length++] = z;
  }
  done(): Float32Array { return this.data.slice(0, this.length); }
}

interface Out {
  positions: Floats; normals: Floats; colors: Floats;
  sharp: Floats; sharpColors: Floats; smooth: Floats; smoothColors: Floats;
}

/** Adds one body to `out`. Returns its corners per triangle and whether its skin is closed. */
function addSolid(solid: RawSolid, centre: Rgb, tol: number, out: Out): { indices: Uint32Array; closed: boolean } {
  const p = solid.positions;
  const corners = solid.indices ? solid.indices.length : p.length / 3;
  const tris = Math.floor(corners / 3);
  const at = (corner: number) => (solid.indices ? solid.indices[corner] : corner);
  const { id, points } = weld(p, tol);

  // Which CAD face a triangle belongs to (-1: the file knows none) and its colour.
  const cad = Boolean(solid.faces?.length && solid.normals);
  const faceOf = new Int32Array(tris).fill(-1);
  if (cad) solid.faces!.forEach((f, i) => { for (let t = f.first; t <= f.last && t < tris; t++) faceOf[t] = i; });
  const colorOf = (t: number): ArrayLike<number> => (faceOf[t] >= 0 ? solid.faces![faceOf[t]].color : null) ?? solid.color ?? NEUTRAL;

  // Direction of each triangle, twice its area, and whether it is a sliver whose direction means nothing.
  const dir = new Float64Array(tris * 3);
  const area = new Float64Array(tris);
  const sliver = new Uint8Array(tris);
  for (let t = 0; t < tris; t++) {
    const a = at(t * 3) * 3, b = at(t * 3 + 1) * 3, c = at(t * 3 + 2) * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z);
    const longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz));
    area[t] = l;
    if (l <= longest * tol * 8) sliver[t] = 1;
    if (l > 0) { dir[t * 3] = x / l; dir[t * 3 + 1] = y / l; dir[t * 3 + 2] = z / l; }
  }

  // Edges: all sides of triangles between the same two points form one chain. Side s runs from corner s to the next one.
  const sides = tris * 3;
  const after = (s: number) => (s % 3 === 2 ? s - 2 : s + 1);
  let bits = 8;
  while (1 << bits < sides) bits++;
  const mask = (1 << bits) - 1;
  const head = new Int32Array(mask + 1).fill(-1);
  const chain = new Int32Array(sides).fill(-1); // next edge in the same slot (first sides only)
  const twin = new Int32Array(sides).fill(-1); // next side of the same edge
  const low = (s: number) => Math.min(id[at(s)], id[at(after(s))]);
  const high = (s: number) => Math.max(id[at(s)], id[at(after(s))]);
  for (let s = 0; s < sides; s++) {
    const lo = low(s), hi = high(s);
    if (lo === hi) continue;
    const h = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) & mask;
    let e = head[h];
    while (e >= 0 && (low(e) !== lo || high(e) !== hi)) e = chain[e];
    if (e < 0) { chain[s] = head[h]; head[h] = s; } else { twin[s] = twin[e]; twin[e] = s; }
  }
  const firstSides = function* () { for (let h = 0; h <= mask; h++) for (let e = head[h]; e >= 0; e = chain[e]) yield e; };

  // A sliver takes the direction of its neighbour across its longest side, so a real edge that runs along one is found on
  // its other side, and an invisible one is not drawn.
  if (sliver.includes(1)) {
    const other = (s: number): number => {
      let e = head[(Math.imul(low(s), 73856093) ^ Math.imul(high(s), 19349663)) & mask];
      while (e >= 0 && (low(e) !== low(s) || high(e) !== high(s))) e = chain[e];
      for (; e >= 0; e = twin[e]) if (e !== s) return Math.floor(e / 3);
      return -1;
    };
    const length = (s: number) => { const a = at(s) * 3, b = at(after(s)) * 3; return Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]); };
    for (let pass = 0; pass < 4; pass++) {
      for (let t = 0; t < tris; t++) {
        if (sliver[t] !== 1) continue;
        const s = [t * 3, t * 3 + 1, t * 3 + 2].reduce((a, b) => (length(b) > length(a) ? b : a));
        const o = low(s) === high(s) ? -1 : other(s);
        if (o < 0 || sliver[o] === 1) continue;
        dir.copyWithin(t * 3, o * 3, o * 3 + 3);
        sliver[t] = 2;
      }
    }
  }

  const n = solid.normals;
  const sameNormal = (a: number, b: number) => {
    const i = at(a) * 3, j = at(b) * 3;
    return n![i] * n![j] + n![i + 1] * n![j + 1] + n![i + 2] * n![j + 2] >= TANGENT;
  };
  const sameDirection = (t: number, u: number) => dir[t * 3] * dir[u * 3] + dir[t * 3 + 1] * dir[u * 3 + 1] + dir[t * 3 + 2] * dir[u * 3 + 2] >= CREASE;

  // The normals as drawn, and which CAD faces are flat.
  const drawn = cad ? Float64Array.from(n!) : null;
  const flat = new Uint8Array(cad ? solid.faces!.length : 0).fill(1);
  if (cad) {
    const from = new Int32Array(flat.length).fill(-1);
    for (let t = 0; t < tris; t++) {
      const f = faceOf[t];
      if (f < 0 || sliver[t]) continue;
      if (from[f] < 0) from[f] = t;
      else if (dir[t * 3] * dir[from[f] * 3] + dir[t * 3 + 1] * dir[from[f] * 3 + 1] + dir[t * 3 + 2] * dir[from[f] * 3 + 2] < 0.999999) flat[f] = 0;
    }
  }
  /** Gives two corners at the same point one direction. Two flat faces keep theirs. */
  const join = (a: number, b: number) => {
    const i = at(a) * 3, j = at(b) * 3, fa = flat[faceOf[Math.floor(a / 3)]], fb = flat[faceOf[Math.floor(b / 3)]];
    if (i === j || (fa && fb)) return;
    const v = [0, 1, 2].map((k) => (fa === fb ? n![i + k] + n![j + k] : fa ? n![i + k] : n![j + k]));
    const l = Math.hypot(v[0], v[1], v[2]);
    for (let k = 0; k < 3; k++) drawn![i + k] = drawn![j + k] = v[k] / l;
  };

  let edges = 0, open = 0;
  for (const e of firstSides()) {
    edges++;
    let count = 0, balance = 0, partner = -1;
    const start = id[at(e)];
    for (let s = e; s >= 0; s = twin[s]) {
      count++;
      balance += id[at(s)] === start ? 1 : -1;
      if (s !== e && (partner < 0 || faceOf[Math.floor(partner / 3)] === faceOf[Math.floor(e / 3)])) partner = s;
    }
    if (balance !== 0) open++;
    const t = Math.floor(e / 3);
    let smooth = false;
    if (count > 1) {
      const u = Math.floor(partner / 3);
      if (cad) {
        const turned = id[at(partner)] !== start;
        const [first, second] = turned ? [after(partner), partner] : [partner, after(partner)];
        smooth = count === 2 && sameNormal(e, first) && sameNormal(after(e), second);
        if (smooth) { join(e, first); join(after(e), second); }
        if (faceOf[t] === faceOf[u]) continue; // inside a face, or the seam of a cylinder
      } else if (count === 2 && sameDirection(t, u)) continue;
    }
    const a = at(e) * 3, b = at(after(e)) * 3;
    const line = smooth ? out.smooth : out.sharp;
    line.push3(p[a] - centre[0], p[a + 1] - centre[1], p[a + 2] - centre[2]);
    line.push3(p[b] - centre[0], p[b + 1] - centre[1], p[b + 2] - centre[2]);
    const c = colorOf(t);
    (smooth ? out.smoothColors : out.sharpColors).push3(c[0], c[1], c[2]);
  }

  // Corners. `made` is the corner as drawn; a point has one per normal (and per face, for the colours).
  const indices = new Uint32Array(tris * 3);
  const add = (corner: number, x: number, y: number, z: number, t: number) => {
    const i = at(corner) * 3, c = colorOf(t);
    out.positions.push3(p[i] - centre[0], p[i + 1] - centre[1], p[i + 2] - centre[2]);
    out.normals.push3(x, y, z);
    out.colors.push3(c[0], c[1], c[2]);
    return out.positions.length / 3 - 1;
  };
  if (cad) {
    const made = new Int32Array(p.length / 3).fill(-1);
    for (let s = 0; s < sides; s++) {
      const t = Math.floor(s / 3), i = at(s);
      const x = drawn![i * 3], y = drawn![i * 3 + 1], z = drawn![i * 3 + 2];
      // At the tip of a cone or in a damaged face the reader's normal can point inwards: then the triangle decides.
      if (!sliver[t] && x * dir[t * 3] + y * dir[t * 3 + 1] + z * dir[t * 3 + 2] <= 0) { indices[s] = add(s, dir[t * 3], dir[t * 3 + 1], dir[t * 3 + 2], t); continue; }
      if (made[i] < 0) made[i] = add(s, x, y, z, t);
      indices[s] = made[i];
    }
  } else {
    // Triangles around each point, then for each of them the average over those that turn away less than CREASE.
    const from = new Uint32Array(points + 1);
    for (let s = 0; s < sides; s++) from[id[at(s)] + 1]++;
    for (let i = 0; i < points; i++) from[i + 1] += from[i];
    const around = new Uint32Array(sides);
    const fill = from.slice();
    for (let s = 0; s < sides; s++) around[fill[id[at(s)]]++] = s;
    const angle = (s: number) => {
      const o = at(s) * 3, a = at(after(s)) * 3, b = at(after(after(s))) * 3;
      const ux = p[a] - p[o], uy = p[a + 1] - p[o + 1], uz = p[a + 2] - p[o + 2];
      const vx = p[b] - p[o], vy = p[b + 1] - p[o + 1], vz = p[b + 2] - p[o + 2];
      return Math.atan2(area[Math.floor(s / 3)], ux * vx + uy * vy + uz * vz);
    };
    for (let i = 0; i < points; i++) {
      const made: number[] = [];
      const many = from[i + 1] - from[i] > 2000; // the hub of a huge fan: each triangle for itself, to stay fast
      const weight = many ? null : Array.from(around.subarray(from[i], from[i + 1]), angle);
      for (let a = from[i]; a < from[i + 1]; a++) {
        const s = around[a], t = Math.floor(s / 3);
        let x = dir[t * 3], y = dir[t * 3 + 1], z = dir[t * 3 + 2];
        if (weight) {
          let sx = 0, sy = 0, sz = 0;
          for (let b = from[i]; b < from[i + 1]; b++) {
            const u = Math.floor(around[b] / 3), w = weight[b - from[i]];
            if (sameDirection(t, u)) { sx += dir[u * 3] * w; sy += dir[u * 3 + 1] * w; sz += dir[u * 3 + 2] * w; }
          }
          const l = Math.hypot(sx, sy, sz);
          if (l > 1e-9) { x = sx / l; y = sy / l; z = sz / l; }
        }
        const normals = out.normals.data;
        let v = made.find((m) => normals[m * 3] * x + normals[m * 3 + 1] * y + normals[m * 3 + 2] * z > 0.99999);
        if (v === undefined) { v = add(s, x, y, z, t); made.push(v); }
        indices[s] = v;
      }
    }
  }
  return { indices, closed: edges > 0 && open <= edges * OPEN_SHARE };
}

// ---- the part -------------------------------------------------------------------------------------------------------

/** One colour when all are the same, else the list. */
function sameEverywhere(colors: Float32Array): Rgb | null {
  for (let i = 3; i < colors.length; i++) if (Math.abs(colors[i] - colors[i % 3]) > 1e-4) return null;
  return [colors[0], colors[1], colors[2]];
}

/** Throws when there is nothing to show. `scale`: length of one unit of the file in mm. */
export function buildPart(solids: RawSolid[], up: 'y' | 'z', scale = 1): PartModel {
  const bodies = solids.filter((s) => (s.indices ? s.indices.length : s.positions.length / 3) >= 3)
    .map((s) => (scale === 1 ? s : { ...s, positions: Float64Array.from(s.positions, (v) => v * scale) }));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions: p, indices } of bodies) {
    for (let k = 0, n = indices ? indices.length : p.length / 3; k < n; k++) {
      const i = (indices ? indices[k] : k) * 3;
      for (let a = 0; a < 3; a++) { const v = p[i + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
    }
  }
  const size: Rgb = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  const diagonal = Math.hypot(...size);
  if (!(diagonal > 0) || !Number.isFinite(diagonal)) throw new Error('no geometry'); // i18n-ignore (logged, not shown)
  const centre: Rgb = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const farthest = Math.max(...lo.map(Math.abs), ...hi.map(Math.abs));
  // STL holds single precision: far from the origin its corners are coarser than the part is small.
  const tol = Math.max(diagonal * 1e-6, farthest * 2.5e-7);

  const out: Out = { positions: new Floats(), normals: new Floats(), colors: new Floats(), sharp: new Floats(), sharpColors: new Floats(), smooth: new Floats(), smoothColors: new Floats() };
  const done = bodies.map((s) => addSolid(s, centre, tol, out));
  const ordered = [...done.filter((d) => d.closed), ...done.filter((d) => !d.closed)];
  const indices = new Uint32Array(done.reduce((s, d) => s + d.indices.length, 0));
  let o = 0;
  for (const d of ordered) { indices.set(d.indices, o); o += d.indices.length; }

  const positions = out.positions.done();
  const closedIndices = done.reduce((s, d) => s + (d.closed ? d.indices.length : 0), 0);
  let volume = 0, area = 0, radius = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const ux = positions[b] - ax, uy = positions[b + 1] - ay, uz = positions[b + 2] - az;
    const vx = positions[c] - ax, vy = positions[c + 1] - ay, vz = positions[c + 2] - az;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    if (i < closedIndices || closedIndices === 0) volume += (ax * x + ay * y + az * z) / 6;
    area += Math.hypot(x, y, z) / 2;
  }
  for (let i = 0; i < positions.length; i += 3) radius = Math.max(radius, Math.hypot(positions[i], positions[i + 1], positions[i + 2]));

  const colored = bodies.some((s) => s.color || s.faces?.some((f) => f.color));
  const all = colored ? out.colors.done() : null;
  const color = all && sameEverywhere(all);
  const several = Boolean(all && !color);
  const edge = (positions: Floats, colors: Floats): EdgeSet => ({ positions: positions.done(), colors: several ? colors.done() : null });
  return {
    positions, normals: out.normals.done(), indices, color, colors: several ? all : null,
    sharp: edge(out.sharp, out.sharpColors), smooth: edge(out.smooth, out.smoothColors),
    up, size, radius, volume: Math.abs(volume), area,
    closedIndices,
  };
}

export type BuildJob =
  | { kind: 'solids'; solids: RawSolid[]; up: 'y' | 'z'; scale?: number }
  | { kind: 'stl'; buffer: ArrayBuffer }
  | { kind: 'obj'; buffer: ArrayBuffer };

export function runJob(job: BuildJob): PartModel {
  if (job.kind === 'stl') return buildPart([{ positions: parseStl(job.buffer) }], 'z');
  if (job.kind === 'obj') return buildPart([parseObj(new TextDecoder().decode(job.buffer))], 'y');
  return buildPart(job.solids, job.up, job.scale);
}

// ---- questions the viewers ask ----------------------------------------------------------------------------------------

/** Distance along a ray to the first triangle it meets, or null. `keep`: parts of the space that are shown (section view). */
export function pick(m: PartModel, from: Rgb, dir: Rgb, keep: (x: number, y: number, z: number) => boolean = () => true): number | null {
  const p = m.positions, ix = m.indices;
  let best = Infinity;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const qx = dir[1] * vz - dir[2] * vy, qy = dir[2] * vx - dir[0] * vz, qz = dir[0] * vy - dir[1] * vx;
    const det = ux * qx + uy * qy + uz * qz;
    if (det > -1e-14 && det < 1e-14) continue;
    const sx = from[0] - p[a], sy = from[1] - p[a + 1], sz = from[2] - p[a + 2];
    const u = (sx * qx + sy * qy + sz * qz) / det;
    if (u < 0 || u > 1) continue;
    const rx = sy * uz - sz * uy, ry = sz * ux - sx * uz, rz = sx * uy - sy * ux;
    const v = (dir[0] * rx + dir[1] * ry + dir[2] * rz) / det;
    if (v < 0 || u + v > 1) continue;
    const d = (vx * rx + vy * ry + vz * rz) / det;
    if (d > 0 && d < best && keep(from[0] + dir[0] * d, from[1] + dir[1] * d, from[2] + dir[2] * d)) best = d;
  }
  return best === Infinity ? null : best;
}

/** Outline of the cut at `at` on axis 0, 1 or 2: six numbers per piece. */
export function cutLines(m: PartModel, axis: 0 | 1 | 2, at: number): Float32Array {
  const p = m.positions, ix = m.indices;
  const out = new Floats();
  for (let i = 0; i < ix.length; i += 3) {
    const d0 = p[ix[i] * 3 + axis] - at, d1 = p[ix[i + 1] * 3 + axis] - at, d2 = p[ix[i + 2] * 3 + axis] - at;
    if ((d0 >= 0 && d1 >= 0 && d2 >= 0) || (d0 < 0 && d1 < 0 && d2 < 0)) continue;
    const d = [d0, d1, d2];
    for (let k = 0; k < 3; k++) {
      const l = (k + 1) % 3;
      if (d[k] >= 0 === d[l] >= 0) continue;
      const a = ix[i + k] * 3, b = ix[i + l] * 3, f = d[k] / (d[k] - d[l]);
      out.push3(p[a] + (p[b] - p[a]) * f, p[a + 1] + (p[b + 1] - p[a + 1]) * f, p[a + 2] + (p[b + 2] - p[a + 2]) * f);
    }
  }
  return out.done();
}
