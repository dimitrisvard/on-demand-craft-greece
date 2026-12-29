// The camera of the 3D viewers as plain numbers (src/lib/viewer3d/partView.ts draws with it). Pure, so it is unit tested.
//
// A view is a point the camera looks at, a direction around it and a distance. Both projections share it: `distance` is
// where a perspective camera stands, and the orthographic picture shows the same height at the point looked at, so
// switching between the two does not change the size of the part.
// Directions: azimuth 0 looks at the front, 90 degrees at the right side; elevation 90 degrees looks from above.

export type Vec3 = [number, number, number];
/** Axis that points up. Front, right and top follow from it as in CAD programs. */
export type Up = 'y' | 'z';

export interface View { target: Vec3; azimuth: number; elevation: number; distance: number }

/** Screen axes in the space of the part: to the right, up, and from the part to the viewer. */
export interface Basis { right: Vec3; up: Vec3; back: Vec3 }

/** Half the opening of the camera as a slope, width by height, and the projection. */
export interface Lens { slope: number; aspect: number; ortho: boolean }

/** Share of the picture kept free at each side, 0 to 1. */
export interface Inset { left: number; right: number; top: number; bottom: number }

export type ViewName = 'front' | 'back' | 'top' | 'bottom' | 'left' | 'right' | 'isometric';

const Q = Math.PI / 2;
export const STANDARD_VIEWS: Record<ViewName, { azimuth: number; elevation: number }> = {
  front: { azimuth: 0, elevation: 0 },
  right: { azimuth: Q, elevation: 0 },
  back: { azimuth: 2 * Q, elevation: 0 },
  left: { azimuth: -Q, elevation: 0 },
  top: { azimuth: 0, elevation: Q },
  bottom: { azimuth: 0, elevation: -Q },
  isometric: { azimuth: Q / 2, elevation: Math.asin(1 / Math.sqrt(3)) },
};

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** a + b * k */
export const plus = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** To the right, towards the viewer and up, as seen from the front. */
const HOME: Record<Up, { right: Vec3; back: Vec3; up: Vec3 }> = {
  z: { right: [1, 0, 0], back: [0, -1, 0], up: [0, 0, 1] },
  y: { right: [1, 0, 0], back: [0, 0, 1], up: [0, 1, 0] },
};

export function basisOf(azimuth: number, elevation: number, up: Up): Basis {
  const h = HOME[up];
  const mix = (a: Vec3, ka: number, b: Vec3, kb: number): Vec3 => [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb];
  const ahead = mix(h.back, Math.cos(azimuth), h.right, Math.sin(azimuth));
  return {
    right: mix(h.right, Math.cos(azimuth), h.back, -Math.sin(azimuth)),
    up: mix(h.up, Math.cos(elevation), ahead, -Math.sin(elevation)),
    back: mix(ahead, Math.cos(elevation), h.up, Math.sin(elevation)),
  };
}

/** Azimuth and elevation of the camera that looks along `-back`. */
export function anglesOf(back: Vec3, up: Up): { azimuth: number; elevation: number } {
  const h = HOME[up];
  const l = Math.hypot(...back) || 1;
  const x = dot(back, h.right), y = dot(back, h.back);
  return { azimuth: Math.hypot(x, y) < 1e-9 * l ? 0 : Math.atan2(x, y), elevation: Math.asin(Math.max(-1, Math.min(1, dot(back, h.up) / l))) };
}

/**
 * The closest view in this direction that shows all points inside the free part of the picture, centred there.
 * `points`: x, y, z one after the other. Exact: every point is looked at, not a box or a ball around them.
 */
export function fitView(points: ArrayLike<number>, angles: { azimuth: number; elevation: number }, up: Up, lens: Lens, inset: Inset): View {
  const { right, up: high, back } = basisOf(angles.azimuth, angles.elevation, up);
  const sx = lens.slope * lens.aspect, sy = lens.slope;
  // How far each side of the picture lies from the line of sight, per unit of distance.
  const r = sx * (1 - 2 * inset.right), l = sx * (1 - 2 * inset.left), t = sy * (1 - 2 * inset.top), b = sy * (1 - 2 * inset.bottom);
  let R = -Infinity, L = -Infinity, T = -Infinity, B = -Infinity;
  for (let i = 0; i + 2 < points.length; i += 3) {
    const p0 = points[i], p1 = points[i + 1], p2 = points[i + 2];
    const x = p0 * right[0] + p1 * right[1] + p2 * right[2];
    const y = p0 * high[0] + p1 * high[1] + p2 * high[2];
    // A point nearer to a perspective camera needs more room.
    const z = lens.ortho ? 0 : p0 * back[0] + p1 * back[1] + p2 * back[2];
    R = Math.max(R, x + z * r); L = Math.max(L, z * l - x);
    T = Math.max(T, y + z * t); B = Math.max(B, z * b - y);
  }
  if (!Number.isFinite(R + L + T + B)) { R = L = T = B = 0; }
  const distance = Math.max((R + L) / (r + l), (T + B) / (t + b), 1e-6);
  const x = (R - L - distance * (r - l)) / 2, y = (T - B - distance * (t - b)) / 2;
  return { ...angles, distance, target: plus(plus([0, 0, 0], right, x), high, y) };
}

/** Closer (factor below 1) or further away, with `point` staying where it is in the picture. */
export function zoomAbout(view: View, point: Vec3, factor: number): View {
  return { ...view, distance: view.distance * factor, target: plus(point, plus(view.target, point, -1), factor) };
}

/** Turns the camera around `pivot`, which stays where it is in the picture. Never over the top. */
export function turnAbout(view: View, pivot: Vec3, azimuth: number, elevation: number, up: Up): View {
  const e = Math.max(-Q, Math.min(Q, elevation));
  const from = basisOf(view.azimuth, view.elevation, up), to = basisOf(azimuth, e, up);
  const arm = plus(view.target, pivot, -1);
  const target = plus(plus(plus(pivot, to.right, dot(arm, from.right)), to.up, dot(arm, from.up)), to.back, dot(arm, from.back));
  return { ...view, azimuth, elevation: e, target };
}

/**
 * Where the camera stands and which depths it covers, for a part of this radius around the origin. The range is kept as
 * short as the part allows: that is what keeps lines and faces apart in the depth buffer, from 1 mm to 5 m. What is nearer
 * to a perspective camera than a tenth of the way to the point looked at is left out: it would hide that point, and lines
 * that begin right beside the camera are too long for the graphics card to draw exactly.
 */
export function eyeOf(view: View, basis: Basis, radius: number, ortho: boolean): { position: Vec3; near: number; far: number } {
  // The place of an orthographic camera does not change the picture, so it stands outside the part.
  const distance = ortho ? view.distance + radius * 4 + Math.abs(dot(view.target, basis.back)) : view.distance;
  const position = plus(view.target, basis.back, distance);
  const middle = dot(position, basis.back);
  const far = Math.max(middle + radius, radius * 1e-3);
  return { position, near: Math.max(middle - radius, ortho ? 0 : Math.min(distance, radius) * 0.1), far: Math.max(far, distance * 1.01) };
}

/** Part of the way from one view to another, the short way round. */
export function between(from: View, to: View, k: number): View {
  const turn = 2 * Math.PI;
  const d = ((((to.azimuth - from.azimuth) % turn) + turn * 1.5) % turn) - Math.PI;
  const mix = (a: number, b: number) => a + (b - a) * k;
  return {
    azimuth: from.azimuth + d * k,
    elevation: mix(from.elevation, to.elevation),
    distance: Math.exp(mix(Math.log(from.distance), Math.log(to.distance))),
    target: [mix(from.target[0], to.target[0]), mix(from.target[1], to.target[1]), mix(from.target[2], to.target[2])],
  };
}
