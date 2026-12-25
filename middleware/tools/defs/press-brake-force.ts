// Press brake force, die opening, inside radius and shortest leg (roadmap WP 10.4).
import { pressBrake, SMALLEST_DIE, suggestedDie_mm } from '../compute/pressBrake';
import { n, num } from './shared';
import type { ToolDef } from '../types';

const MAX_DIE_MM = 300;
const CHART_MM = [1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12];

const def: ToolDef = {
  id: 'press-brake-force',
  inputs: [
    { id: 'thickness_mm', kind: 'number', unit: 'mm', min: 0.5, max: 25, step: 0.1, initial: 2 },
    { id: 'tensile_mpa', kind: 'number', unit: 'MPa', min: 50, max: 2000, step: 1, initial: 450 },
    { id: 'bend_length_mm', kind: 'number', unit: 'mm', min: 1, max: 8000, step: 1, initial: 1000 },
    { id: 'die_opening_mm', kind: 'number', unit: 'mm', min: 3, max: MAX_DIE_MM, step: 0.1, initial: 16, ranges: (v) => [{ above: SMALLEST_DIE * (n(v, 'thickness_mm') || 0), to: MAX_DIE_MM }] },
  ],
  compute: (v) => {
    const r = pressBrake({ thickness_mm: n(v, 'thickness_mm'), tensile_mpa: n(v, 'tensile_mpa'), bend_length_mm: n(v, 'bend_length_mm'), die_opening_mm: n(v, 'die_opening_mm') });
    return r && { ...r };
  },
  outputs: [
    { id: 'force_kn', fields: ['force_kn'], unit: 'kN', decimals: 0, digits: 3, main: true },
    { id: 'force_per_metre_kn', fields: ['force_per_metre_kn'], unit: 'kN/m', decimals: 0, digits: 3 },
    { id: 'die_suggested_mm', fields: ['die_suggested_mm'], unit: 'mm', decimals: 1 },
    { id: 'formed_radius_mm', fields: ['inside_radius_mm'], unit: 'mm', decimals: 1 },
    { id: 'min_leg_mm', fields: ['min_leg_mm'], unit: 'mm', decimals: 1 },
  ],
  formula: ['F = 1.42 · Rm · s² · l / V', 'V = 8 · s (s ≤ 6 mm), V = 10 · s (s > 6 mm)', 'rᵢ = 5 · V / 32', 'b = 0.78 · V'],
  sources: [
    { name: 'MachineMFG, bending force in air bending', url: 'https://www.machinemfg.com/calculation-of-sheet-metal-bending-force-in-air-bending' },
    { name: '247TailorSteel, guidelines for bending', url: 'https://www.247tailorsteel.com/en/bending-guidelines' },
  ],
  expectedFile: 'press-brake-force.json',
  charts: (v) => [{
    headers: [{ label: 'thickness_mm', unit: 'mm' }, { label: 'die_opening_mm', unit: 'mm' }, { label: 'force_per_metre_kn', unit: 'kN/m' }, { label: 'formed_radius_mm', unit: 'mm' }, { label: 'min_leg_mm', unit: 'mm' }],
    rows: CHART_MM.map((t) => {
      const V = suggestedDie_mm(t);
      const r = pressBrake({ thickness_mm: t, tensile_mpa: n(v, 'tensile_mpa'), bend_length_mm: 1000, die_opening_mm: V })!;
      return [String(t), String(V), num(r.force_per_metre_kn, 0), num(r.inside_radius_mm, 1), num(r.min_leg_mm, 1)];
    }),
  }],
  quote: { process: 'sheet-metal', thickness: 'thickness_mm', bending: true },
};

export default def;
