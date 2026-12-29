// Small vector helpers of the flat pattern engine. Plain tuples: easy to read, and fast enough for these sizes.

export type V3 = readonly [number, number, number];
export type Pt = readonly [number, number];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
/** a + b * s */
export const along = (a: V3, b: V3, s: number): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// Math.hypot guards against numbers no part has, and takes ten times as long.
export const len = (a: V3): number => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
export const dist = (a: V3, b: V3): number => { const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return Math.sqrt(x * x + y * y + z * z); };
export const unit = (a: V3): V3 => {
  const l = len(a);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
/** Smallest and largest of a list. Math.max(...list) fails on the hundred thousand corners of a perforated face. */
export const range = (list: readonly number[]): [lo: number, hi: number] => {
  let lo = Infinity, hi = -Infinity;
  for (const x of list) { if (x < lo) lo = x; if (x > hi) hi = x; }
  return [lo, hi];
};
/** Any unit vector square to a. */
export const square = (a: V3): V3 => unit(cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));

export const add2 = (a: Pt, b: Pt, s = 1): Pt => [a[0] + b[0] * s, a[1] + b[1] * s];
export const sub2 = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const dot2 = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
export const cross2 = (a: Pt, b: Pt): number => a[0] * b[1] - a[1] * b[0];
export const dist2 = (a: Pt, b: Pt): number => { const x = a[0] - b[0], y = a[1] - b[1]; return Math.sqrt(x * x + y * y); };

/**
 * Eigenvectors of a symmetric 3 x 3 matrix [xx, xy, xz, yy, yz, zz], smallest eigenvalue first (Jacobi rotations).
 */
export function eigen3(m: readonly number[]): { values: number[]; vectors: V3[] } {
  const a = [[m[0], m[1], m[2]], [m[1], m[3], m[4]], [m[2], m[4], m[5]]];
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const size = Math.abs(a[0][0]) + Math.abs(a[1][1]) + Math.abs(a[2][2]) || 1;
  for (let sweep = 0; sweep < 40; sweep++) {
    if (Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]) < size * 1e-18) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (a[p][q] === 0) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const kp = a[k][p], kq = a[k][q];
        a[k][p] = c * kp - s * kq;
        a[k][q] = s * kp + c * kq;
      }
      for (let k = 0; k < 3; k++) {
        const pk = a[p][k], qk = a[q][k];
        a[p][k] = c * pk - s * qk;
        a[q][k] = s * pk + c * qk;
      }
      for (let k = 0; k < 3; k++) {
        const kp = v[k][p], kq = v[k][q];
        v[k][p] = c * kp - s * kq;
        v[k][q] = s * kp + c * kq;
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]);
  return { values: order.map((i) => a[i][i]), vectors: order.map((i) => unit([v[0][i], v[1][i], v[2][i]])) };
}

/** Solves a small linear system by elimination with pivoting; null when it has no single answer. */
export function solve(matrix: number[][], right: number[]): number[] | null {
  const n = right.length;
  const a = matrix.map((row, i) => [...row, right[i]]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[best][c])) best = r;
    if (!(Math.abs(a[best][c]) > 1e-300)) return null;
    [a[c], a[best]] = [a[best], a[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c] / a[c][c];
      if (f !== 0) for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k];
    }
  }
  return a.map((row, i) => row[n] / row[i]);
}

/** Circle through points (least squares); null for points on a line. */
export function fitCircle(points: readonly Pt[]): { center: Pt; radius: number; error: number } | null {
  const n = points.length;
  if (n < 3) return null;
  let mx = 0, my = 0;
  for (const p of points) { mx += p[0] / n; my += p[1] / n; }
  let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
  for (const p of points) {
    const x = p[0] - mx, y = p[1] - my, z = x * x + y * y;
    xx += x * x; xy += x * y; yy += y * y; xz += x * z; yz += y * z;
  }
  const det = xx * yy - xy * xy;
  if (!(det > 1e-18 * (xx + yy) ** 2)) return null;
  const cx = (xz * yy - yz * xy) / (2 * det), cy = (yz * xx - xz * xy) / (2 * det);
  const center: Pt = [cx + mx, cy + my];
  let radius = 0;
  for (const p of points) radius += dist2(p, center) / n;
  let error = 0;
  for (const p of points) error = Math.max(error, Math.abs(dist2(p, center) - radius));
  return { center, radius, error };
}
