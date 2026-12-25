// Rough price range (roadmap WP 10.4): rates come from public_estimate_rules, never from this file and never from
// pricing_rules.
import { blockMass_kg, finishRate, priceRange, processRate } from '../compute/priceRange';
import { formOf, gradeName, LIST_MATERIALS, listMaterial } from '../materialList';
import { PRICE_FINISHES, PRICE_PROCESSES, priceRates, type ToolRate } from '../rates';
import { GRAMS, n, s } from './shared';
import type { ToolDef, ToolValues } from '../types';

const NO_FINISH = 'no_finish';
const bySize = (v: ToolValues): boolean => s(v, 'price_basis') === 'by_size';

const processes = (rates: readonly ToolRate[]): string[] => PRICE_PROCESSES.filter((p) => priceRates(rates).some((r) => r.process === p));
const materials = (rates: readonly ToolRate[], process: string): string[] => LIST_MATERIALS.map((m) => m.id).filter((id) => processRate(priceRates(rates), process, id));
function finishes(rates: readonly ToolRate[], material: string): string[] {
  const form = listMaterial(material)?.form.material ?? '';
  return [NO_FINISH, ...Object.keys(PRICE_FINISHES).filter((f) => PRICE_FINISHES[f].includes(form) && finishRate(priceRates(rates), f, material))];
}

const def: ToolDef = {
  id: 'price-range',
  inputs: [
    { id: 'price_process', kind: 'choice', initial: '', options: processes, word: true },
    {
      id: 'material', kind: 'choice', initial: '', options: (rates, v) => materials(rates, s(v, 'price_process')),
      family: (v) => listMaterial(v)?.family ?? 'steel', label: (v) => { const m = listMaterial(v); return m ? gradeName(m) : v; },
    },
    // Without a density (42CrMo4) the size gives no weight, so only the weight can be entered.
    { id: 'price_basis', kind: 'choice', initial: '', options: (_, v) => (listMaterial(s(v, 'material'))?.density_g_cm3 === null ? ['by_weight'] : ['by_size', 'by_weight']), word: true },
    { id: 'length_mm', kind: 'number', unit: 'mm', min: 0.1, max: 6000, step: 1, initial: 100, when: bySize },
    { id: 'width_mm', kind: 'number', unit: 'mm', min: 0.1, max: 3000, step: 1, initial: 60, when: bySize },
    { id: 'height_mm', kind: 'number', unit: 'mm', min: 0.1, max: 3000, step: 1, initial: 20, when: bySize },
    { id: 'raw_weight_kg', kind: 'number', unit: 'kg', min: 0.001, max: 10000, step: 0.01, initial: 1, when: (v) => !bySize(v) },
    { id: 'quantity_pcs', kind: 'number', unit: '', min: 1, max: 100000, step: 1, integer: true, initial: 10 },
    { id: 'price_finish', kind: 'choice', initial: NO_FINISH, options: (rates, v) => finishes(rates, s(v, 'material')), word: true },
  ],
  compute: (v, rates) => {
    const density = listMaterial(s(v, 'material'))?.density_g_cm3 ?? NaN;
    const mass = bySize(v) ? blockMass_kg(n(v, 'length_mm'), n(v, 'width_mm'), n(v, 'height_mm'), density) : n(v, 'raw_weight_kg');
    const finish = s(v, 'price_finish');
    const r = priceRange({
      process: s(v, 'price_process'), material: s(v, 'material'), finish: finish === NO_FINISH ? null : finish, mass_per_piece_kg: mass, quantity_pcs: n(v, 'quantity_pcs'),
    }, priceRates(rates));
    return r && { ...r };
  },
  outputs: [
    { id: 'cost_range_eur', fields: ['cost_low_eur', 'cost_high_eur'], unit: 'EUR', decimals: 0, money: true, main: true },
    { id: 'unit_range_eur', fields: ['unit_low_eur', 'unit_high_eur'], unit: 'EUR', decimals: 0, money: true },
    { id: 'raw_weight_total_kg', fields: ['mass_total_kg'], unit: 'kg', decimals: 2, small: GRAMS },
  ],
  formula: ['m = l · b · h · ρ', 'EUR = R + n · m · f'],
  sources: [{ name: 'Microns Hub' }],
  expectedFile: 'price-range.json',
  notOffer: true,
  charts: () => [],
  quote: {
    process: 'not-sure', processFrom: 'price_process', quantity: 'quantity_pcs', material: (v) => formOf(s(v, 'material')),
    fields: (v) => (s(v, 'price_finish') === NO_FINISH ? {} : { surfaceTreatment: s(v, 'price_finish') }),
  },
};

export default def;
