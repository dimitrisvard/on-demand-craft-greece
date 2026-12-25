// Sheet gauges, inches and fractions of an inch to millimetres and back (roadmap WP 10.4). Pure, units in field names.
//
//   1 in = 25.4 mm (exact, by definition)
//   stainless  United States Standard Gauge, 15 U.S.C. 206: inches by gauge number (table below)
//   steel      Manufacturers' Standard Gauge: the weight of the US gauge (40 lb/ft2 per inch) at 41.82 lb/ft2 per
//              inch, so thickness = US gauge * 40 / 41.82; checked against the table on en.wikipedia.org/wiki/Sheet_metal
//   aluminium  Brown & Sharpe (American Wire Gauge): 0.005 in * 92^((36 - n) / 39); checked against
//              en.wikipedia.org/wiki/American_wire_gauge (the sheet metal table rounds it more)
// A later version in another language has to pass middleware/tools/expected/gauge-inch-converter.json.

export const MM_PER_INCH = 25.4;
export type GaugeSystem = 'gauge_steel' | 'gauge_stainless' | 'gauge_aluminium';
export const GAUGE_SYSTEMS: readonly GaugeSystem[] = ['gauge_steel', 'gauge_stainless', 'gauge_aluminium'];
export const GAUGE_MIN = 3;
export const GAUGE_MAX = 30;

const US_INCH: Readonly<Record<number, number>> = {
  3: 0.25, 4: 0.234375, 5: 0.21875, 6: 0.203125, 7: 0.1875, 8: 0.171875, 9: 0.15625, 10: 0.140625, 11: 0.125, 12: 0.109375, 13: 0.09375,
  14: 0.078125, 15: 0.0703125, 16: 0.0625, 17: 0.05625, 18: 0.05, 19: 0.04375, 20: 0.0375, 21: 0.034375, 22: 0.03125, 23: 0.028125, 24: 0.025,
  25: 0.021875, 26: 0.01875, 27: 0.0171875, 28: 0.015625, 29: 0.0140625, 30: 0.0125,
};

export function gaugeInch(system: GaugeSystem, gauge: number): number | null {
  const us = US_INCH[gauge];
  if (us === undefined) return null;
  if (system === 'gauge_stainless') return us;
  return system === 'gauge_steel' ? (us * 40) / 41.82 : 0.005 * 92 ** ((36 - gauge) / 39);
}

/** The nearest fraction in steps of 1/64 in, shortened: 0.3 -> 19/64, 1.5 -> 1 1/2. */
export function nearestFraction(inch: number): { text: string; inch: number } {
  const total = Math.round(inch * 64);
  const whole = Math.floor(total / 64);
  let top = total % 64;
  let bottom = 64;
  while (top > 0 && top % 2 === 0) { top /= 2; bottom /= 2; }
  return { text: top === 0 ? String(whole) : `${whole ? `${whole} ` : ''}${top}/${bottom}`, inch: total / 64 };
}

export interface LengthResult { mm: number; inch: number; fraction: string; fraction_error_mm: number }

/** null for a length that is not positive. */
export function convertMm(mm: number): LengthResult | null {
  if (!Number.isFinite(mm) || mm <= 0) return null;
  const inch = mm / MM_PER_INCH;
  const f = nearestFraction(inch);
  return { mm, inch, fraction: f.text, fraction_error_mm: f.inch * MM_PER_INCH - mm };
}
