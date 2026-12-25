// Sheet weight (roadmap WP 7.6): materials of the material pages, with their density.
import { sheetWeight } from '../compute/sheetWeight';
import { densityOf, SHEET_MATERIALS, sheetMaterial } from '../sheetMaterials';
import { GRAMS, n, num, s } from './shared';
import type { ToolDef } from '../types';

const def: ToolDef = {
  id: 'sheet-weight',
  inputs: [
    { id: 'material', kind: 'choice', initial: 'structural-steel-s235-s355', options: () => SHEET_MATERIALS.map((m) => m.slug), label: (v) => sheetMaterial(v)?.grade ?? v, family: (v) => sheetMaterial(v)?.family ?? 'steel' },
    { id: 'length_mm', kind: 'number', unit: 'mm', min: 1, max: 20000, step: 1, initial: 1000 },
    { id: 'width_mm', kind: 'number', unit: 'mm', min: 1, max: 20000, step: 1, initial: 500 },
    { id: 'thickness_mm', kind: 'number', unit: 'mm', min: 0.1, max: 200, step: 0.1, initial: 2 },
    { id: 'quantity_pcs', kind: 'number', unit: '', min: 1, max: 100000, step: 1, integer: true, initial: 1 },
  ],
  compute: (v) => {
    const density_g_cm3 = densityOf(s(v, 'material'));
    const r = sheetWeight({ length_mm: n(v, 'length_mm'), width_mm: n(v, 'width_mm'), thickness_mm: n(v, 'thickness_mm'), quantity_pcs: n(v, 'quantity_pcs'), density_g_cm3 });
    return r && { ...r, density_g_cm3 };
  },
  outputs: [
    { id: 'mass_per_piece_kg', fields: ['mass_per_piece_kg'], unit: 'kg', decimals: 3, small: GRAMS, main: true },
    { id: 'mass_total_kg', fields: ['mass_total_kg'], unit: 'kg', decimals: 2, digits: 3, small: GRAMS },
    { id: 'mass_per_area_kg_m2', fields: ['mass_per_area_kg_m2'], unit: 'kg/m²', decimals: 2 },
    { id: 'density_g_cm3', fields: ['density_g_cm3'], unit: 'g/cm³', decimals: 2 },
  ],
  formula: ['m = l · b · t · ρ', '1 m² · 1 mm · 7.85 g/cm³ = 7.85 kg'],
  // Density per material as on the material pages, which print the basis of each value.
  sources: [{ name: 'EN 1993-1-2 (S235 / S355: 7850 kg/m³)' }, { name: 'EN 10088-1 (1.4301, 1.4404)' }, { name: 'Microns Hub', page: 'materials' }],
  expectedFile: 'sheet-weight.json',
  charts: () => [{
    headers: [{ label: 'thickness_mm', unit: 'mm' }, { text: 'S235 / S355' }, { text: '1.4301 (304)' }, { text: 'EN AW-6082' }, { text: 'Cu-ETP' }],
    rows: [0.5, 0.8, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20].map((t) => [
      num(t, 1), ...['structural-steel-s235-s355', 'stainless-steel-304', 'aluminium-6082', 'copper-cu-etp'].map((slug) => num(densityOf(slug) * t, 2)),
    ]),
  }],
  quote: {
    process: 'sheet-metal', thickness: 'thickness_mm', quantity: 'quantity_pcs',
    material: (v) => { const m = sheetMaterial(s(v, 'material')); return m ? { material: m.material, ...(m.subtype ? { materialSubtype: m.subtype } : {}) } : null; },
  },
};

export default def;
