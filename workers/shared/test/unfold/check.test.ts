// The check is the last thing between a drawing and the laser. Here it gets right patterns that were spoiled afterwards,
// and must find every one of them.
import { describe, expect, it, vi } from 'vitest';
import type { FlatPattern, Pt, Segment } from '../../src/unfold';
import { unfold } from '../../src/unfold';
import { checkPattern, contourProblems, trueVolume } from '../../src/unfold/check';
import { locate } from '../../src/unfold/skin';
import { buildSolid, triOf } from '../../src/unfold/solid';
import { normalAt } from '../../src/unfold/surfaces';
import { along, dist2, dot, sub } from '../../src/unfold/vec';
import { box, perforated } from './meshes';
import { readStep } from './step';

// Reading a STEP file takes most of the time, and more when the machine is busy.
vi.setConfig({ testTimeout: 60_000 });

/** What the engine gave to the check, so that a test can spoil the pattern and ask again. */
type Args = Parameters<typeof checkPattern>;
const asked = vi.hoisted(() => [] as unknown[]);
vi.mock('../../src/unfold/check', async (original) => {
  const real = await original<{ checkPattern: typeof checkPattern }>();
  return { ...real, checkPattern: (...a: Args) => { asked.push(a); return real.checkPattern(...a); } };
});

const ring = (...p: Pt[]): Segment[] => p.map((from, i) => ({ kind: 'line', from, to: p[(i + 1) % p.length] }));
const circle = (x: number, y: number, radius: number): Segment[] => [{ kind: 'circle', center: [x, y], radius }];
const drawing = (outer: Segment[] | null, ...holes: Segment[][]): Pick<FlatPattern, 'contours' | 'width' | 'height'> => ({
  width: 100, height: 60, contours: [...(outer ? [{ role: 'outer' as const, segments: outer, area: 0 }] : []), ...holes.map((segments) => ({ role: 'hole' as const, segments, area: 0 }))],
});
const SQUARE = ring([0, 0], [100, 0], [100, 60], [0, 60]);

describe('the drawing alone', () => {
  it.each<[string, Pick<FlatPattern, 'contours' | 'width' | 'height'>, string | null]>([
    ['a rectangle', drawing(SQUARE), null],
    ['with holes', drawing(SQUARE, circle(20, 20, 4), ring([50, 10], [50, 20], [60, 20])), null],
    ['a hole that all but touches the edge', drawing(SQUARE, circle(20, 4.1, 4)), null],
    ['a gap in the outline', drawing(SQUARE.slice(0, 3)), 'not closed'],
    ['no outline', drawing(null, circle(20, 20, 4)), '0 outer contours'],
    ['two outlines', { ...drawing(SQUARE), contours: [...drawing(SQUARE).contours, ...drawing(ring([200, 0], [210, 0], [205, 9])).contours] }, '2 outer contours'],
    ['an outline that crosses itself', drawing(ring([0, 0], [100, 60], [100, 0], [0, 60])), 'crosses or touches itself'],
    ['a flange laid over the base', drawing(ring([0, 0], [100, 0], [100, 60], [40, 60], [40, 20], [60, 20], [60, 50], [30, 50], [30, 60], [0, 60])), 'crosses or touches itself'],
    ['an outline that runs back over itself', drawing(ring([0, 0], [100, 0], [100, 60], [50, 60], [50, 80], [50, 60], [0, 60])), 'crosses or touches itself'],
    ['a slit without width in the outline', drawing(ring([0, 0], [100, 0], [100, 60], [50, 60], [50, 40], [50, 60], [0, 60])), 'outer contour touches itself along a slit without width'],
    ['a cut line drawn as a hole', drawing(SQUARE, ring([20, 20], [60, 20])), 'cut-out touches itself along a slit without width'],
    ['a slit of a hundredth of a millimetre', drawing(ring([0, 0], [100, 0], [100, 60], [50.01, 60], [50.01, 40], [50, 40], [50, 60], [0, 60])), 'like a slit without width'],
    ['two holes with next to nothing between them', drawing(SQUARE, ring([20, 20], [20, 40], [40, 40], [40, 20]), ring([40.005, 25], [40.005, 35], [50, 35], [50, 25])), 'like a slit without width'],
    ['a slit as wide as a laser cuts', drawing(ring([0, 0], [100, 0], [100, 60], [50.15, 60], [50.15, 40], [50, 40], [50, 60], [0, 60])), null],
    ['a slit with a hole at its end', drawing(SQUARE, ring([20, 20], [40, 20], [40, 15], [45, 20], [40, 25], [40, 20])), 'slit without width'],
    ['a hole over the edge', drawing(SQUARE, circle(99, 20, 4)), 'crosses the outer contour'],
    ['a hole beside the blank', drawing(SQUARE, circle(150, 20, 4)), 'outside the outer contour'],
    ['two holes that overlap', drawing(SQUARE, circle(20, 20, 4), circle(24, 20, 4)), 'overlap'],
    ['a hole in a hole', drawing(SQUARE, circle(20, 20, 8), circle(20, 20, 2)), 'inside another one'],
    ['a number that is none', drawing(SQUARE, circle(NaN, 20, 4)), 'not a number'],
    ['the wrong size in the title', { ...drawing(SQUARE), width: 101 }, 'not the size of its outer contour'],
  ])('%s', (_, d, says) => {
    const found = contourProblems(d);
    if (says === null) expect(found).toEqual([]); else expect(found.join(' ')).toContain(says);
  });
});

async function part(name: string): Promise<Args> {
  const [mesh] = await readStep(new URL(`../fixtures/unfold/${name}.step`, import.meta.url));
  const p = unfold(mesh, { kFactor: 0.4 });
  if (!p.ok || !p.check.ok) throw new Error(`${name} does not unfold`);
  return asked[asked.length - 1] as Args;
}

describe('where a point of the part lies in the plane', () => {
  // The four returns of the tray stand on one level, so each of them would also take the points at the ends of the bends of the
  // others. A cut edge that a program only approximated has such points, some hundredths of a millimetre past the end.
  it('asks the pieces around it before one that is far away on the same level', async () => {
    const [p, solid, { front }] = await part('tray_with_returns');
    let points = 0;
    for (const { region } of front.folds) {
      if (region === null) throw new Error('every bend of the tray has a radius');
      const beside = new Set(solid.borders.filter((e) => solid.regionOf[triOf(e)] === region).map((e) => solid.regionOf[triOf(solid.twin[e])]).filter((r) => front.placed.has(r)));
      expect(beside.size).toBe(2);
      const { surface, corners } = solid.regions[region];
      if (surface.kind !== 'cylinder') throw new Error('every bend of the tray is round');
      const height = (c: number) => dot(sub(solid.points[c], surface.o), surface.a), ends = [Math.min(...corners.map(height)), Math.max(...corners.map(height))];
      for (const c of corners) {
        const q = along(solid.points[c], normalAt(solid.regions[region].surface, solid.points[c]), -p.thickness / 2);
        const own = front.placed.get(region)?.point(q);
        for (const from of beside) {
          const s = locate(front, q, p.thickness, from);
          expect(s && own ? dist2(s.at, own.at) : Infinity).toBeLessThan(1e-6);
          points++;
        }
        const end = ends.findIndex((h) => Math.abs(h - height(c)) < 1e-6);
        if (end < 0) continue;
        const past = along(q, surface.a, end ? 0.05 : -0.05), s = locate(front, past, p.thickness, region), want = front.placed.get(region)?.point(past);
        // On the corner of the base two bends meet and both hold the point; they agree to a few micrometres.
        expect(s && want ? dist2(s.at, want.at) : Infinity).toBeLessThan(5e-3);
      }
    }
    expect(points).toBeGreaterThan(100);
  });
});

describe('the drawing against the model', () => {
  const spoiled = ([p, solid, context]: Args, change: (p: FlatPattern) => void): string => {
    const copy = structuredClone(p);
    change(copy);
    return checkPattern(copy, solid, context).problems.join(' ');
  };

  it('finds what was spoiled in an L with two holes', async () => {
    const l = await part('l_090');
    expect(spoiled(l, () => undefined)).toBe('');
    // A cut-out is gone, moved, too large or was never there.
    expect(spoiled(l, (p) => { p.contours.pop(); })).toMatch(/material.*not part of the pattern/);
    expect(spoiled(l, (p) => { const s = p.contours[1].segments[0]; if (s.kind === 'circle') s.center = [s.center[0] + 1, s.center[1]]; })).toContain('not part of the pattern');
    expect(spoiled(l, (p) => { const s = p.contours[1].segments[0]; if (s.kind === 'circle') s.radius += 0.5; })).toContain('material');
    expect(spoiled(l, (p) => { p.contours.push({ role: 'hole', segments: circle(50, 30, 5), area: 0 }); })).toContain('material');
    // The blank is as long as the outside of the bent part, or lacks a flange.
    const longer = (by: number) => (p: FlatPattern): void => {
      const w = p.width;
      p.width += by;
      for (const s of p.contours[0].segments) if (s.kind === 'line') { s.from = [s.from[0] === 0 ? 0 : s.from[0] + by, s.from[1]]; s.to = [s.to[0] < w / 2 ? s.to[0] : s.to[0] + by, s.to[1]]; }
    };
    expect(spoiled(l, longer(0.5))).toMatch(/add up to 144\.40 mm.*material/);
    expect(spoiled(l, longer(-40))).toMatch(/add up to|material/);
    // Another K-factor than the drawing says.
    expect(spoiled(l, (p) => { p.kFactor = 0.5; })).toMatch(/true shape|add up/);
  });

  // The same outline with a side pushed in or out over a part of its length. The longer the side, the farther its middle once
  // was allowed to lie off the contour.
  it.each([60, 500, 2000])('finds a side of %s mm that is not where the model has it', (long) => {
    const p = unfold(box(long, 30, 2), { kFactor: 0.4 });
    if (!p.ok || !p.check.ok) throw new Error('the plate does not unfold');
    const plate = asked[asked.length - 1] as Args;
    for (const by of [0.2, -0.2]) {
      expect(spoiled(plate, (q) => {
        const y = q.height;
        q.contours[0].segments = ring([0, 0], [long, 0], [long, y], [long * 0.9, y], [long * 0.9, y + by], [long * 0.1, y + by], [long * 0.1, y], [0, y]);
      })).toMatch(/\d edges? of the model do(es)? not lie on the contours/);
    }
  });

  it('gives the width of a slit that is narrower than the cut', async () => {
    const [p, solid, context] = await part('l_090'), copy = structuredClone(p), h = p.height;
    copy.contours[0].segments = ring([0, 0], [p.width, 0], [p.width, h], [50.05, h], [50.05, h - 0.6], [50, h - 0.6], [50, h], [0, h]);
    expect(checkPattern(copy, solid, context).gap).toBeCloseTo(0.05, 9);
    expect(checkPattern(p, solid, context).gap).toBeNull();
  });

  // All corners of a D-shaped hole lie on one circle. In a large plate the difference in material is too small to notice,
  // so the edges must show it.
  it.each(['l_d_holes', 'plate_corners_on_circle'])('does not take the flat side of a hole for a piece of a circle: %s', async (name) => {
    const d = await part(name);
    const found = spoiled(d, (p) => {
      for (const c of p.contours) {
        const arc = c.segments.find((s) => s.kind === 'arc');
        if (c.role === 'hole' && c.segments.length === 2 && arc?.kind === 'arc') c.segments = [{ kind: 'circle', center: arc.center, radius: arc.radius }];
      }
    });
    expect(found).toMatch(/\d edges? of the model do(es)? not lie on the contours/);
  });

  it('knows the true volume of round faces', () => {
    const holes = buildSolid(perforated(3, 2, 2, 48));
    if (typeof holes === 'string') throw new Error(holes);
    expect(trueVolume(holes)).toBeCloseTo((600 - 6 * Math.PI * 9) * 2, 4);
    expect(Math.abs(holes.volume - trueVolume(holes))).toBeGreaterThan(0.5);
    const plain = buildSolid(box(20, 10, 1));
    if (typeof plain === 'string') throw new Error(plain);
    expect(trueVolume(plain)).toBeCloseTo(200, 9);
  });
});
