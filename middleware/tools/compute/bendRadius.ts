// Smallest inside radius for cold bending by 90 degrees, and the distance of a hole from the bend (roadmap WP 10.4).
// Pure: no clock, no I/O, units in the field names.
//
//   Steel      EN 10025-2, recommended smallest inside radius for cold flanging of the grades for cold forming, by
//              thickness and bending line across (transverse) or along (parallel) the rolling direction; read from
//              the data sheets of thyssenkrupp Materials for S235JR and S355J2.
//   Aluminium  EN 485-2, bend radius at 90 degrees as a multiple of the thickness ("for information only"); read from
//              color-metal.ro and, for 5083 H111 and 6082 T6, also from the BIKAR data sheets.
//   Hole       distance from the edge of the hole to the bend = 2.5 * t + r, a rule of thumb of design guides.
// Grades without a public source (S275, stainless steel) are not in the list. A later version in another language has
// to pass middleware/tools/expected/minimum-bend-radius.json.

export type BendDirection = 'transverse' | 'parallel';

const STEEL_FROM_MM = 1;
export const STEEL_STEPS_MM = [1.5, 2.5, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 18, 20, 25, 30] as const;
export const STEEL_MM: Readonly<Record<string, Readonly<Record<BendDirection, readonly number[]>>>> = {
  S235JRC: {
    transverse: [1.6, 2.5, 3, 5, 6, 8, 10, 12, 16, 20, 25, 28, 36, 40, 50, 60],
    parallel: [1.6, 2.5, 3, 6, 8, 10, 12, 16, 20, 25, 28, 32, 40, 45, 55, 70],
  },
  S355J2C: {
    transverse: [2.5, 4, 5, 6, 8, 10, 12, 16, 20, 25, 32, 36, 45, 50, 65, 80],
    parallel: [2.5, 4, 5, 8, 10, 12, 16, 20, 25, 32, 36, 40, 50, 63, 75, 90],
  },
};
/** [thickness up to mm, factor of the thickness] */
export const ALUMINIUM: Readonly<Record<string, { above_mm: number; steps: ReadonlyArray<readonly [number, number]> }>> = {
  'EN AW-5754 H111': { above_mm: 0.2, steps: [[0.5, 0], [1.5, 0.5], [3, 1], [6, 1], [12.5, 2]] },
  'EN AW-5754 H22': { above_mm: 0.2, steps: [[0.5, 0.5], [1.5, 1], [3, 1.5], [6, 1.5], [12.5, 2.5]] },
  'EN AW-5083 H111': { above_mm: 0.2, steps: [[0.5, 0.5], [1.5, 1], [3, 1], [6.3, 1.5], [12.5, 2.5]] },
  'EN AW-6082 T6': { above_mm: 0.4, steps: [[1.5, 2.5], [3, 3.5], [6, 4.5], [12.5, 6]] },
};
export const BEND_GRADES = [...Object.keys(STEEL_MM), ...Object.keys(ALUMINIUM)] as const;
export const isSteel = (grade: string): boolean => grade in STEEL_MM;

/** Thickness with a value: above the first number, up to and including the second. */
export function bendRange_mm(grade: string): { above: number; to: number } | null {
  if (isSteel(grade)) return { above: STEEL_FROM_MM, to: STEEL_STEPS_MM[STEEL_STEPS_MM.length - 1] };
  const a = ALUMINIUM[grade];
  return a ? { above: a.above_mm, to: a.steps[a.steps.length - 1][0] } : null;
}

export interface BendRadiusInput { grade: string; thickness_mm: number; direction?: BendDirection }
export interface BendRadiusResult { min_radius_mm: number; radius_factor: number; hole_distance_mm: number }

/** null for an unknown grade and a thickness the table does not cover. */
export function minimumBendRadius(i: BendRadiusInput): BendRadiusResult | null {
  const t = i.thickness_mm;
  const range = bendRange_mm(i.grade);
  if (!range || !Number.isFinite(t) || t <= range.above || t > range.to) return null;
  const r = isSteel(i.grade)
    ? STEEL_MM[i.grade][i.direction ?? 'transverse'][STEEL_STEPS_MM.findIndex((end) => t <= end)]
    : ALUMINIUM[i.grade].steps.find(([end]) => t <= end)![1] * t;
  return { min_radius_mm: r, radius_factor: r / t, hole_distance_mm: 2.5 * t + r };
}
