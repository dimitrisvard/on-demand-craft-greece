// Rough cost range of laser-cut sheet parts (roadmap WP 7.6): area times a factor per square metre, nothing else.
// It is not an offer: contour length, holes, nesting and finish are not in it. Pure: no clock, no I/O, units in the
// field names; the rate is an input (rows of public_estimate_rules), so this file holds no price.
// A later version in another language has to pass middleware/tools/expected/laser-cutting-cost.json.

/** One active row of public_estimate_rules for this tool. */
export interface AreaRate {
  material: string;
  /** Range of the rate: above thickness_from_mm, up to and including thickness_to_mm. */
  thickness_from_mm: number;
  thickness_to_mm: number;
  low_eur_per_m2: number;
  high_eur_per_m2: number;
  /** Smallest order value the range may show; null = none. */
  minimum_order_eur: number | null;
}

export interface LaserCostInput {
  length_mm: number;
  width_mm: number;
  thickness_mm: number;
  material: string;
  quantity_pcs: number;
}

export interface LaserCostResult {
  area_total_m2: number;
  cost_low_eur: number;
  cost_high_eur: number;
}

const positive = (x: number): boolean => Number.isFinite(x) && x > 0;

/** True for a rate that can be used: positive, low not above high. */
export function isAreaRate(r: AreaRate): boolean {
  return typeof r.material === 'string' && r.material !== ''
    && Number.isFinite(r.thickness_from_mm) && r.thickness_from_mm >= 0 && positive(r.thickness_to_mm) && r.thickness_to_mm > r.thickness_from_mm
    && positive(r.low_eur_per_m2) && positive(r.high_eur_per_m2) && r.low_eur_per_m2 <= r.high_eur_per_m2
    && (r.minimum_order_eur === null || (Number.isFinite(r.minimum_order_eur) && r.minimum_order_eur >= 0));
}

export function rateFor(rates: readonly AreaRate[], material: string, thickness_mm: number): AreaRate | null {
  return rates.find((r) => isAreaRate(r) && r.material === material && thickness_mm > r.thickness_from_mm && thickness_mm <= r.thickness_to_mm) ?? null;
}

/** null when an input is out of range or no rate covers the material and thickness. */
export function laserCost(i: LaserCostInput, rates: readonly AreaRate[]): LaserCostResult | null {
  if (![i.length_mm, i.width_mm, i.thickness_mm, i.quantity_pcs].every(positive) || !Number.isInteger(i.quantity_pcs)) return null;
  const rate = rateFor(rates, i.material, i.thickness_mm);
  if (!rate) return null;
  const area_total_m2 = (i.length_mm * i.width_mm * i.quantity_pcs) / 1_000_000;
  const floor = rate.minimum_order_eur ?? 0;
  return {
    area_total_m2,
    cost_low_eur: Math.max(area_total_m2 * rate.low_eur_per_m2, floor),
    cost_high_eur: Math.max(area_total_m2 * rate.high_eur_per_m2, floor),
  };
}
