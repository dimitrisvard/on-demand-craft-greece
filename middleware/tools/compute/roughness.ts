// Surface roughness Ra, Rz and N grades (roadmap WP 10.4). Pure: no clock, no I/O, units in the field names.
//
//   N grades   ISO 1302:1978, table 1 (IS 10719:1983): N12 = Ra 50 um, each grade below is half of it; the same series
//              in the roughness sheet of Strack
//   Rz         no fixed relation to Ra exists. Rz = 4 to 7 times Ra is the range Modern Machine Shop calls a safe
//              conversion for machined surfaces; the result is therefore printed as a range
//   1 um = 39.37 microinch
// A later version in another language has to pass middleware/tools/expected/surface-roughness.json.

/** Ra in um by N number. */
export const N_GRADES: ReadonlyArray<{ grade: string; ra_um: number }> = [
  { grade: 'N12', ra_um: 50 }, { grade: 'N11', ra_um: 25 }, { grade: 'N10', ra_um: 12.5 }, { grade: 'N9', ra_um: 6.3 },
  { grade: 'N8', ra_um: 3.2 }, { grade: 'N7', ra_um: 1.6 }, { grade: 'N6', ra_um: 0.8 }, { grade: 'N5', ra_um: 0.4 },
  { grade: 'N4', ra_um: 0.2 }, { grade: 'N3', ra_um: 0.1 }, { grade: 'N2', ra_um: 0.05 }, { grade: 'N1', ra_um: 0.025 },
];
export const RZ_FACTORS = [4, 7] as const;
export const raOfGrade = (grade: string): number => N_GRADES.find((g) => g.grade === grade)?.ra_um ?? NaN;

export interface RoughnessResult { ra_um: number; ra_uin: number; n_grade: string; rz_low_um: number; rz_high_um: number }

/** null outside N1 to N12. n_grade: the roughest grade that still keeps the entered Ra. */
export function roughness(ra_um: number): RoughnessResult | null {
  const grade = Number.isFinite(ra_um) && ra_um <= N_GRADES[0].ra_um ? N_GRADES.find((g) => g.ra_um <= ra_um + 1e-9) : undefined;
  return grade ? { ra_um, ra_uin: ra_um / 0.0254, n_grade: grade.grade, rz_low_um: RZ_FACTORS[0] * ra_um, rz_high_um: RZ_FACTORS[1] * ra_um } : null;
}

/** The Ra that surely belongs to an Rz: the largest factor gives the smallest Ra, and the other way round. */
export const raOfRz = (rz_um: number): { low_um: number; high_um: number } => ({ low_um: rz_um / RZ_FACTORS[1], high_um: rz_um / RZ_FACTORS[0] });
