// Compares a flat pattern with the expected values of a test part (test/fixtures/unfold/*.expected.json).
//
// A pattern may be turned by quarter turns, and it may be drawn from the other side of the sheet: then it is mirrored and
// every bend changes between up and down. Both are the same blank. A mirrored pattern with the old directions is not: it
// would give the part of the wrong hand.
import { areaOf, distanceToContour } from '../../src/unfold/contour';
import type { FlatPattern, Pt } from '../../src/unfold';

interface Hole { kind: 'round' | 'slot' | 'contour'; x: number; y: number; area: number; diameter?: number; box?: [number, number]; box_range?: [number, number][]; area_range?: [number, number]; length?: number; width?: number; path?: { from: [number, number]; points?: [number, number][] }[] }
export interface Expected {
  name: string; verdict: 'flat' | 'refuse'; must_unfold: boolean; other_answer?: string;
  thickness: number; k_factor: number; blank: { width: number; height: number }; flat_area: number; flat_area_range?: [number, number]; tolerance: number;
  other_k: { k_factor: number; width: number; height: number; flat_area: number }[];
  hole_count: number; holes: Hole[];
  bend_count: number; bends: { angle: number; inner_radius: number; direction: 'up' | 'down'; pieces: [number, number, number, number][] }[];
  outline: { type: 'line' | 'arc' | 'curve'; from: [number, number]; to: [number, number]; points?: [number, number][] }[];
}

/** Everything that differs in the position that fits best; empty when the pattern is right. */
export function differences(p: FlatPattern, want: Expected): string[] {
  let best: string[] | null = null;
  for (const mirror of [false, true]) for (const quarter of [0, 1, 2, 3]) {
    const [w, h] = [want.blank.width, want.blank.height];
    // From the expected drawing to ours, box on box.
    const go = ([x0, y]: readonly [number, number]): Pt => {
      const x = mirror ? w - x0 : x0;
      return quarter === 0 ? [x, y] : quarter === 1 ? [h - y, x] : quarter === 2 ? [w - x, h - y] : [y, w - x];
    };
    const found = compareIn(p, want, go, mirror, quarter % 2 === 1);
    if (!best || found.length < best.length) best = found;
  }
  return best ?? [];
}

function compareIn(p: FlatPattern, want: Expected, go: (q: readonly [number, number]) => Pt, mirror: boolean, turned: boolean): string[] {
  const out: string[] = [], tol = want.tolerance;
  const near = (a: number, b: number, t = tol): boolean => Math.abs(a - b) <= t;
  const say = (ok: boolean, text: string): void => { if (!ok) out.push(text); };
  const [w, h] = turned ? [want.blank.height, want.blank.width] : [want.blank.width, want.blank.height];
  say(near(p.thickness, want.thickness, 0.002), `thickness ${p.thickness}, not ${want.thickness}`);
  say(near(p.width, w) && near(p.height, h), `size ${p.width.toFixed(3)} x ${p.height.toFixed(3)}, not ${w} x ${h}`);
  const [lo, hi] = want.flat_area_range ?? [want.flat_area, want.flat_area];
  const slack = tol * (w + h) * 0.2;
  say(p.area >= lo - slack && p.area <= hi + slack, `area ${p.area.toFixed(2)}, not ${want.flat_area}`);

  const [outer, ...holes] = p.contours;
  const off = want.outline.flatMap((s) => [s.from, s.to, ...(s.points ?? [])]).reduce((m, q) => Math.max(m, distanceToContour(outer.segments, go(q))), 0);
  say(off <= tol * 1.5, `outline ${off.toFixed(3)} mm off`);
  const exact = (t: string): number => want.outline.filter((s) => s.type === t).length;
  if (exact('curve') === 0) {
    const arcs = outer.segments.reduce((n, s) => n + (s.kind === 'arc' ? 1 : s.kind === 'circle' ? 2 : 0), 0), lines = outer.segments.filter((s) => s.kind === 'line').length;
    say(outer.segments.every((s) => s.kind !== 'polyline') && lines === exact('line') && (arcs === exact('arc') || outer.segments[0].kind === 'circle'), `outline of ${lines} lines and ${arcs} arcs, not ${exact('line')} and ${exact('arc')}`);
  }

  say(holes.length === want.hole_count, `${holes.length} cut-outs, not ${want.hole_count}`);
  const left = holes.map((c) => ({ c, box: boxAround(c.segments.flatMap((s) => (s.kind === 'circle' ? [[s.center[0] - s.radius, s.center[1] - s.radius], [s.center[0] + s.radius, s.center[1] + s.radius]] : s.kind === 'polyline' ? s.points : [s.from, s.to, ...(s.kind === 'arc' ? [middleOfArc(s)] : [])]) as Pt[])) }));
  for (const e of want.holes) {
    const c = go([e.x, e.y]);
    const i = left.findIndex(({ c: k, box }) => {
      const one = k.segments[0];
      if (e.kind === 'round') return k.segments.length === 1 && one.kind === 'circle' && near(one.center[0], c[0]) && near(one.center[1], c[1]) && near(one.radius * 2, e.diameter ?? 0);
      const [a0, a1] = e.area_range ?? [e.area, e.area];
      const area = Math.abs(areaOf(k.segments));
      if (area < a0 - 20 * tol || area > a1 + 20 * tol) return false;
      if (e.kind === 'slot') return near((box[0] + box[2]) / 2, c[0]) && near((box[1] + box[3]) / 2, c[1]);
      if (e.path) return e.path.flatMap((s) => [s.from, ...(s.points ?? [])]).every((q) => distanceToContour(k.segments, go(q)) <= tol * 1.5);
      return Math.abs((box[0] + box[2]) / 2 - c[0]) < 0.3 && Math.abs((box[1] + box[3]) / 2 - c[1]) < 0.3;
    });
    if (i < 0) out.push(`no cut-out like ${e.kind} at ${c[0].toFixed(2)}, ${c[1].toFixed(2)}`); else left.splice(i, 1);
  }

  say(p.bends.length === want.bend_count, `${p.bends.length} bends, not ${want.bend_count}`);
  const bends = [...p.bends];
  for (const e of want.bends) {
    const dir = (e.direction === 'up') !== mirror ? 'up' : 'down';
    const i = bends.findIndex((b) => near(b.angle, e.angle, 0.02) && near(b.innerRadius, e.inner_radius) && b.direction === dir && b.lines.length === e.pieces.length
      && e.pieces.every(([x0, y0, x1, y1]) => b.lines.some(([s, t]) => { const q = go([x0, y0]), r = go([x1, y1]); return (same(s, q) && same(t, r)) || (same(s, r) && same(t, q)); })));
    if (i < 0) out.push(`no bend of ${e.angle} degrees ${dir}, r ${e.inner_radius}`); else bends.splice(i, 1);
  }
  return out;

  function same(a: Pt, b: Pt): boolean { return Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol * 2; }
}

const boxAround = (pts: readonly Pt[]): [number, number, number, number] => pts.reduce<[number, number, number, number]>((b, q) => [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])], [Infinity, Infinity, -Infinity, -Infinity]);

function middleOfArc(s: { from: Pt; center: Pt; sweep: number }): Pt {
  const [x, y] = [s.from[0] - s.center[0], s.from[1] - s.center[1]], c = Math.cos(s.sweep / 2), n = Math.sin(s.sweep / 2);
  return [s.center[0] + c * x - n * y, s.center[1] + n * x + c * y];
}
