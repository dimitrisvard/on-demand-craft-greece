// The small views of the folded part in the shop drawing (src/cad/inline): round edges lie where the part has them, and the
// views are not the mirror image of the part. A bender who trusts a mirrored picture bends the part the wrong way round.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeMesh, type Edge2D, type MeshAnalysis } from '../../src/cad/inline/mesh-analyzer';
import type { Triangle, Vec3 } from '../../src/cad/inline/stl-parser';
import { parseSTEP } from '../../src/cad/inline/step-parser';
import { quietly } from '../../src/cad/quiet';

const file = (path: string): ArrayBuffer => new Uint8Array(readFileSync(new URL(path, import.meta.url))).buffer;
const step = (path: string): Promise<MeshAnalysis> => Promise.resolve(quietly(() => parseSTEP(file(path))));
const BRACKET = '../../../../sheet-metal-service/tests/fixtures/unfold/qa_bracket.step';

const box = (view: readonly Edge2D[]) => {
  const x = view.flatMap((e) => [e.x1, e.x2]), y = view.flatMap((e) => [e.y1, e.y2]);
  return [Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)];
};
const p = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

describe('a STEP file', () => {
  it('keeps every round edge inside the part', async () => {
    const part = await step(BRACKET);
    const { min, max } = part.boundingBox;
    expect(part.featureEdges.length).toBeGreaterThan(50);
    for (const { start, end } of part.featureEdges) {
      for (const v of [start, end]) {
        for (const axis of ['x', 'y', 'z'] as const) {
          expect(v[axis]).toBeGreaterThan(min[axis] - 1e-6);
          expect(v[axis]).toBeLessThan(max[axis] + 1e-6);
        }
      }
    }
    // The views are therefore as large as the part: 104 x 60 x 54 mm.
    expect(box(part.topView)[0]).toBeCloseTo(104, 3);
    expect(box(part.topView)[1]).toBeCloseTo(60, 3);
    expect(box(part.frontView)[0]).toBeCloseTo(104, 3);
    expect(box(part.frontView)[1]).toBeCloseTo(54, 3);
  });

  it('draws a hole as a closed circle in its own plane, and a bend as a quarter', async () => {
    const part = await step(BRACKET);
    const length = part.featureEdges.reduce((sum, { start: a, end: b }) => sum + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), 0);
    // Straight edges and arcs of the bracket by hand, to one part in a hundred: 24 chords are a little shorter than a circle.
    const flat = (l: number) => 4 * l + 4 * 60;
    const holes = 2 * Math.PI * (9 + 9 + 10);
    const bend = 2 * (Math.PI / 2) * (1 + 4);
    const seams = 3 * 3;
    const straight = flat(100) + flat(50);
    expect(length).toBeGreaterThan(0.99 * (straight + holes + bend));
    expect(length).toBeLessThan(1.01 * (straight + holes + bend + seams));
  });
});

/** On the paper (x to the right, y up) the axes of a part seen from outside turn like the axes themselves. */
const turnsLeft = (a: [number, number], b: [number, number]) => a[0] * b[1] - a[1] * b[0] > 0;

describe('the views are not mirrored', () => {
  /** Three rods along the axes, 30, 20 and 10 long, with their common corner in the origin. */
  const entity = (() => {
    const lines = ['ISO-10303-21;', 'DATA;'];
    let id = 0;
    const add = (text: string) => { lines.push(`#${++id}=${text};`); return id; };
    const corner = (v: Vec3) => add(`VERTEX_POINT('',#${add(`CARTESIAN_POINT('',(${v.x}.,${v.y}.,${v.z}.))`)})`);
    const origin = corner(p(0, 0, 0));
    for (const v of [p(30, 0, 0), p(0, 20, 0), p(0, 0, 10)]) add(`EDGE_CURVE('',#${origin},#${corner(v)},#9999,.T.)`);
    return new TextEncoder().encode(`${lines.join('\n')}\nENDSEC;`).buffer as ArrayBuffer;
  })();
  const along = (view: readonly Edge2D[], i: number): [number, number] => [view[i].x2 - view[i].x1, view[i].y2 - view[i].y1];

  it('of a STEP file, where Z points up', async () => {
    const part = await quietly(() => parseSTEP(entity));
    expect(along(part.topView, 0)).toEqual([30, 0]);
    expect(along(part.topView, 1)).toEqual([0, 20]);
    expect(along(part.frontView, 0)).toEqual([30, 0]);
    expect(along(part.frontView, 2)).toEqual([0, 10]);
    expect(along(part.rightView, 1)).toEqual([20, 0]);
    expect(along(part.rightView, 2)).toEqual([0, 10]);
    const [x, y, z] = [0, 1, 2].map((i) => along(part.isoView, i));
    expect(z[0]).toBeCloseTo(0, 9);
    expect(z[1]).toBeGreaterThan(0);
    // Seen from +X, -Y, +Z: X, Z and -Y turn to the left.
    expect(turnsLeft(x, z)).toBe(true);
    expect(turnsLeft(z, [-y[0], -y[1]])).toBe(true);
  });

  it('of a mesh, where Y points up', () => {
    // A corner of three triangles, one per plane.
    const o = p(0, 0, 0), x = p(30, 0, 0), y = p(0, 20, 0), z = p(0, 0, 10);
    const face = (a: Vec3, b: Vec3, c: Vec3, normal: Vec3): Triangle => ({ normal, v0: a, v1: b, v2: c });
    const mesh = analyzeMesh([face(o, y, x, p(0, 0, -1)), face(o, z, y, p(-1, 0, 0)), face(o, x, z, p(0, -1, 0)), face(x, y, z, p(1, 1, 1))]);
    const rod = (view: readonly Edge2D[], end: Vec3): [number, number] => {
      const i = mesh.featureEdges.findIndex(({ start: a, end: b }) => [a, b].some((v) => v.x === 0 && v.y === 0 && v.z === 0) && [a, b].some((v) => v.x === end.x && v.y === end.y && v.z === end.z));
      const e = view[i], back = mesh.featureEdges[i].end.x === 0 && mesh.featureEdges[i].end.y === 0 && mesh.featureEdges[i].end.z === 0;
      return back ? [e.x1 - e.x2, e.y1 - e.y2] : [e.x2 - e.x1, e.y2 - e.y1];
    };
    const near = (got: [number, number], want: [number, number]) => { expect(got[0]).toBeCloseTo(want[0], 9); expect(got[1]).toBeCloseTo(want[1], 9); };
    near(rod(mesh.frontView, x), [30, 0]);
    near(rod(mesh.frontView, y), [0, 20]);
    near(rod(mesh.topView, x), [30, 0]);
    near(rod(mesh.topView, z), [0, -10]);
    near(rod(mesh.rightView, z), [-10, 0]);
    near(rod(mesh.rightView, y), [0, 20]);
    // Seen from +X, +Y, +Z: X, Y and Z turn to the left.
    expect(turnsLeft(rod(mesh.isoView, x), rod(mesh.isoView, y))).toBe(true);
    expect(turnsLeft(rod(mesh.isoView, y), rod(mesh.isoView, z))).toBe(true);
  });
});
