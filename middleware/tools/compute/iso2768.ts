// General tolerances after ISO 2768-1 and ISO 2768-2 (roadmap WP 10.4). Pure: no clock, no I/O, units in field names.
// Values: IS 2102-1:1993 and IS 2102-2:1993 (identical public full texts), checked against the tables on
// de.wikipedia.org/wiki/ISO_2768. ISO 2768-2 was withdrawn in 2021 (ISO 22081 took its place); drawings still name it.
// A later version in another language has to pass middleware/tools/expected/general-tolerances.json.

export type LinearClass = 'f' | 'm' | 'c' | 'v';
export type GeometricClass = 'H' | 'K' | 'L';
export const LINEAR_CLASSES: readonly LinearClass[] = ['f', 'm', 'c', 'v'];
export const GEOMETRIC_CLASSES: readonly GeometricClass[] = ['H', 'K', 'L'];

/** Upper ends of the size steps in mm; a size on the end belongs to the step below. */
export const LINEAR_STEPS_MM = [3, 6, 30, 120, 400, 1000, 2000, 4000] as const;
export const SMALLEST_MM = 0.5;
export const LINEAR_MM: Readonly<Record<LinearClass, ReadonlyArray<number | null>>> = {
  f: [0.05, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5, null],
  m: [0.1, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2, 2],
  c: [0.2, 0.3, 0.5, 0.8, 1.2, 2, 3, 4],
  v: [null, 0.5, 1, 1.5, 2.5, 4, 6, 8],
};
export const EDGE_STEPS_MM = [3, 6, Infinity];
export const EDGE_MM: Readonly<Record<LinearClass, readonly number[]>> = { f: [0.2, 0.5, 1], m: [0.2, 0.5, 1], c: [0.4, 1, 2], v: [0.4, 1, 2] };
export const ANGLE_STEPS_MM = [10, 50, 120, 400, Infinity];
export const ANGLE_MIN: Readonly<Record<LinearClass, readonly number[]>> = { f: [60, 30, 20, 10, 5], m: [60, 30, 20, 10, 5], c: [90, 60, 30, 15, 10], v: [180, 120, 60, 30, 20] };
export const FLAT_STEPS_MM = [10, 30, 100, 300, 1000, 3000];
export const FLAT_MM: Readonly<Record<GeometricClass, readonly number[]>> = { H: [0.02, 0.05, 0.1, 0.2, 0.3, 0.4], K: [0.05, 0.1, 0.2, 0.4, 0.6, 0.8], L: [0.1, 0.2, 0.4, 0.8, 1.2, 1.6] };
export const SQUARE_STEPS_MM = [100, 300, 1000, 3000];
export const SQUARE_MM: Readonly<Record<GeometricClass, readonly number[]>> = { H: [0.2, 0.3, 0.4, 0.5], K: [0.4, 0.6, 0.8, 1], L: [0.6, 1, 1.5, 2] };
export const SYMMETRY_MM: Readonly<Record<GeometricClass, readonly number[]>> = { H: [0.5, 0.5, 0.5, 0.5], K: [0.6, 0.6, 0.8, 1], L: [0.6, 1, 1.5, 2] };
export const RUNOUT_MM: Readonly<Record<GeometricClass, number>> = { H: 0.1, K: 0.2, L: 0.5 };

const at = (steps: readonly number[], size: number): number => steps.findIndex((end) => size <= end);

export interface GeneralToleranceInput { nominal_mm: number; linear_class: LinearClass; geometric_class: GeometricClass }
export interface GeneralToleranceResult {
  [field: string]: number | string;
  linear_tolerance_mm: number;
  size_min_mm: number;
  size_max_mm: number;
  /** Edge radius or chamfer of this nominal size. */
  edge_tolerance_mm: number;
  /** For an angle whose shorter side has the nominal size, in minutes of arc. */
  angle_tolerance_min: number;
}

/** null outside 0.5 to 4000 mm and where the class has no value. The geometric values end at 3000 mm. */
export function generalTolerance(i: GeneralToleranceInput): GeneralToleranceResult | null {
  const d = i.nominal_mm;
  if (!Number.isFinite(d) || d < SMALLEST_MM || !LINEAR_MM[i.linear_class] || !FLAT_MM[i.geometric_class]) return null;
  const t = LINEAR_MM[i.linear_class][at(LINEAR_STEPS_MM, d)];
  if (t === undefined || t === null) return null;
  const g = i.geometric_class;
  const square = at(SQUARE_STEPS_MM, d);
  return {
    linear_tolerance_mm: t,
    size_min_mm: d - t,
    size_max_mm: d + t,
    edge_tolerance_mm: EDGE_MM[i.linear_class][at(EDGE_STEPS_MM, d)],
    angle_tolerance_min: ANGLE_MIN[i.linear_class][at(ANGLE_STEPS_MM, d)],
    ...(square < 0 ? {} : {
      flatness_mm: FLAT_MM[g][at(FLAT_STEPS_MM, d)],
      perpendicularity_mm: SQUARE_MM[g][square],
      symmetry_mm: SYMMETRY_MM[g][square],
      runout_mm: RUNOUT_MM[g],
    }),
  };
}

/** 90 -> 1°30′ */
export function degreesMinutes(minutes: number): string {
  const deg = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${deg}°${rest ? `${String(rest).padStart(2, '0')}′` : ''}`;
}
