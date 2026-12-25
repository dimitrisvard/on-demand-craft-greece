// Rough price range of an order from the rates of public_estimate_rules (roadmap WP 10.4). Pure: the caller passes the
// rates, no price stands here, units in the field names.
//
//   m     = l * w * h * rho, or the entered weight of the raw piece
//   low   = max(minimum order, setup_low + n * m * (rate_low + finish_low)), high the same with the high values
//   A finish adds its own setup and rate; the largest minimum order counts.
// A later version in another language has to pass middleware/tools/expected/price-range.json.
import type { PriceRate } from '../rates';

export interface PriceRangeInput { process: string; material: string; finish: string | null; mass_per_piece_kg: number; quantity_pcs: number }
export interface PriceRangeResult { cost_low_eur: number; cost_high_eur: number; unit_low_eur: number; unit_high_eur: number; mass_total_kg: number }

export const blockMass_kg = (l_mm: number, w_mm: number, h_mm: number, density_g_cm3: number): number => (l_mm * w_mm * h_mm * density_g_cm3) / 1e6;

export const processRate = (rates: readonly PriceRate[], process: string, material: string): PriceRate | undefined =>
  rates.find((r) => r.process === process && r.finish === null && r.material === material);
/** A rate of the material itself comes before one for every material. */
export const finishRate = (rates: readonly PriceRate[], finish: string, material: string): PriceRate | undefined =>
  rates.find((r) => r.finish === finish && r.material === material) ?? rates.find((r) => r.finish === finish && r.material === '*');

/** null without a rate, for a weight that is not positive and a quantity that is not a whole number above zero. */
export function priceRange(i: PriceRangeInput, rates: readonly PriceRate[]): PriceRangeResult | null {
  const { mass_per_piece_kg: m, quantity_pcs: n } = i;
  const base = processRate(rates, i.process, i.material);
  const extra = i.finish === null ? null : finishRate(rates, i.finish, i.material);
  if (!base || extra === undefined || !Number.isFinite(m) || m <= 0 || !Number.isInteger(n) || n < 1) return null;
  const floor = Math.max(base.minimum_order_eur ?? 0, extra?.minimum_order_eur ?? 0);
  const total = (setup: 'setup_low_eur' | 'setup_high_eur', rate: 'low_eur_per_kg' | 'high_eur_per_kg'): number =>
    Math.max(floor, base[setup] + (extra?.[setup] ?? 0) + n * m * (base[rate] + (extra?.[rate] ?? 0)));
  const low = total('setup_low_eur', 'low_eur_per_kg');
  const high = total('setup_high_eur', 'high_eur_per_kg');
  return { cost_low_eur: low, cost_high_eur: high, unit_low_eur: low / n, unit_high_eur: high / n, mass_total_kg: n * m };
}
