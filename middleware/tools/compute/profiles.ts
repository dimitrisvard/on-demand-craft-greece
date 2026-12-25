// Weight of bars and tubes, and surface area of simple parts (roadmap WP 10.4). Pure, units in the field names.
//
//   m = A * l * rho          A = cross-section
//   round pi/4*d^2, square a^2, flat a*b, hexagon sqrt(3)/2*s^2 (s = width across flats),
//   round tube pi*(d - t)*t, rectangular tube 2*t*(a + b - 2*t) (sharp corners)
//   surface = outside area with both ends; a tube is counted outside, inside and at its end rings
// Plane geometry; compared with the weight tables named in expected/bar-tube-weight.json and expected/surface-area.json,
// which a later version in another language has to pass.

export type ProfileShape = 'round_bar' | 'square_bar' | 'flat_bar' | 'hex_bar' | 'round_tube' | 'rect_tube';
export const PROFILE_SHAPES: readonly ProfileShape[] = ['round_bar', 'square_bar', 'flat_bar', 'hex_bar', 'round_tube', 'rect_tube'];

export interface ProfileInput {
  shape: ProfileShape;
  /** Diameter, side or width across flats. */
  size_a_mm: number;
  /** Second side of a flat bar or rectangular tube. */
  size_b_mm?: number;
  wall_mm?: number;
}

const ok = (...x: Array<number | undefined>): boolean => x.every((v) => v !== undefined && Number.isFinite(v) && v > 0);

/** Cross-section in mm2; null for values that are not positive and for a wall of half the smallest side or more. */
export function sectionArea_mm2(i: ProfileInput): number | null {
  const { size_a_mm: a, size_b_mm: b = NaN, wall_mm: t = NaN } = i;
  if (!ok(a)) return null;
  switch (i.shape) {
    case 'round_bar': return (Math.PI / 4) * a * a;
    case 'square_bar': return a * a;
    case 'hex_bar': return (Math.sqrt(3) / 2) * a * a;
    case 'flat_bar': return ok(b) ? a * b : null;
    case 'round_tube': return ok(t) && 2 * t < a ? Math.PI * (a - t) * t : null;
    case 'rect_tube': return ok(b, t) && 2 * t < Math.min(a, b) ? 2 * t * (a + b - 2 * t) : null;
    default: return null;
  }
}

export interface ProfileWeightInput extends ProfileInput { length_mm: number; density_g_cm3: number; quantity_pcs: number }
export interface ProfileWeightResult { mass_per_metre_kg: number; mass_per_piece_kg: number; mass_total_kg: number }

export function profileWeight(i: ProfileWeightInput): ProfileWeightResult | null {
  const area = sectionArea_mm2(i);
  if (area === null || !ok(i.length_mm, i.density_g_cm3, i.quantity_pcs) || !Number.isInteger(i.quantity_pcs)) return null;
  const perMetre = (area * i.density_g_cm3) / 1000;
  const piece = (perMetre * i.length_mm) / 1000;
  return { mass_per_metre_kg: perMetre, mass_per_piece_kg: piece, mass_total_kg: piece * i.quantity_pcs };
}

export type AreaShape = 'plate' | 'round_bar' | 'round_tube';
export const AREA_SHAPES: readonly AreaShape[] = ['plate', 'round_bar', 'round_tube'];
export interface SurfaceInput {
  shape: AreaShape;
  length_mm: number;
  width_mm?: number;
  thickness_mm?: number;
  diameter_mm?: number;
  wall_mm?: number;
  quantity_pcs: number;
}
export interface SurfaceResult { area_piece_dm2: number; area_total_m2: number }

/** null for values that are not positive and for a wall of half the diameter or more. */
export function surfaceArea(i: SurfaceInput): SurfaceResult | null {
  const { length_mm: l, width_mm: w = NaN, thickness_mm: s = NaN, diameter_mm: d = NaN, wall_mm: t = NaN } = i;
  if (!ok(l, i.quantity_pcs) || !Number.isInteger(i.quantity_pcs)) return null;
  let mm2: number;
  if (i.shape === 'plate') {
    if (!ok(w, s)) return null;
    mm2 = 2 * (l * w + l * s + w * s);
  } else if (i.shape === 'round_bar') {
    if (!ok(d)) return null;
    mm2 = Math.PI * d * l + (Math.PI / 2) * d * d;
  } else {
    if (!ok(d, t) || 2 * t >= d) return null;
    mm2 = 2 * Math.PI * (d - t) * l + 2 * Math.PI * (d - t) * t;
  }
  return { area_piece_dm2: mm2 / 1e4, area_total_m2: (mm2 * i.quantity_pcs) / 1e6 };
}
