// Rates of the laser cutting estimate (roadmap WP 7.6): which rows of public_estimate_rules can be used. One rule for
// the site (workers/site/src/tools.ts), the sitemap and the dashboard check (microns-ops) and the registry, so a rate
// that puts the page live always gives the page an example with a result.
//
//   material   exactly one of LASER_MATERIALS ('aluminum', not 'aluminium'); a row with another spelling is ignored
//   thickness  above thickness_from_mm, up to and including thickness_to_mm; part of the range the page accepts
import { isAreaRate, rateFor, type AreaRate } from './compute/laserCost';
import type { FamilyId } from './types';

export const LASER_MATERIALS: readonly FamilyId[] = ['steel', 'stainless-steel', 'aluminum', 'copper', 'brass', 'titanium'];
/** Thickness the input of the page accepts. */
export const LASER_THICKNESS_MM = { min: 0.1, max: 50 } as const;
const EXAMPLE_THICKNESS_MM = 2;

/** Columns of public_estimate_rules that rateOfRow reads. */
export const RATE_COLUMNS = 'material,thickness_from_mm,thickness_to_mm,low_eur_per_unit,high_eur_per_unit,minimum_order_eur';

export function isUsableRate(r: AreaRate): boolean {
  return isAreaRate(r) && (LASER_MATERIALS as readonly string[]).includes(r.material)
    && r.thickness_from_mm < LASER_THICKNESS_MM.max && r.thickness_to_mm >= LASER_THICKNESS_MM.min;
}

/** A row as a rate, or null when it cannot be used. */
export function rateOfRow(row: unknown): AreaRate | null {
  if (typeof row !== 'object' || row === null) return null;
  const r = row as Record<string, unknown>;
  const rate: AreaRate = {
    material: typeof r.material === 'string' ? r.material : '',
    thickness_from_mm: Number(r.thickness_from_mm ?? NaN),
    thickness_to_mm: Number(r.thickness_to_mm ?? NaN),
    low_eur_per_m2: Number(r.low_eur_per_unit ?? NaN),
    high_eur_per_m2: Number(r.high_eur_per_unit ?? NaN),
    minimum_order_eur: r.minimum_order_eur === null || r.minimum_order_eur === undefined ? null : Number(r.minimum_order_eur),
  };
  return isUsableRate(rate) ? rate : null;
}

/** The materials with a usable rate, in the order of LASER_MATERIALS. */
export function laserMaterials(rates: readonly AreaRate[]): FamilyId[] {
  return LASER_MATERIALS.filter((m) => rates.some((r) => isUsableRate(r) && r.material === m));
}

/** Thickness ranges with a rate, joined where they touch. `above` is not part of the range, `to` is. */
export function laserThicknesses(rates: readonly AreaRate[], material: string): Array<{ above: number; to: number }> {
  const out: Array<{ above: number; to: number }> = [];
  for (const r of rates.filter((x) => isUsableRate(x) && x.material === material).sort((a, b) => a.thickness_from_mm - b.thickness_from_mm)) {
    const last = out[out.length - 1];
    if (last && r.thickness_from_mm <= last.to) last.to = Math.max(last.to, r.thickness_to_mm);
    else out.push({ above: r.thickness_from_mm, to: r.thickness_to_mm });
  }
  return out;
}

/** Material and thickness the page opens with: 2 mm when a rate covers it, else the thickest sheet of the first range. */
export function laserExample(rates: readonly AreaRate[]): { material: string; thickness_mm: number } | null {
  const material = laserMaterials(rates)[0];
  if (!material) return null;
  if (rateFor(rates, material, EXAMPLE_THICKNESS_MM)) return { material, thickness_mm: EXAMPLE_THICKNESS_MM };
  return { material, thickness_mm: Math.min(laserThicknesses(rates, material)[0].to, LASER_THICKNESS_MM.max) };
}
