// Limits and fits after ISO 286 for nominal sizes up to 500 mm (roadmap WP 7.6). Pure: no clock, no I/O, units in the
// field names. A later version in another language has to pass middleware/tools/expected/fits-tolerances.json.
//
// Two layers, on purpose:
//   - itFormula_um / shaftFormula_um are the published formulas (ISO 286-1:1988, annex A, tables 7 to 10): i = 0.45
//     * cbrt(D) + 0.001 * D with D the geometric mean of the size step, IT6 = 10 i, IT7 = 16 i, ..., d = 16 D^0.44 ...
//   - IT_UM and SHAFT_UM are the tabulated values (tables 1 and 2). The standard states that the tables are
//     definitive and that some of them depart from the rounded formula, so results come from the tables.
// The tests compute every table cell from the formulas and name each cell where the standard departs from them.
// Hole deviations are derived from the shaft ones by the rule of A.4.2 (mirror, plus delta = ITn - IT(n-1)).

/** Upper ends of the main size steps in mm; a step runs from above the previous end up to and including its own. */
export const MAIN_STEPS_MM = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500] as const;
/** Upper ends of the intermediate steps, used by r and s (and R and S) above 50 mm. */
export const FINE_STEPS_MM = [3, 6, 10, 18, 30, 50, 65, 80, 100, 120, 140, 160, 180, 200, 225, 250, 280, 315, 355, 400, 450, 500] as const;

export const GRADES = [5, 6, 7, 8, 9, 10, 11] as const;
export type Grade = (typeof GRADES)[number];

/** ISO 286-1 table 1, micrometres, one value per main step. IT4 is needed for the delta of grade 5. */
export const IT_UM: Readonly<Record<4 | Grade, readonly number[]>> = {
  4: [3, 4, 4, 5, 6, 7, 8, 10, 12, 14, 16, 18, 20],
  5: [4, 5, 6, 8, 9, 11, 13, 15, 18, 20, 23, 25, 27],
  6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40],
  7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63],
  8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97],
  9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155],
  10: [40, 48, 58, 70, 84, 100, 120, 140, 160, 185, 210, 230, 250],
  11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400],
};

export type ShaftLetter = 'd' | 'e' | 'f' | 'g' | 'h' | 'js' | 'k' | 'm' | 'n' | 'p' | 'r' | 's';
export type HoleLetter = 'D' | 'E' | 'F' | 'G' | 'H' | 'JS' | 'K' | 'M' | 'N' | 'P' | 'R' | 'S';
type TableLetter = Exclude<ShaftLetter, 'h' | 'js'>;

/** ISO 286-1 table 2, micrometres: size of es for d to g (which is negative), ei for k to s. r and s use FINE_STEPS_MM. */
export const SHAFT_UM: Readonly<Record<TableLetter, readonly number[]>> = {
  d: [20, 30, 40, 50, 65, 80, 100, 120, 145, 170, 190, 210, 230],
  e: [14, 20, 25, 32, 40, 50, 60, 72, 85, 100, 110, 125, 135],
  f: [6, 10, 13, 16, 20, 25, 30, 36, 43, 50, 56, 62, 68],
  g: [2, 4, 5, 6, 7, 9, 10, 12, 14, 15, 17, 18, 20],
  k: [0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 5],
  m: [2, 4, 6, 7, 8, 9, 11, 13, 15, 17, 20, 21, 23],
  n: [4, 8, 10, 12, 15, 17, 20, 23, 27, 31, 34, 37, 40],
  p: [6, 12, 15, 18, 22, 26, 32, 37, 43, 50, 56, 62, 68],
  r: [10, 15, 19, 23, 28, 34, 41, 43, 51, 54, 63, 65, 68, 77, 80, 84, 94, 98, 108, 114, 126, 132],
  s: [14, 19, 23, 28, 35, 43, 53, 59, 71, 79, 92, 100, 108, 122, 130, 140, 158, 170, 190, 208, 232, 252],
};

/** Grades offered per letter: classes that ISO 286-2 tabulates for every size step up to 500 mm. */
export const SHAFT_GRADES: Readonly<Record<ShaftLetter, readonly Grade[]>> = {
  d: [7, 8, 9, 10, 11], e: [6, 7, 8, 9, 10], f: [5, 6, 7, 8, 9], g: [5, 6, 7, 8], h: GRADES, js: GRADES,
  k: [5, 6, 7], m: [5, 6, 7], n: [5, 6, 7], p: [5, 6, 7], r: [5, 6, 7], s: [5, 6, 7],
};
export const HOLE_GRADES: Readonly<Record<HoleLetter, readonly Grade[]>> = {
  D: [7, 8, 9, 10, 11], E: [6, 7, 8, 9, 10], F: [6, 7, 8, 9], G: [6, 7, 8], H: GRADES, JS: GRADES,
  K: [5, 6, 7, 8], M: [5, 6, 7, 8], N: [5, 6, 7, 8, 9], P: [5, 6, 7, 8, 9], R: [6, 7, 8], S: [6, 7, 8],
};

export interface Limits {
  upper_um: number;
  lower_um: number;
}

const stepIndex = (steps: readonly number[], d_mm: number): number => steps.findIndex((end) => d_mm <= end);

export function validNominal(d_mm: number): boolean {
  return Number.isFinite(d_mm) && d_mm > 0 && d_mm <= 500;
}

export function itValue_um(d_mm: number, grade: 4 | Grade): number {
  return IT_UM[grade][stepIndex(MAIN_STEPS_MM, d_mm)];
}

function tableValue(letter: TableLetter, d_mm: number): number {
  return SHAFT_UM[letter][stepIndex(letter === 'r' || letter === 's' ? FINE_STEPS_MM : MAIN_STEPS_MM, d_mm)];
}

/** Limit deviations of a shaft class, or null for a class or size this tool does not offer. */
export function shaftLimits_um(d_mm: number, letter: ShaftLetter, grade: Grade): Limits | null {
  if (!validNominal(d_mm) || !SHAFT_GRADES[letter]?.includes(grade)) return null;
  const it = itValue_um(d_mm, grade);
  if (letter === 'h') return { upper_um: 0, lower_um: -it };
  if (letter === 'js') return { upper_um: it / 2, lower_um: -it / 2 };
  const v = tableValue(letter, d_mm);
  if (letter === 'd' || letter === 'e' || letter === 'f' || letter === 'g') return { upper_um: -v, lower_um: -v - it };
  return { upper_um: v + it, lower_um: v };
}

/** Limit deviations of a hole class, or null for a class or size this tool does not offer. */
export function holeLimits_um(d_mm: number, letter: HoleLetter, grade: Grade): Limits | null {
  if (!validNominal(d_mm) || !HOLE_GRADES[letter]?.includes(grade)) return null;
  const it = itValue_um(d_mm, grade);
  if (letter === 'H') return { upper_um: it, lower_um: 0 };
  if (letter === 'JS') return { upper_um: it / 2, lower_um: -it / 2 };
  const v = tableValue(letter.toLowerCase() as TableLetter, d_mm);
  if (letter === 'D' || letter === 'E' || letter === 'F' || letter === 'G') return { upper_um: v + it, lower_um: v };
  // K to S: the shaft value mirrored, plus delta above 3 mm (K, M, N up to IT8; P to S up to IT7).
  const withDelta = d_mm > 3 && grade <= (letter === 'K' || letter === 'M' || letter === 'N' ? 8 : 7);
  const delta = withDelta ? it - itValue_um(d_mm, (grade - 1) as 4 | Grade) : 0;
  let es = -v + delta;
  if (letter === 'N' && grade > 8 && d_mm > 3) es = 0;
  // Table 3, note 4: M6 from 250 to 315 mm has ES = -9 instead of -11.
  if (letter === 'M' && grade === 6 && d_mm > 250 && d_mm <= 315) es = -9;
  return { upper_um: es, lower_um: es - it };
}

export type FitKind = 'clearance' | 'transition' | 'interference';

export interface FitInput {
  nominal_mm: number;
  /** Tolerance class of the hole, for example "H7". */
  hole_class: string;
  /** Tolerance class of the shaft, for example "g6". */
  shaft_class: string;
}

export interface FitResult {
  hole_upper_um: number;
  hole_lower_um: number;
  shaft_upper_um: number;
  shaft_lower_um: number;
  hole_max_mm: number;
  hole_min_mm: number;
  shaft_max_mm: number;
  shaft_min_mm: number;
  /** Largest and smallest clearance; a negative clearance is an interference. */
  clearance_max_um: number;
  clearance_min_um: number;
  fit: FitKind;
}

export function parseClass(value: string): { letter: string; grade: number } | null {
  const m = /^([A-Za-z]{1,2})(\d{1,2})$/.exec(value);
  return m ? { letter: m[1], grade: Number(m[2]) } : null;
}

export function fit(i: FitInput): FitResult | null {
  const h = parseClass(i.hole_class);
  const s = parseClass(i.shaft_class);
  if (!h || !s) return null;
  const hole = holeLimits_um(i.nominal_mm, h.letter as HoleLetter, h.grade as Grade);
  const shaft = shaftLimits_um(i.nominal_mm, s.letter as ShaftLetter, s.grade as Grade);
  if (!hole || !shaft) return null;
  const clearance_max_um = hole.upper_um - shaft.lower_um;
  const clearance_min_um = hole.lower_um - shaft.upper_um;
  return {
    hole_upper_um: hole.upper_um, hole_lower_um: hole.lower_um, shaft_upper_um: shaft.upper_um, shaft_lower_um: shaft.lower_um,
    hole_max_mm: i.nominal_mm + hole.upper_um / 1000, hole_min_mm: i.nominal_mm + hole.lower_um / 1000,
    shaft_max_mm: i.nominal_mm + shaft.upper_um / 1000, shaft_min_mm: i.nominal_mm + shaft.lower_um / 1000,
    clearance_max_um, clearance_min_um,
    fit: clearance_min_um >= 0 ? 'clearance' : clearance_max_um <= 0 ? 'interference' : 'transition',
  };
}

// ── The published formulas (annex A), for the check against the tables ───────────────────────────────────────────

/** Geometric mean of the step a size lies in; the first step counts from 1 mm (A.2). */
export function stepMean_mm(steps: readonly number[], index: number): number {
  return Math.sqrt((index === 0 ? 1 : steps[index - 1]) * steps[index]);
}

const roundTo = (value: number, multiple: number): number => Math.round(value / multiple) * multiple;

const IT_FACTOR: Readonly<Record<Grade, number>> = { 5: 7, 6: 10, 7: 16, 8: 25, 9: 40, 10: 64, 11: 100 };

/** Table 7 with the rounding of table 8. */
export function itFormula_um(mean_mm: number, grade: Grade): number {
  const i_um = 0.45 * Math.cbrt(mean_mm) + 0.001 * mean_mm;
  const v = IT_FACTOR[grade] * i_um;
  return roundTo(v, v <= 100 ? 1 : v <= 200 ? 5 : 10);
}

/** Table 9 with the rounding of table 10; m needs the tabulated IT6 and IT7. p, r and s have no exact formula. */
export function shaftFormula_um(letter: 'd' | 'e' | 'f' | 'g' | 'k' | 'm' | 'n', mean_mm: number, it6_um: number, it7_um: number): number {
  const clear = (v: number): number => roundTo(v, v <= 45 ? 1 : v <= 60 ? 2 : v <= 200 ? 5 : 10);
  switch (letter) {
    case 'd': return clear(16 * mean_mm ** 0.44);
    case 'e': return clear(11 * mean_mm ** 0.41);
    case 'f': return clear(5.5 * mean_mm ** 0.41);
    case 'g': return clear(2.5 * mean_mm ** 0.34);
    case 'k': return Math.round(0.6 * Math.cbrt(mean_mm));
    case 'm': return it7_um - it6_um;
    case 'n': return Math.round(5 * mean_mm ** 0.34);
  }
}
