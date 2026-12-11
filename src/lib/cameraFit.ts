// Fits a perspective camera to a part's bounding box (rebuild Phase 1, item 8). Pure, so it can be unit tested.
//
// The part is assumed to be centred on the origin (the caller moves it there). The camera looks at the origin from
// an isometric-like direction, at the distance where the bounding sphere fills the view with a small margin; near and
// far are derived from that distance so tiny and very large parts both stay inside the clipping range.

export interface Size3 { x: number; y: number; z: number }

export interface CameraFit {
  position: [number, number, number];
  target: [number, number, number];
  near: number;
  far: number;
  distance: number;
  radius: number;
}

/** Direction from the target to the camera (normalised below). */
const VIEW_DIR: [number, number, number] = [1, 0.75, 1];

export function fitCameraToBox(size: Size3, fovDeg = 40, aspect = 1, margin = 1.2): CameraFit {
  const sx = Math.abs(size.x) || 0;
  const sy = Math.abs(size.y) || 0;
  const sz = Math.abs(size.z) || 0;
  const radius = Math.max(Math.sqrt(sx * sx + sy * sy + sz * sz) / 2, 1e-3);
  const vFov = (fovDeg * Math.PI) / 180;
  // The narrower of the vertical and horizontal fields decides the distance.
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(aspect, 1e-3));
  const fov = Math.min(vFov, hFov);
  const distance = (radius / Math.sin(fov / 2)) * margin;
  const len = Math.hypot(...VIEW_DIR);
  const position = VIEW_DIR.map((c) => (c / len) * distance) as [number, number, number];
  return {
    position,
    target: [0, 0, 0],
    near: Math.max(distance / 1000, 1e-4),
    far: distance + radius * 10,
    distance,
    radius,
  };
}
