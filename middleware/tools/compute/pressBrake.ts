// Air bending on a press brake (roadmap WP 10.4). Pure: no clock, no I/O, units in the field names.
//
//   F  = 1.42 * Rm * S^2 * l / V    bending force (machinemfg.com, "Calculation of sheet metal bending force in air
//                                   bending"; press brake makers print the same as F = 650 * S^2 * l / V for 450 MPa)
//   V  = 8 * S up to 6 mm, 10 * S above                    usual die opening (same source)
//   ri = 5 * V / 32                                        inside radius that the die gives (same source)
//   b  = 0.78 * V                                          shortest outer leg: the largest ratio of leg to die opening
//                                   in the bending guidelines of 247TailorSteel (0.8 to 8 mm, 90 degrees)
// A later version in another language has to pass middleware/tools/expected/press-brake-force.json.

export interface PressBrakeInput { thickness_mm: number; tensile_mpa: number; bend_length_mm: number; die_opening_mm: number }
export interface PressBrakeResult {
  force_kn: number;
  force_per_metre_kn: number;
  die_suggested_mm: number;
  inside_radius_mm: number;
  min_leg_mm: number;
}

/** Below this ratio of die opening to thickness the sheet is coined, and the formula does not hold (same source: V = 5 * S). */
export const SMALLEST_DIE = 5;
export const suggestedDie_mm = (thickness_mm: number): number => (thickness_mm <= 6 ? 8 : 10) * thickness_mm;

/** null for values that are not positive and for a die opening of 5 x thickness or less. */
export function pressBrake(i: PressBrakeInput): PressBrakeResult | null {
  const { thickness_mm: t, tensile_mpa: rm, bend_length_mm: l, die_opening_mm: v } = i;
  if (![t, rm, l, v].every((x) => Number.isFinite(x) && x > 0) || v <= SMALLEST_DIE * t) return null;
  const perMetre = (1.42 * rm * t * t) / v;
  return {
    force_kn: (perMetre * l) / 1000,
    force_per_metre_kn: perMetre,
    die_suggested_mm: suggestedDie_mm(t),
    inside_radius_mm: (5 * v) / 32,
    min_leg_mm: 0.78 * v,
  };
}
