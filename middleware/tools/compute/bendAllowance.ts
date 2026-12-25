// Bend allowance and flat length of one bend (roadmap WP 7.6). Pure: no clock, no I/O, units in the field names.
// A later version in another language has to pass middleware/tools/expected/bend-allowance.json.
//
//   BA   = pi/180 * A * (R + K*T)          arc length of the neutral line
//   OSSB = (R + T) * tan(A/2)              outside setback: tangent point to the apex of the outer faces
//   BD   = 2 * OSSB - BA                   bend deduction
//   flat = leg_a + leg_b - BD              legs measured from the edge to the apex of the outer faces
//
// A is the angle the sheet is bent through (0 = flat), not the angle that remains between the legs.

export interface BendAllowanceInput {
  thickness_mm: number;
  inside_radius_mm: number;
  bend_angle_deg: number;
  /** Position of the neutral line as a share of the thickness (0 to 0.5). */
  k_factor: number;
  leg_a_mm: number;
  leg_b_mm: number;
}

export interface BendAllowanceResult {
  bend_allowance_mm: number;
  outside_setback_mm: number;
  bend_deduction_mm: number;
  flat_length_mm: number;
}

/** null when an input is out of range or a leg is shorter than its own setback. */
export function bendAllowance(i: BendAllowanceInput): BendAllowanceResult | null {
  const { thickness_mm: t, inside_radius_mm: r, bend_angle_deg: a, k_factor: k, leg_a_mm, leg_b_mm } = i;
  if (![t, r, a, k, leg_a_mm, leg_b_mm].every(Number.isFinite)) return null;
  if (t <= 0 || r < 0 || a <= 0 || a >= 180 || k < 0 || k > 0.5) return null;
  const bend_allowance_mm = (Math.PI / 180) * a * (r + k * t);
  const outside_setback_mm = (r + t) * Math.tan((Math.PI / 180) * (a / 2));
  if (leg_a_mm < outside_setback_mm || leg_b_mm < outside_setback_mm) return null;
  const bend_deduction_mm = 2 * outside_setback_mm - bend_allowance_mm;
  return { bend_allowance_mm, outside_setback_mm, bend_deduction_mm, flat_length_mm: leg_a_mm + leg_b_mm - bend_deduction_mm };
}
