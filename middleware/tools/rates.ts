// Rates of public_estimate_rules (roadmap WP 7.6 and 10.4): which rows can be used, by column tool:
//   laser-cutting-cost            EUR per m2 for a family and a thickness range (AreaRate, below)
//   price-range:<process>         EUR per kg of raw piece and setup per order for a material (PriceRate)
//   price-range:finish:<finish>   the same, added for a surface finish; material '*' = every material
//   material-price                the owner's own price band of a material with its date (MaterialBand)
// In the last three the unit is 'kg', the material an id of materialList.ts, and the thickness columns mean nothing
// (0 and any number above). Nothing else of the database may ever get here, above all no pricing_rules.
//
// Laser:  One rule for
// the site (workers/site/src/tools.ts), the sitemap and the dashboard check (microns-ops) and the registry, so a rate
// that puts the page live always gives the page an example with a result.
//
//   material   exactly one of LASER_MATERIALS ('aluminum', not 'aluminium'); a row with another spelling is ignored
//   thickness  above thickness_from_mm, up to and including thickness_to_mm; part of the range the page accepts
import { isAreaRate, rateFor, type AreaRate } from './compute/laserCost';
import { listMaterial } from './materialList';
import type { FamilyId } from './types';

export const LASER_MATERIALS: readonly FamilyId[] = ['steel', 'stainless-steel', 'aluminum', 'copper', 'brass', 'titanium'];
/** Thickness the input of the page accepts. */
export const LASER_THICKNESS_MM = { min: 0.1, max: 50 } as const;
const EXAMPLE_THICKNESS_MM = 2;

/** Columns of public_estimate_rules that rateOfRow reads. */
export const RATE_COLUMNS = 'material,thickness_from_mm,thickness_to_mm,low_eur_per_unit,high_eur_per_unit,minimum_order_eur';

/** The columns the rows with a setup amount or a date need as well. */
export const ALL_RATE_COLUMNS = `tool,unit,${RATE_COLUMNS},setup_low_eur,setup_high_eur,valid_on`;

/** Processes of the quote form that can have a price range. */
export const PRICE_PROCESSES = ['cnc-milling', 'turning', 'sheet-metal', 'laser-cutting', '3d-printing', 'injection-molding'] as const;
/** Surface finishes of the quote form that can have one, with the materials the form offers them for (a test compares). */
export const PRICE_FINISHES: Readonly<Record<string, readonly string[]>> = {
  anodizing: ['aluminum', 'titanium'],
  'powder-coating': ['aluminum', 'steel', 'stainless-steel'],
  galvanizing: ['steel'],
  'black-finishing': ['steel', 'stainless-steel'],
  passivating: ['stainless-steel'],
  'nickel-plating': ['steel', 'copper', 'brass', 'aluminum'],
};

export interface PriceRate {
  kind: 'price';
  /** A process, or a finish added to every process. */
  process: string | null;
  finish: string | null;
  material: string;
  low_eur_per_kg: number;
  high_eur_per_kg: number;
  setup_low_eur: number;
  setup_high_eur: number;
  minimum_order_eur: number | null;
}
export interface MaterialBand {
  kind: 'band';
  material: string;
  low_eur_per_kg: number;
  high_eur_per_kg: number;
  /** YYYY-MM-DD */
  valid_on: string;
}
export type ToolRate = AreaRate | PriceRate | MaterialBand;

const kindOf = (r: ToolRate): string => ('kind' in r ? r.kind : 'area');
export const areaRates = (rates: readonly ToolRate[]): AreaRate[] => rates.filter((r): r is AreaRate => kindOf(r) === 'area');
export const priceRates = (rates: readonly ToolRate[]): PriceRate[] => rates.filter((r): r is PriceRate => kindOf(r) === 'price' && isPriceRate(r as PriceRate));
export const materialBands = (rates: readonly ToolRate[]): MaterialBand[] => rates.filter((r): r is MaterialBand => kindOf(r) === 'band');

const amount = (x: number): boolean => Number.isFinite(x) && x >= 0;
const range = (low: number, high: number): boolean => Number.isFinite(low) && low > 0 && Number.isFinite(high) && high >= low;

export function isPriceRate(r: PriceRate): boolean {
  const material = listMaterial(r.material);
  if (!range(r.low_eur_per_kg, r.high_eur_per_kg) || !amount(r.setup_low_eur) || !amount(r.setup_high_eur) || r.setup_low_eur > r.setup_high_eur
    || (r.minimum_order_eur !== null && !amount(r.minimum_order_eur))) return false;
  if (r.finish !== null) return r.process === null && r.finish in PRICE_FINISHES && (r.material === '*' || (!!material && PRICE_FINISHES[r.finish].includes(material.form.material)));
  return (PRICE_PROCESSES as readonly string[]).includes(r.process ?? '') && !!material && material.density_g_cm3 !== null;
}

const numberOr = (x: unknown, empty: number): number => (x === null || x === undefined ? empty : Number(x));

/** A row of any tool as a rate, or null when it cannot be used. */
export function toolRateOfRow(row: unknown): ToolRate | null {
  if (typeof row !== 'object' || row === null) return null;
  const r = row as Record<string, unknown>;
  const tool = typeof r.tool === 'string' ? r.tool : '';
  if (tool === 'laser-cutting-cost') return r.unit === 'm2' ? rateOfRow(row) : null;
  if (r.unit !== 'kg') return null;
  const base = { material: typeof r.material === 'string' ? r.material : '', low_eur_per_kg: numberOr(r.low_eur_per_unit, NaN), high_eur_per_kg: numberOr(r.high_eur_per_unit, NaN) };
  if (tool === 'material-price') {
    const valid_on = typeof r.valid_on === 'string' ? r.valid_on.slice(0, 10) : '';
    return range(base.low_eur_per_kg, base.high_eur_per_kg) && listMaterial(base.material) && /^\d{4}-\d{2}-\d{2}$/.test(valid_on) ? { kind: 'band', ...base, valid_on } : null;
  }
  const m = /^price-range:(finish:)?([a-z0-9-]+)$/.exec(tool);
  if (!m) return null;
  const rate: PriceRate = {
    kind: 'price', process: m[1] ? null : m[2], finish: m[1] ? m[2] : null, ...base,
    setup_low_eur: numberOr(r.setup_low_eur, 0), setup_high_eur: numberOr(r.setup_high_eur, numberOr(r.setup_low_eur, 0)),
    minimum_order_eur: r.minimum_order_eur === null || r.minimum_order_eur === undefined ? null : Number(r.minimum_order_eur),
  };
  return isPriceRate(rate) ? rate : null;
}

/** The tools whose price has a usable rate, by tool id. */
export function hasRatesFor(id: string, rates: readonly ToolRate[]): boolean {
  if (id === 'laser-cutting-cost') return areaRates(rates).some(isUsableRate);
  if (id === 'price-range') return priceRates(rates).some((r) => r.process !== null);
  return true;
}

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
export function laserMaterials(all: readonly ToolRate[]): FamilyId[] {
  const rates = areaRates(all);
  return LASER_MATERIALS.filter((m) => rates.some((r) => isUsableRate(r) && r.material === m));
}

/** Thickness ranges with a rate, joined where they touch. `above` is not part of the range, `to` is. */
export function laserThicknesses(all: readonly ToolRate[], material: string): Array<{ above: number; to: number }> {
  const rates = areaRates(all);
  const out: Array<{ above: number; to: number }> = [];
  for (const r of rates.filter((x) => isUsableRate(x) && x.material === material).sort((a, b) => a.thickness_from_mm - b.thickness_from_mm)) {
    const last = out[out.length - 1];
    if (last && r.thickness_from_mm <= last.to) last.to = Math.max(last.to, r.thickness_to_mm);
    else out.push({ above: r.thickness_from_mm, to: r.thickness_to_mm });
  }
  return out;
}

/** Material and thickness the page opens with: 2 mm when a rate covers it, else the thickest sheet of the first range. */
export function laserExample(rates: readonly ToolRate[]): { material: string; thickness_mm: number } | null {
  const material = laserMaterials(rates)[0];
  if (!material) return null;
  if (rateFor(areaRates(rates), material, EXAMPLE_THICKNESS_MM)) return { material, thickness_mm: EXAMPLE_THICKNESS_MM };
  return { material, thickness_mm: Math.min(laserThicknesses(rates, material)[0].to, LASER_THICKNESS_MM.max) };
}
