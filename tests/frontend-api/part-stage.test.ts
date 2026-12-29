// The one graphics context that all small pictures of a page share (src/lib/viewer3d/stage.ts): browsers drop the oldest
// of more than about 16, and with it the picture.
import type { WebGLRenderer } from 'three';

const made = vi.hoisted(() => [] as { lost: boolean; destroyed: boolean; programs: { usedTimes: number }[]; size: number[] }[]);
vi.mock('@/lib/viewer3d/studio', () => ({
  createRenderer: () => {
    const r = { lost: false, destroyed: false, programs: [{ usedTimes: 1 }], size: [0, 0] };
    made.push(r);
    return Object.assign(r, {
      info: { programs: r.programs }, domElement: { get width() { return r.size[0]; }, get height() { return r.size[1]; } },
      getContext: () => ({ isContextLost: () => r.lost }), setSize(w: number, h: number) { r.size = [w, h]; }, setViewport() {}, dispose() {},
    });
  },
  destroyRenderer: (r: unknown) => { (r as (typeof made)[0]).destroyed = true; },
}));
import { sharedStage } from '@/lib/viewer3d/stage';

const canvas = () => {
  const c = document.createElement('canvas');
  const drawImage = vi.fn();
  vi.spyOn(c, 'getContext').mockReturnValue({ clearRect() {}, drawImage } as unknown as null);
  return { c, drawImage };
};
const nothing = (_: WebGLRenderer) => {};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.runAllTimers(); vi.useRealTimers(); made.length = 0; });

it('makes one context for a whole page of parts, and gives it back when nobody has used it for a while', () => {
  for (let i = 0; i < 20; i++) { const s = sharedStage(canvas().c); s.show(256, 256, nothing); s.release(); s.release(); }
  expect(made).toHaveLength(1);
  vi.advanceTimersByTime(10_000);
  const last = sharedStage(canvas().c);
  vi.advanceTimersByTime(60_000);
  expect(made[0].destroyed).toBe(false);
  last.release();
  vi.advanceTimersByTime(60_000);
  expect(made[0].destroyed).toBe(true);
  sharedStage(canvas().c).release();
  expect(made).toHaveLength(2);
});

it('goes on with a new context when the browser has taken the old one away', () => {
  const s = sharedStage(canvas().c);
  s.show(10, 10, nothing);
  made[0].lost = true;
  const used: unknown[] = [];
  s.show(10, 10, (r) => used.push(r));
  expect(used).toEqual([made[1]]);
  s.release();
});

it('copies just the picture, also from a drawing area that a larger picture has left behind, and keeps the shaders', () => {
  const large = canvas(), small = canvas();
  const a = sharedStage(large.c), b = sharedStage(small.c);
  a.show(800, 600, nothing);
  b.show(200, 100, nothing);
  expect([small.c.width, small.c.height]).toEqual([200, 100]);
  // The picture lies at the bottom left of the drawing area.
  expect(small.drawImage.mock.calls[0].slice(1)).toEqual([0, 500, 200, 100, 0, 0, 200, 100]);
  // One user more than there are, once: three.js throws a shader away when the last part that uses it goes.
  expect(made[0].programs[0].usedTimes).toBe(2);
  a.release();
  b.release();
});
