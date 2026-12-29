// Folded parts at random, each made from its own blank, for random.test.ts.
//
// A part is a sheet of rectangular cells lying flat. Some cells belong to a flat, some to the strip a bend takes up. Every
// cell knows its neighbours, so the outline, the cut-outs and the area of the blank follow from the cells alone. To make the
// folded part each flat and each bend only gets a place in space: its cells are put there with their thickness. Nothing here
// unfolds anything, and no value is read back from the folded part.
import type { SolidMesh } from '../../src/unfold';
import type { Expected } from './compare';
import { meshOf } from './meshes';

type P2 = [number, number];
type P3 = [number, number, number];
const add = (a: P3, b: P3, s: number): P3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const mix = (a: P3, s: number, b: P3, u: number): P3 => [a[0] * s + b[0] * u, a[1] * s + b[1] * u, a[2] * s + b[2] * u];

/** Random numbers that are the same in every run. */
export class Dice {
  constructor(private seed: number) { for (let i = 0; i < 3; i++) this.next(); }
  next(): number {
    this.seed = (this.seed + 0x6d2b79f5) | 0;
    let x = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }
  chance(p: number): boolean { return this.next() < p; }
  real(lo: number, hi: number, digits = 2): number { return Number((lo + (hi - lo) * this.next()).toFixed(digits)); }
  whole(lo: number, hi: number): number { return lo + Math.floor(this.next() * (hi - lo + 1)); }
  of<T>(list: readonly T[]): T { return list[Math.floor(this.next() * list.length)]; }
}

/** The sides of a cell in the blank: 0 below, 1 right, 2 above, 3 left. */
const OUT: readonly P2[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const opposite = (side: number): number => (side + 2) % 4;

/** A flat or a bend. at: where a point x, y of the blank at height z in the sheet lies in space. */
interface Patch { at(x: number, y: number, z: number): P3; bend: Bend | null }
interface Bend { side: number; angle: number; radius: number; up: boolean; steps: number; start: number }
interface Cell { patch: Patch; x0: number; y0: number; x1: number; y1: number; next: (Cell | null)[]; hole: number; gone: boolean }
/** A flat with its frame in space, and its cells in rows (y) and columns (x). */
interface Flat { patch: Patch; o: P3; x: P3; y: P3; n: P3; cells: Cell[][]; corners: Set<string>; from: number | null }

export interface BendStyle { sharp: 'no' | 'outside' | 'both' }
export interface Made { mesh: SolidMesh; blank: Expected; thickness: number; height: number; bends: number;
  /** The blank of this part lies on itself, or two of its edges lie almost on each other: nobody can cut it. */
  overlaps: boolean; close: boolean }

export class FoldedPart {
  readonly cells: Cell[] = [];
  private readonly flats: Flat[] = [];
  constructor(readonly t: number, readonly k: number, private readonly style: BendStyle = { sharp: 'no' }) {}

  base(xs: readonly number[], ys: readonly number[]): Flat { return this.flat([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0, 0, xs, ys, null); }

  private flat(o: P3, x: P3, y: P3, n: P3, bx: number, by: number, xs: readonly number[], ys: readonly number[], from: number | null): Flat {
    const patch: Patch = { bend: null, at: (px, py, z) => add(add(add(o, x, px - bx), y, py - by), n, z) };
    const cells = ys.slice(1).map((_, j) => xs.slice(1).map((_x, i): Cell => ({ patch, x0: xs[i], x1: xs[i + 1], y0: ys[j], y1: ys[j + 1], next: [null, null, null, null], hole: 0, gone: false })));
    cells.forEach((row, j) => row.forEach((c, i) => { c.next = [cells[j - 1]?.[i] ?? null, row[i + 1] ?? null, cells[j + 1]?.[i] ?? null, row[i - 1] ?? null]; }));
    const made: Flat = { patch, o: add(add(o, x, -bx), y, -by), x, y, n, cells, corners: new Set(), from };
    this.cells.push(...cells.flat());
    this.flats.push(made);
    return made;
  }

  /** Cells of a flat along one of its sides, in the direction of x or y. */
  static along(f: Flat, side: number): Cell[] {
    return side === 0 ? f.cells[0] : side === 2 ? f.cells[f.cells.length - 1] : f.cells.map((row) => (side === 3 ? row[0] : row[row.length - 1]));
  }

  /** Bends a flange up or down along the cells a to b - 1 of a side. depths: the lengths of its rows of cells. */
  flange(f: Flat, side: number, a: number, b: number, angle: number, radius: number, up: boolean, depths: readonly number[]): Flat {
    const { t } = this, edge = FoldedPart.along(f, side).slice(a, b), [ox, oy] = OUT[side], wide = side % 2 === 0;
    const w = (angle * Math.PI) / 180, length = w * (radius + this.k * t), first = edge[0];
    const start = side === 0 ? first.y0 : side === 1 ? first.x1 : side === 2 ? first.y1 : first.x0, sign = ox + oy;
    const d = mix(f.x, ox, f.y, oy), steps = 2 * Math.max(1, Math.ceil(w / 0.36));
    // Point of the flat at the start of the bend, as a function of the place along it.
    const root = (s: number): P3 => (wide ? add(add(f.o, f.x, s), f.y, start) : add(add(f.o, f.y, s), f.x, start));
    const outside = radius + t, { sharp } = this.style;
    const bend: Bend = { side, angle, radius, up, steps, start };
    const patch: Patch = {
      bend,
      at: (x, y, z) => {
        const v = (((wide ? y : x) - start) * sign) / length * w, depth = up ? t - z : z;
        // A sharp corner outside: the two flats run on until they meet in the middle.
        const rim = sharp === 'no' ? outside : outside / Math.cos(Math.min(v, w - v)), rho = sharp === 'no' ? radius + depth : radius + (depth / t) * (rim - radius);
        const h = up ? outside - rho * Math.cos(v) : -radius + rho * Math.cos(v);
        return add(add(root(wide ? x : y), d, rho * Math.sin(v)), f.n, h);
      },
    };
    const end = start + sign * length, strip = edge.map((c): Cell => {
      const [x0, x1] = wide ? [c.x0, c.x1] : [Math.min(start, end), Math.max(start, end)], [y0, y1] = wide ? [Math.min(start, end), Math.max(start, end)] : [c.y0, c.y1];
      return { patch, x0, x1, y0, y1, next: [null, null, null, null], hole: 0, gone: false };
    });
    const before = wide ? 3 : 0, after = wide ? 1 : 2;
    strip.forEach((c, i) => { c.next[before] = strip[i - 1] ?? null; c.next[after] = strip[i + 1] ?? null; c.next[opposite(side)] = edge[i]; edge[i].next[side] = c; });
    this.cells.push(...strip);

    const turn = up ? 1 : -1, out = mix(d, Math.cos(w), f.n, Math.sin(w) * turn), n = mix(f.n, Math.cos(w), d, -Math.sin(w) * turn);
    const mids = wide ? [...edge.map((c) => c.x0), edge[edge.length - 1].x1] : [...edge.map((c) => c.y0), edge[edge.length - 1].y1];
    const rows = [end]; for (const l of depths) rows.push(rows[rows.length - 1] + sign * l); if (sign < 0) rows.reverse();
    // The far end of the bend at z = 0 is where the next flat begins.
    const at = patch.at(wide ? mids[0] : end, wide ? end : mids[0], 0), next = mix(out, sign, out, 0);
    const child = wide ? this.flat(at, f.x, next, n, mids[0], end, mids, rows, opposite(side)) : this.flat(at, next, f.y, n, end, mids[0], rows, mids, opposite(side));
    const near = FoldedPart.along(child, opposite(side));
    strip.forEach((c, i) => { c.next[side] = near[i]; near[i].next[opposite(side)] = c; });
    return child;
  }

  /** Takes a cell out, when the rest still hangs together and no two cells are left that only meet in a corner. */
  takeOut(c: Cell): boolean {
    c.gone = true;
    if (this.connected() && this.sound()) return true;
    c.gone = false;
    return false;
  }

  private present(): Cell[] { return this.cells.filter((c) => !c.gone); }
  private static beside(c: Cell, side: number): Cell | null { const n = c.next[side]; return n && !n.gone ? n : null; }
  private connected(): boolean {
    const all = this.present(), seen = new Set([all[0]]), todo = [all[0]];
    for (let c = todo.pop(); c; c = todo.pop()) for (let s = 0; s < 4; s++) { const n = FoldedPart.beside(c, s); if (n && !seen.has(n)) { seen.add(n); todo.push(n); } }
    return seen.size === all.length;
  }

  /** Every upright edge of the folded part has one wall on each side. */
  sound(): boolean {
    const walls = new Map<string, number>(), name = (p: P3): string => p.map((v) => Math.round(v * 1e4)).join();
    for (const c of this.present()) for (let s = 0; s < 4; s++) {
      if (FoldedPart.beside(c, s)) continue;
      for (const [x, y] of FoldedPart.side(c, s)) { const key = `${name(c.patch.at(x, y, 0))} ${name(c.patch.at(x, y, this.t))}`; walls.set(key, (walls.get(key) ?? 0) + 1); }
    }
    return [...walls.values()].every((n) => n === 2);
  }

  /** Start and end of a side of a cell, with the cell on the left. */
  private static side(c: Cell, s: number): [P2, P2] {
    const q: P2[] = [[c.x0, c.y0], [c.x1, c.y0], [c.x1, c.y1], [c.x0, c.y1]];
    return [q[s], q[(s + 1) % 4]];
  }

  /** The same side as a chain of points: along a bend in the steps of its arc. */
  private static chain(c: Cell, s: number): P2[] {
    const [p, q] = FoldedPart.side(c, s), b = c.patch.bend, n = b && b.side % 2 !== s % 2 ? b.steps : 1;
    return Array.from({ length: n + 1 }, (_, i): P2 => [p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n]);
  }

  /** The folded part, turned and moved in space, and its blank. */
  finish(name: string, dice: Dice): Made {
    const { t } = this, faces: P3[][][] = [], sheets = new Map<Cell, [P3[][], P3[][]]>();
    for (const c of this.present()) {
      const at = c.patch.at;
      let two = sheets.get(c) ?? [[], []];
      if (!sheets.has(c)) {
        // One face of a CAD file is one piece: a bend that is cut through has two.
        const todo = [c];
        const mine = two;
        for (let n = todo.pop(); n; n = todo.pop()) { sheets.set(n, mine); for (let s = 0; s < 4; s++) { const m = FoldedPart.beside(n, s); if (m && m.patch === c.patch && !sheets.has(m)) todo.push(m); } }
      }
      const both = (polygon: P2[]): void => { two[0].push(polygon.map(([x, y]) => at(x, y, t))); two[1].push([...polygon].reverse().map(([x, y]) => at(x, y, 0))); };
      if (c.hole > 0) {
        const N = 40, [mx, my] = [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2], ring = Array.from({ length: N }, (_, i): P2 => [mx + c.hole * Math.cos((2 * Math.PI * i) / N), my + c.hole * Math.sin((2 * Math.PI * i) / N)]);
        const corners: P2[] = [[c.x1, c.y1], [c.x0, c.y1], [c.x0, c.y0], [c.x1, c.y0]];
        corners.forEach((q, i) => {
          for (let j = 0; j < N / 4; j++) both([q, ring[((i * N) / 4 + j + 1) % N], ring[(i * N) / 4 + j]]);
          both([corners[(i + 3) % 4], q, ring[(i * N) / 4]]);
        });
        faces.push(ring.map((p, i) => { const q = ring[(i + 1) % N]; return [at(...q, 0), at(...p, 0), at(...p, t), at(...q, t)]; }));
      } else if (c.patch.bend) {
        const s = c.patch.bend.side % 2 === 0 ? 1 : 0, low = FoldedPart.chain(c, s), high = FoldedPart.chain(c, opposite(s)).reverse();
        // Side 1 runs up on the right, side 0 to the right below; the other one is its partner.
        for (let i = 0; i + 1 < low.length; i++) {
          // A sharp corner has one flat face on each side of its edge.
          if (this.style.sharp !== 'no' && i * 2 === low.length - 1) { two = [[], []]; faces.push(...two); }
          both(s === 0 ? [low[i], low[i + 1], high[i + 1], high[i]] : [high[i], low[i], low[i + 1], high[i + 1]]);
        }
      } else both([[c.x0, c.y0], [c.x1, c.y0], [c.x1, c.y1], [c.x0, c.y1]]);
      for (let s = 0; s < 4; s++) {
        if (FoldedPart.beside(c, s)) continue;
        const l = FoldedPart.chain(c, s);
        faces.push(l.slice(1).map((q, i) => { const p = l[i]; return [at(...p, 0), at(...q, 0), at(...q, t), at(...p, t)]; }));
      }
    }
    for (const two of new Set(sheets.values())) faces.push(...two);
    const all = faces.flat(2), height = Math.max(...all.map((p) => p[2])) - Math.min(...all.map((p) => p[2]));
    const turn = anyTurn(dice);
    return { mesh: meshOf(name, faces.map((f) => f.map((p) => p.map(turn)))), ...this.blank(name), thickness: t, height };
  }

  private blank(name: string): { blank: Expected; overlaps: boolean; close: boolean; bends: number } {
    const all = this.present(), area = all.reduce((s, c) => s + (c.x1 - c.x0) * (c.y1 - c.y0) - Math.PI * c.hole * c.hole, 0);
    // From one free side to the next: round the corner through the cells that meet there.
    const free = new Set(all.flatMap((c) => [0, 1, 2, 3].filter((s) => !FoldedPart.beside(c, s)).map((s) => `${this.cells.indexOf(c)} ${s}`))), loops: P2[][] = [];
    for (const key of free) {
      let [c, s] = [this.cells[Number(key.split(' ')[0])], Number(key.split(' ')[1])];
      const loop: P2[] = [];
      while (free.delete(`${this.cells.indexOf(c)} ${s}`)) {
        loop.push(FoldedPart.side(c, s)[0]);
        s = (s + 1) % 4;
        for (let n = FoldedPart.beside(c, s); n; n = FoldedPart.beside(c, s)) { c = n; s = (s + 3) % 4; }
      }
      loops.push(loop.filter((q, i) => { const p = loop[(i + loop.length - 1) % loop.length], r = loop[(i + 1) % loop.length]; return Math.abs((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0])) > 1e-7; }));
    }
    const size = (l: P2[]): number => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - p[1] * q[0]; }, 0) / 2;
    loops.sort((a, b) => size(b) - size(a));
    const x0 = Math.min(...loops[0].map((p) => p[0])), y0 = Math.min(...loops[0].map((p) => p[1])), here = ([x, y]: P2): P2 => [x - x0, y - y0];
    const width = Math.max(...loops[0].map((p) => p[0])) - x0, height = Math.max(...loops[0].map((p) => p[1])) - y0;
    const lines = (l: P2[]): { type: 'line'; from: P2; to: P2 }[] => l.map((p, i) => ({ type: 'line', from: here(p), to: here(l[(i + 1) % l.length]) }));
    const holes: Expected['holes'] = all.filter((c) => c.hole > 0).map((c) => { const [x, y] = here([(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2]); return { kind: 'round', x, y, diameter: 2 * c.hole, area: Math.PI * c.hole * c.hole }; });
    for (const l of loops.slice(1)) holes.push({ kind: 'contour', x: 0, y: 0, area: -size(l), path: lines(l) });
    const bends: Expected['bends'] = [];
    for (const c of all) {
      const b = c.patch.bend;
      if (!b || FoldedPart.beside(c, b.side % 2 === 0 ? 3 : 0)) continue;
      let last = c;
      for (let n: Cell | null = c; n; n = FoldedPart.beside(n, b.side % 2 === 0 ? 1 : 2)) last = n;
      const [mx, my] = [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2], [p, q] = (b.side % 2 === 0 ? [[c.x0, my], [last.x1, my]] : [[mx, c.y0], [mx, last.y1]]) as [P2, P2];
      bends.push({ angle: b.angle, inner_radius: b.radius, direction: b.up ? 'up' : 'down', pieces: [[...here(p), ...here(q)]] });
    }
    // Two cells that are no neighbours: how far they reach into each other, or how narrow the slit between them is.
    let overlaps = false, close = false;
    for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) {
      const [a, b] = [all[i], all[j]];
      if (a.next.includes(b)) continue;
      const dx = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), dy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (dx > 1e-6 && dy > 1e-6) overlaps = true; else if (Math.min(dx, dy) > -0.1 && Math.max(dx, dy) > 1e-6) close = true;
    }
    return {
      overlaps, close, bends: bends.length,
      blank: { name, verdict: 'flat', must_unfold: true, thickness: this.t, k_factor: this.k, blank: { width, height }, flat_area: area, tolerance: 0.01, other_k: [], hole_count: holes.length, holes, bend_count: bends.length, bends, outline: lines(loops[0]) },
    };
  }
}

/** Any position in space. */
function anyTurn(dice: Dice): (p: P3) => P3 {
  const [a, b, c] = [dice.real(0, 6.28, 6), dice.real(0, 6.28, 6), dice.real(0, 6.28, 6)], away: P3 = [dice.real(-900, 900), dice.real(-900, 900), dice.real(-900, 900)];
  const spin = (p: P3, i: number, j: number, w: number): P3 => { const q: P3 = [...p]; q[i] = p[i] * Math.cos(w) - p[j] * Math.sin(w); q[j] = p[i] * Math.sin(w) + p[j] * Math.cos(w); return q; };
  return (p) => add(spin(spin(spin(p, 0, 1, a), 1, 2, b), 0, 2, c), away, 1);
}

/** A base with flanges, flanges on flanges, round holes, windows and notches, some of them through bends. */
export function anyPart(seed: number, style: BendStyle = { sharp: 'no' }, low = false): Made {
  for (let attempt = 0; ; attempt++) {
    const dice = new Dice(seed * 1000 + attempt), t = dice.of([0.5, 0.8, 1, 1.5, 2, 3, 4, 6]), k = dice.of([0.33, 0.4, 0.44, 0.5]);
    const part = new FoldedPart(t, k, style), cell = t * dice.real(5, 9);
    const row = (n: number, lo: number): number[] => { const out = [0]; for (let i = 0; i < n; i++) out.push(Number((out[i] + cell * dice.real(lo, 1.4)).toFixed(3))); return out; };
    const base = part.base(row(dice.whole(3, 7), 0.8), row(dice.whole(3, 6), 0.8));
    const grow = (f: Flat, depth: number): void => {
      for (const side of [0, 1, 2, 3]) {
        if (side === f.from || !dice.chance(depth === 0 ? 0.65 : 0.4)) continue;
        const n = FoldedPart.along(f, side).length, ends = side % 2 === 0 ? [3, 1] : [0, 2];
        const blocked = ends.map((e) => f.from === e || f.corners.has([side, e].sort().join()));
        const tabs = n >= 5 && dice.chance(0.25) ? 2 : 1;
        for (let i = 0, from = 0; i < tabs; i++) {
          const lo = Math.max(from, i === 0 && (blocked[0] || dice.chance(0.5)) ? 1 : from), top = tabs === 2 && i === 0 ? Math.floor(n / 2) - 1 : n - (blocked[1] || dice.chance(0.5) ? 1 : 0);
          if (top <= lo) { from = Math.floor(n / 2) + 1; continue; }
          const angle = dice.of([90, 90, 90, 90, 45, 30, 135, dice.real(8, 170)]), radius = style.sharp === 'both' ? 0 : dice.of([0, 0.5, 1, 1, 2, 4, dice.real(0.3, 6)]) * t;
          const depths = Array.from({ length: low ? 1 : dice.whole(1, 3) }, () => Number((low ? dice.real(1.5 * t, Math.max(2 * t, 16 - t)) : cell * dice.real(0.5, 1.4)).toFixed(3)));
          const child = part.flange(f, side, lo, top, angle, Number(radius.toFixed(3)), dice.chance(0.6), depths);
          if (lo === 0) f.corners.add([side, ends[0]].sort().join());
          if (top === n) f.corners.add([side, ends[1]].sort().join());
          if (depth < (low ? 0 : 2) && dice.chance(0.5)) grow(child, depth + 1);
          from = Math.floor(n / 2) + 1;
        }
      }
    };
    grow(base, 0);
    if (!part.sound() || (style.sharp !== 'no' && !part.cells.some((c) => c.patch.bend && c.patch.bend.angle > 20))) continue;
    // A window that ends in a sharp bend makes a part that touches itself; that is not what sharp parts are here for.
    const plain = style.sharp === 'no' ? part.cells : part.cells.filter((c) => [c, ...c.next].every((n) => !n?.patch.bend));
    if (plain.length > 0) for (let i = dice.whole(0, 5); i > 0; i--) part.takeOut(dice.of(plain));
    for (const c of part.cells) if (!c.gone && !c.patch.bend && dice.chance(0.25)) c.hole = Number((Math.min(c.x1 - c.x0, c.y1 - c.y0) * dice.real(0.12, 0.42)).toFixed(2));
    const made = part.finish(`random ${seed}`, dice);
    if (style.sharp !== 'no' && (made.bends === 0 || (low && made.height > 25))) continue;
    return made;
  }
}

/** A closed frame, tube or box section w by d outside, with walls t thick. radius: of its corners, inside; 0 is sharp. */
export function closedFrame(w: number, d: number, t: number, radius: number, height: number, dice: Dice): SolidMesh {
  const outer = roundedOutline(w, d, radius === 0 ? 0 : radius + t), inner = roundedOutline(w - 2 * t, d - 2 * t, radius);
  const turn = anyTurn(dice), n = outer.length, faces: P3[][][] = [[], []];
  for (let i = 0; i < n; i++) {
    const [a, b, c, e] = [outer[i], outer[(i + 1) % n], inner[(i + 1) % n], inner[i]];
    faces[0].push([[...a, height], [...b, height], [...c, height], [...e, height]]);
    faces[1].push([[...b, 0], [...a, 0], [...e, 0], [...c, 0]]);
    // A new pair of faces for every corner and for every flat between two corners.
    if (i % (STEPS + 1) === 0 || i % (STEPS + 1) === STEPS) faces.push([], []);
    faces[faces.length - 2].push([[...a, 0], [...b, 0], [...b, height], [...a, height]]);
    faces[faces.length - 1].push([[...c, 0], [...e, 0], [...e, height], [...c, height]]);
  }
  return meshOf('closed frame', faces.map((f) => f.map((p) => p.map(turn))));
}

/** Steps of a round corner. */
const STEPS = 10;
/** A rectangle with round corners as points. With radius 0 all points of a corner are the same, so any two outlines fit together. */
function roundedOutline(w: number, d: number, radius: number): P2[] {
  return ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sy], i) => Array.from({ length: STEPS + 1 }, (_, j): P2 => {
    const a = ((i + j / STEPS) * Math.PI) / 2;
    return [sx * (w / 2 - radius) + radius * Math.cos(a), sy * (d / 2 - radius) + radius * Math.sin(a)];
  }));
}

/** A plate whose squares have one of two heights: a pad, a rib or a frame on a plate, or a pocket in it. */
export function twoHeights(square: number, low: number, high: number, map: readonly string[], dice: Dice): SolidMesh {
  const turn = anyTurn(dice), up = (i: number, j: number): number => { const c = map[j]?.[i]; return c === undefined ? 0 : c === '#' ? high : low; };
  const faces: P3[][][] = [[], [], []];
  map.forEach((row, j) => [...row].forEach((_, i) => {
    const h = up(i, j), q: P2[] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([x, y]) => [x * square, y * square]);
    faces[h === high ? 0 : 1].push(q.map((p) => [...p, h]));
    faces[2].push([...q].reverse().map((p) => [...p, 0]));
    OUT.forEach(([x, y], s) => {
      const beside = up(i + x, j + y), [a, b] = [q[s], q[(s + 1) % 4]];
      for (const [from, to] of [[0, low], [low, high]]) if (beside <= from && h >= to) faces.push([[[...a, from], [...b, from], [...b, to], [...a, to]]]);
    });
  }));
  return meshOf('two heights', faces.map((f) => f.map((p) => p.map(turn))));
}

/** A plate with round studs, one on each square where the map has an "o". */
export function studs(square: number, t: number, radius: number, height: number, map: readonly string[], dice: Dice): SolidMesh {
  const turn = anyTurn(dice), N = 32, faces: P3[][][] = [[], []];
  const has = (i: number, j: number): boolean => map[j]?.[i] !== undefined;
  map.forEach((row, j) => [...row].forEach((c, i) => {
    const q: P2[] = [[i + 1, j + 1], [i, j + 1], [i, j], [i + 1, j]].map(([x, y]) => [x * square, y * square]);
    faces[1].push([...q].reverse().map((p) => [...p, 0]));
    if (c === 'o') {
      const ring = Array.from({ length: N }, (_, n): P2 => [(i + 0.5) * square + radius * Math.cos((2 * Math.PI * n) / N), (j + 0.5) * square + radius * Math.sin((2 * Math.PI * n) / N)]);
      q.forEach((p, s) => {
        for (let n = 0; n < N / 4; n++) faces[0].push([[...p, t], [...ring[((s * N) / 4 + n + 1) % N], t], [...ring[(s * N) / 4 + n], t]]);
        faces[0].push([[...q[(s + 3) % 4], t], [...p, t], [...ring[(s * N) / 4], t]]);
      });
      faces.push([ring.map((p) => [...p, t + height])], ring.map((p, n) => { const r = ring[(n + 1) % N]; return [[...p, t], [...r, t], [...r, t + height], [...p, t + height]]; }));
    } else faces[0].push(q.map((p) => [...p, t]));
    OUT.forEach(([x, y], s) => { if (!has(i + x, j + y)) { const c4: P2[] = [q[2], q[3], q[0], q[1]], [a, b] = [c4[s], c4[(s + 1) % 4]]; faces.push([[[...a, 0], [...b, 0], [...b, t], [...a, t]]]); } });
  }));
  return meshOf('studs', faces.map((f) => f.map((p) => p.map(turn))));
}
