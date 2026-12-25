// Surface area for coating (roadmap WP 10.4).
import { AREA_SHAPES, surfaceArea, type AreaShape } from '../compute/profiles';
import { n, num, s } from './shared';
import type { ToolDef, ToolValues } from '../types';

const is = (...shapes: AreaShape[]) => (v: ToolValues): boolean => shapes.includes(s(v, 'shape') as AreaShape);

const def: ToolDef = {
  id: 'surface-area',
  inputs: [
    { id: 'shape', kind: 'choice', initial: 'plate', options: () => AREA_SHAPES, word: true },
    { id: 'length_mm', kind: 'number', unit: 'mm', min: 0.1, max: 100000, step: 1, initial: 500 },
    { id: 'width_mm', kind: 'number', unit: 'mm', min: 0.1, max: 100000, step: 1, initial: 300, when: is('plate') },
    { id: 'thickness_mm', kind: 'number', unit: 'mm', min: 0.01, max: 10000, step: 0.1, initial: 3, when: is('plate') },
    { id: 'diameter_mm', kind: 'number', unit: 'mm', min: 0.1, max: 10000, step: 0.1, initial: 50, when: is('round_bar', 'round_tube') },
    { id: 'wall_mm', kind: 'number', unit: 'mm', min: 0.01, max: 5000, step: 0.1, initial: 3, when: is('round_tube'), ranges: (v) => [{ above: 0, to: (n(v, 'diameter_mm') || 10000) / 2 - 0.001 }] },
    { id: 'quantity_pcs', kind: 'number', unit: '', min: 1, max: 1000000, step: 1, integer: true, initial: 10 },
  ],
  compute: (v) => {
    const r = surfaceArea({
      shape: s(v, 'shape') as AreaShape, length_mm: n(v, 'length_mm'), width_mm: n(v, 'width_mm'), thickness_mm: n(v, 'thickness_mm'),
      diameter_mm: n(v, 'diameter_mm'), wall_mm: n(v, 'wall_mm'), quantity_pcs: n(v, 'quantity_pcs'),
    });
    return r && { ...r };
  },
  outputs: [
    { id: 'surface_total_m2', fields: ['area_total_m2'], unit: 'm²', decimals: 2, digits: 3, main: true },
    { id: 'surface_piece_dm2', fields: ['area_piece_dm2'], unit: 'dm²', decimals: 2, digits: 3 },
  ],
  formula: ['▭ A = 2 · (l · b + l · s + b · s)', '○ A = π · d · l + π/2 · d²', '◎ A = 2 · π · (d − t) · (l + t)'],
  sources: [{ name: 'Engineering ToolBox, surface of solids', url: 'https://www.engineeringtoolbox.com/surface-volume-solids-d_322.html' }],
  expectedFile: 'surface-area.json',
  charts: () => [{
    headers: [{ label: 'diameter_mm', unit: 'mm' }, { label: 'surface_per_metre_m2', unit: 'm²/m' }],
    rows: [10, 12, 16, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200].map((d) => [String(d), num((Math.PI * d) / 1000, 3)]),
  }],
  quote: { process: 'not-sure', quantity: 'quantity_pcs' },
};

export default def;
