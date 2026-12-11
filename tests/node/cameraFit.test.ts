import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fitCameraToBox } from '../../src/lib/cameraFit.ts';

function insideClip(size: { x: number; y: number; z: number }) {
  const fit = fitCameraToBox(size);
  // Every corner of the box must lie between the near and far planes along the view direction.
  const dir = fit.position.map((c) => -c / fit.distance);
  const corners = [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [a * size.x / 2, b * size.y / 2, c * size.z / 2])));
  return corners.every((p) => {
    const rel = p.map((v, i) => v - fit.position[i]);
    const depth = rel.reduce((s, v, i) => s + v * dir[i], 0);
    return depth > fit.near && depth < fit.far;
  });
}

describe('fitCameraToBox', () => {
  it('fits a 10 mm part with the camera close and the part inside the clipping range', () => {
    const fit = fitCameraToBox({ x: 10, y: 10, z: 10 });
    assert.deepEqual(fit.target, [0, 0, 0]);
    assert.ok(fit.distance > fit.radius);
    assert.ok(fit.distance < 60);
    assert.equal(insideClip({ x: 10, y: 10, z: 10 }), true);
  });

  it('fits a 2,000 mm part (beyond the old fixed far plane) inside the clipping range', () => {
    const fit = fitCameraToBox({ x: 2000, y: 400, z: 120 });
    assert.ok(fit.far > 2000);
    assert.equal(insideClip({ x: 2000, y: 400, z: 120 }), true);
  });

  it('scales the distance with the size and survives an empty box', () => {
    assert.ok(Math.abs(fitCameraToBox({ x: 200, y: 200, z: 200 }).distance / fitCameraToBox({ x: 20, y: 20, z: 20 }).distance - 10) < 1e-6);
    const flat = fitCameraToBox({ x: 0, y: 0, z: 0 });
    assert.equal(Number.isFinite(flat.distance), true);
    assert.ok(flat.near > 0);
  });
});
