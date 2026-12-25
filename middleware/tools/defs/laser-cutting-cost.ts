// Laser cutting estimate (roadmap WP 7.6): rates come from public_estimate_rules, never from this file.
import { laserCost } from '../compute/laserCost';
import { areaRates, LASER_THICKNESS_MM, laserExample, laserMaterials, laserThicknesses } from '../rates';
import { n, s } from './shared';
import type { FamilyId, ToolDef } from '../types';

const def: ToolDef = {
  id: 'laser-cutting-cost',
  inputs: [
    { id: 'material', kind: 'choice', initial: '', options: laserMaterials, family: (v) => v as FamilyId, label: () => '' },
    { id: 'length_mm', kind: 'number', unit: 'mm', min: 1, max: 6000, step: 1, initial: 400 },
    { id: 'width_mm', kind: 'number', unit: 'mm', min: 1, max: 3000, step: 1, initial: 300 },
    { id: 'thickness_mm', kind: 'number', unit: 'mm', ...LASER_THICKNESS_MM, step: 0.1, initial: 2, ranges: (v, rates) => laserThicknesses(rates, s(v, 'material')) },
    { id: 'quantity_pcs', kind: 'number', unit: '', min: 1, max: 100000, step: 1, integer: true, initial: 10 },
  ],
  example: (rates) => laserExample(rates) ?? {},
  compute: (v, rates) => {
    const r = laserCost({ length_mm: n(v, 'length_mm'), width_mm: n(v, 'width_mm'), thickness_mm: n(v, 'thickness_mm'), material: s(v, 'material'), quantity_pcs: n(v, 'quantity_pcs') }, areaRates(rates));
    return r && { ...r };
  },
  outputs: [
    { id: 'cost_range_eur', fields: ['cost_low_eur', 'cost_high_eur'], unit: 'EUR', decimals: 0, money: true, main: true },
    { id: 'area_total_m2', fields: ['area_total_m2'], unit: 'm²', decimals: 3, digits: 3 },
  ],
  formula: ['A = l · b · n', 'EUR = A · f'],
  sources: [{ name: 'Microns Hub' }],
  expectedFile: 'laser-cutting-cost.json',
  notOffer: true,
  charts: () => [],
  quote: { process: 'laser-cutting', thickness: 'thickness_mm', quantity: 'quantity_pcs', material: (v) => ({ material: s(v, 'material') }) },
};

export default def;
