// Bend data for the tests of roadmap WP 10.5. EXAMPLE numbers, calculated from made-up K-factors; no value of a workshop.
import { bendOf, BEND_DATA_PAGE, type BendData, type BendRule } from '../../../../middleware/bend-data/rules';

export const testRule = (r: Partial<BendRule> = {}): BendRule => {
  const base = { material: 'Test steel 1', thickness_mm: 2, tool: 'Test V16', die_opening_mm: 16, inside_radius_mm: 2, k_factor: 0.41, min_flange_mm: 12, standard: true, ...r };
  return { ...base, bend_deduction_mm: r.bend_deduction_mm ?? Number(bendOf(base)!.bend_deduction_mm.toFixed(2)) };
};

/** Two materials; two radii in one thickness; rows not in order; a rule without a die. */
export const testBendData = (o: Partial<BendData> = {}): BendData => ({
  schema: 1, status: 'workshop', name: 'Microns Hub bend data', version: 3, date: '2026-12-24', page: BEND_DATA_PAGE, process: 'Sheet metal bending', bend_angle_deg: 90,
  rules: [
    testRule({ inside_radius_mm: 3, k_factor: 0.437, die_opening_mm: 20, tool: 'Test V20', min_flange_mm: 14.5, standard: false }),
    testRule(),
    testRule({ thickness_mm: 1, inside_radius_mm: 1, k_factor: 0.383, die_opening_mm: 8, tool: 'Test V8', min_flange_mm: 6 }),
    testRule({ thickness_mm: 20, inside_radius_mm: 30, k_factor: 0.4, die_opening_mm: 160, tool: 'Test V160', min_flange_mm: 120 }),
    testRule({ material: 'Alu Größe 2', thickness_mm: 1.5, inside_radius_mm: 1.2, k_factor: 0.35, die_opening_mm: null, tool: 'Test folder', min_flange_mm: 4 }),
  ],
  ...o,
});
