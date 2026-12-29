import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { anglesOf, basisOf, between, dot, eyeOf, fitView, plus, STANDARD_VIEWS, turnAbout, zoomAbout, type Lens, type Vec3, type View, type ViewName } from '../../src/lib/cameraFit.ts';

const LENS: Lens = { slope: Math.tan((12 * Math.PI) / 180), aspect: 1.6, ortho: false };
const NO_INSET = { left: 0, right: 0, top: 0, bottom: 0 };
const names = Object.keys(STANDARD_VIEWS) as ViewName[];

const boxCorners = (x: number, y: number, z: number): number[] =>
  [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].flatMap((c) => [(a * x) / 2, (b * y) / 2, (c * z) / 2])));

/** Where a point appears in the picture: -1 to 1 from left to right and from bottom to top. */
function onScreen(point: Vec3, view: View, lens: Lens): [number, number] {
  const b = basisOf(view.azimuth, view.elevation, 'z');
  const arm = plus(point, view.target, -1);
  const depth = lens.ortho ? view.distance : view.distance - dot(arm, b.back);
  return [dot(arm, b.right) / (depth * lens.slope * lens.aspect), dot(arm, b.up) / (depth * lens.slope)];
}
const screenOf = (points: number[], view: View, lens: Lens) => {
  const all: [number, number][] = [];
  for (let i = 0; i < points.length; i += 3) all.push(onScreen([points[i], points[i + 1], points[i + 2]], view, lens));
  return all;
};
const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

describe('fitView', () => {
  it('shows the whole part, as large as it gets and in the middle, from every standard view and in both projections', () => {
    const points = boxCorners(104, 60, 54);
    for (const ortho of [false, true]) {
      for (const name of names) {
        const lens = { ...LENS, ortho };
        const seen = screenOf(points, fitView(points, STANDARD_VIEWS[name], 'z', lens, NO_INSET), lens);
        const xs = seen.map((p) => p[0]), ys = seen.map((p) => p[1]);
        const w = [Math.max(...xs), -Math.min(...xs)], h = [Math.max(...ys), -Math.min(...ys)];
        // One pair of sides touches the border of the picture, nothing sticks out of it, and the part is in the middle.
        const [tight, loose] = Math.abs(w[0] - 1) < Math.abs(h[0] - 1) ? [w, h] : [h, w];
        close(tight[0], 1);
        close(tight[1], 1);
        assert.ok(Math.max(...loose) <= 1 + 1e-9);
        assert.ok(Math.abs(loose[0] - loose[1]) < 0.1, `${name}: ${loose}`);
      }
    }
  });

  it('keeps clear of the buttons beside the picture', () => {
    const points = boxCorners(104, 60, 54);
    const seen = screenOf(points, fitView(points, STANDARD_VIEWS.isometric, 'z', LENS, { left: 0.2, right: 0.05, top: 0.1, bottom: 0.3 }), LENS);
    assert.ok(Math.min(...seen.map((p) => p[0])) >= -1 + 0.4 - 1e-9);
    assert.ok(Math.max(...seen.map((p) => p[0])) <= 1 - 0.1 + 1e-9);
    assert.ok(Math.min(...seen.map((p) => p[1])) >= -1 + 0.6 - 1e-9);
    assert.ok(Math.max(...seen.map((p) => p[1])) <= 1 - 0.2 + 1e-9);
  });

  it('scales the distance with the size and survives an empty part', () => {
    const small = fitView(boxCorners(20, 20, 20), STANDARD_VIEWS.isometric, 'z', LENS, NO_INSET);
    const large = fitView(boxCorners(200, 200, 200), STANDARD_VIEWS.isometric, 'z', LENS, NO_INSET);
    close(large.distance / small.distance, 10);
    const none = fitView([], STANDARD_VIEWS.front, 'z', LENS, NO_INSET);
    assert.ok(Number.isFinite(none.distance) && none.distance > 0);
  });

  it('gives both projections nearly the same size, so that switching does not jump', () => {
    const points = boxCorners(100, 80, 60);
    const a = fitView(points, STANDARD_VIEWS.isometric, 'z', LENS, NO_INSET), b = fitView(points, STANDARD_VIEWS.isometric, 'z', { ...LENS, ortho: true }, NO_INSET);
    assert.ok(Math.abs(a.distance / b.distance - 1) < 0.15);
  });
});

describe('eyeOf', () => {
  // The old viewers used 0.001 to 100,000 for every part: lines and faces shared the same depth and broke up.
  for (const [what, size] of [['a 1 mm part', [1, 0.4, 0.2]], ['a 10 mm part', [10, 10, 10]], ['a 5 m part', [5000, 400, 120]]] as const) {
    it(`covers ${what} with a short range of depths`, () => {
      const points = boxCorners(size[0], size[1], size[2]);
      const radius = Math.hypot(...size) / 2;
      for (const ortho of [false, true]) {
        for (const name of names) {
          const view = fitView(points, STANDARD_VIEWS[name], 'z', { ...LENS, ortho }, NO_INSET);
          const b = basisOf(view.azimuth, view.elevation, 'z');
          const { position, near, far } = eyeOf(view, b, radius, ortho);
          assert.ok(near > 0 && far > near);
          assert.ok(far / near < 400, `${name}: ${far / near}`);
          for (let i = 0; i < points.length; i += 3) {
            const depth = dot(plus(position, [points[i], points[i + 1], points[i + 2]], -1), b.back);
            assert.ok(depth > near * 0.999 && depth < far * 1.001, `${name}: ${depth} outside ${near} to ${far}`);
          }
        }
      }
    });
  }
});

describe('eyeOf close to a long part', () => {
  it('leaves out what lies right beside the camera, so that the depths behind it stay exact', () => {
    const view = { ...fitView(boxCorners(5000, 60, 63), STANDARD_VIEWS.isometric, 'z', LENS, NO_INSET), distance: 275 };
    const { near, far } = eyeOf(view, basisOf(view.azimuth, view.elevation, 'z'), 2500, false);
    assert.ok(near >= 27 && near < 275 / 2, `near ${near}`);
    assert.ok(far / near < 400, `${far / near}`);
  });
});

describe('moving the camera', () => {
  const start = fitView(boxCorners(104, 60, 54), STANDARD_VIEWS.isometric, 'z', LENS, NO_INSET);
  const point: Vec3 = [30, -10, 12];

  it('zooms towards a point that stays where it is in the picture', () => {
    // The viewer first moves the target to the depth of the point under the pointer.
    const { back } = basisOf(start.azimuth, start.elevation, 'z');
    const on = plus(point, back, -dot(plus(point, start.target, -1), back));
    for (const ortho of [false, true]) {
      const lens = { ...LENS, ortho };
      const before = onScreen(on, start, lens), after = onScreen(on, zoomAbout(start, on, 0.25), lens);
      close(after[0], before[0]);
      close(after[1], before[1]);
    }
  });

  it('turns around a point that stays where it is in the picture, and stops above and below the part', () => {
    const before = onScreen(point, start, LENS);
    const turned = turnAbout(start, point, start.azimuth + 1.1, start.elevation - 0.4, 'z');
    const after = onScreen(point, turned, LENS);
    close(after[0], before[0]);
    close(after[1], before[1]);
    close(turnAbout(start, point, 0, 9, 'z').elevation, Math.PI / 2);
  });

  it('looks at the front from -Y and from above along Z in CAD files, and from +Z in files with Y up', () => {
    const back = (name: ViewName, up: 'y' | 'z') => basisOf(STANDARD_VIEWS[name].azimuth, STANDARD_VIEWS[name].elevation, up).back.map((v) => Math.round(v * 1e6) / 1e6 + 0);
    assert.deepEqual(back('front', 'z'), [0, -1, 0]);
    assert.deepEqual(back('right', 'z'), [1, 0, 0]);
    assert.deepEqual(back('top', 'z'), [0, 0, 1]);
    assert.deepEqual(back('front', 'y'), [0, 0, 1]);
    assert.deepEqual(back('top', 'y'), [0, 1, 0]);
  });

  it('finds the angles of a direction again', () => {
    for (const up of ['y', 'z'] as const) {
      const a = anglesOf(basisOf(0.7, -0.4, up).back, up);
      close(a.azimuth, 0.7);
      close(a.elevation, -0.4);
    }
  });

  it('moves the short way round between two views', () => {
    const half = between({ ...start, azimuth: 3 }, { ...start, azimuth: -3 }, 0.5);
    close(Math.abs(half.azimuth), Math.PI);
  });
});
