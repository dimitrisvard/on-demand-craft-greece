// Meshes made in code, for tests that need no STEP file: speed, damaged input, odd shapes.
import type { SolidMesh } from '../../src/unfold';

type P = readonly [number, number, number];

/** A mesh from polygons; every group of polygons is one CAD face. Polygons are convex and turn left seen from outside. */
export function meshOf(name: string, faces: readonly (readonly (readonly P[])[])[]): SolidMesh {
  const positions: number[] = [], indices: number[] = [], ranges: { first: number; last: number }[] = [];
  for (const polygons of faces) {
    const first = indices.length / 3;
    for (const p of polygons) {
      const start = positions.length / 3;
      for (const c of p) positions.push(...c);
      for (let i = 1; i + 1 < p.length; i++) indices.push(start, start + i, start + i + 1);
    }
    ranges.push({ first, last: indices.length / 3 - 1 });
  }
  return { name, positions: Float64Array.from(positions), normals: null, indices: Uint32Array.from(indices), faces: ranges };
}

export const box = (x: number, y: number, z: number, name = 'box'): SolidMesh => {
  const c = (i: number, j: number, k: number): P => [i * x, j * y, k * z];
  return meshOf(name, [
    [[c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)]], [[c(0, 0, 0), c(0, 1, 0), c(1, 1, 0), c(1, 0, 0)]],
    [[c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1)]], [[c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1)]],
    [[c(1, 1, 0), c(0, 1, 0), c(0, 1, 1), c(1, 1, 1)]], [[c(0, 1, 0), c(0, 0, 0), c(0, 0, 1), c(0, 1, 1)]],
  ]);
};

/** A plate of nx by ny squares of 10 mm, each with a round hole of 6 mm: nx * ny + 6 faces. */
export function perforated(nx: number, ny: number, thickness = 2, corners = 24): SolidMesh {
  const top: P[][] = [], bottom: P[][] = [], holes: P[][][] = [], sides: P[][][] = [[], [], [], []];
  const n = corners - (corners % 8);
  // Point i of n on the edge of the square around 0,0 and on the circle inside it, at the same angle.
  const circle = Array.from({ length: n }, (_, i): [number, number] => [3 * Math.cos((2 * Math.PI * i) / n), 3 * Math.sin((2 * Math.PI * i) / n)]);
  const square = circle.map(([x, y]): [number, number] => { const m = 5 / Math.max(Math.abs(x), Math.abs(y)); return [Math.round(x * m * 1e9) / 1e9, Math.round(y * m * 1e9) / 1e9]; });
  for (let ix = 0; ix < nx; ix++) for (let iy = 0; iy < ny; iy++) {
    const at = ([x, y]: [number, number], z: number): P => [10 * ix + 5 + x, 10 * iy + 5 + y, z];
    const wall: P[][] = [];
    for (let i = 0; i < n; i++) {
      const a = square[i], b = square[(i + 1) % n], c = circle[i], d = circle[(i + 1) % n];
      top.push([at(a, thickness), at(b, thickness), at(d, thickness), at(c, thickness)]);
      bottom.push([at(b, 0), at(a, 0), at(c, 0), at(d, 0)]);
      wall.push([at(d, 0), at(c, 0), at(c, thickness), at(d, thickness)]);
      const outside = (side: number): void => { sides[side].push([at(a, 0), at(b, 0), at(b, thickness), at(a, thickness)]); };
      if (ix === nx - 1 && a[0] === 5 && b[0] === 5) outside(0);
      if (iy === ny - 1 && a[1] === 5 && b[1] === 5) outside(1);
      if (ix === 0 && a[0] === -5 && b[0] === -5) outside(2);
      if (iy === 0 && a[1] === -5 && b[1] === -5) outside(3);
    }
    holes.push(wall);
  }
  return meshOf('perforated', [top, bottom, ...sides, ...holes]);
}

/**
 * The same part with rough cut edges: every triangle of the faces that lie wholly at y = low or y = high gets one more corner
 * in its middle, moved by the given distance along y (out at one end, in at the other, so the volume stays the same). split: each of the new triangles is a face of its own. Programs that
 * only approximate the closing face of a corner write such edges.
 */
export function roughened(m: SolidMesh, by: number, split = false): SolidMesh {
  const at = (i: number): P => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]];
  const ys = Array.from({ length: m.positions.length / 3 }, (_, i) => at(i)[1]), low = Math.min(...ys), high = Math.max(...ys);
  const faces: P[][][] = [];
  for (const f of m.faces) {
    const tris = Array.from({ length: f.last - f.first + 1 }, (_, i): P[] => [0, 1, 2].map((k) => at(m.indices[3 * (f.first + i) + k])));
    const side = [low, high].find((y) => tris.flat().every((p) => Math.abs(p[1] - y) < 1e-9));
    if (side === undefined) { faces.push(tris); continue; }
    const rough = tris.flatMap(([a, b, c]): P[][] => {
      const mid: P = [(a[0] + b[0] + c[0]) / 3, side + by, (a[2] + b[2] + c[2]) / 3];
      return [[a, b, mid], [b, c, mid], [c, a, mid]];
    });
    if (split) faces.push(...rough.map((t) => [t])); else faces.push(rough);
  }
  return meshOf(m.name ?? '', faces);
}
