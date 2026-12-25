// Weight of bars and tubes (roadmap WP 10.4).
import { PROFILE_SHAPES, profileWeight, type ProfileShape } from '../compute/profiles';
import { formOf, gradeName, listMaterial, WEIGHED } from '../materialList';
import { GRAMS, n, num, s } from './shared';
import type { ToolDef, ToolValues } from '../types';

const is = (...shapes: ProfileShape[]) => (v: ToolValues): boolean => shapes.includes(s(v, 'shape') as ProfileShape);
const MAX_MM = 2000;
const half = (x: number): number => (Number.isFinite(x) ? x / 2 : MAX_MM);
/** The wall has to be thinner than half the smallest side. */
const wallRange = (v: ToolValues) => {
  const max = is('rect_tube')(v) ? Math.min(half(n(v, 'width_mm')), half(n(v, 'height_mm'))) : half(n(v, 'diameter_mm'));
  return [{ above: 0, to: max - 0.001 }];
};
const density = (v: ToolValues): number => listMaterial(s(v, 'material'))?.density_g_cm3 ?? NaN;

const def: ToolDef = {
  id: 'bar-tube-weight',
  inputs: [
    { id: 'shape', kind: 'choice', initial: 'round_tube', options: () => PROFILE_SHAPES, word: true },
    { id: 'material', kind: 'choice', initial: 's235jr', options: () => WEIGHED, family: (v) => listMaterial(v)?.family ?? 'steel', label: (v) => { const m = listMaterial(v); return m ? gradeName(m) : v; } },
    { id: 'diameter_mm', kind: 'number', unit: 'mm', min: 0.1, max: MAX_MM, step: 0.1, initial: 48.3, when: is('round_bar', 'round_tube') },
    { id: 'across_flats_mm', kind: 'number', unit: 'mm', min: 0.1, max: MAX_MM, step: 0.1, initial: 20, when: is('hex_bar') },
    { id: 'width_mm', kind: 'number', unit: 'mm', min: 0.1, max: MAX_MM, step: 0.1, initial: 40, when: is('square_bar', 'flat_bar', 'rect_tube') },
    { id: 'height_mm', kind: 'number', unit: 'mm', min: 0.1, max: MAX_MM, step: 0.1, initial: 20, when: is('flat_bar', 'rect_tube') },
    { id: 'wall_mm', kind: 'number', unit: 'mm', min: 0.05, max: MAX_MM / 2, step: 0.1, initial: 3.2, when: is('round_tube', 'rect_tube'), ranges: wallRange },
    { id: 'length_mm', kind: 'number', unit: 'mm', min: 0.1, max: 100000, step: 1, initial: 1000 },
    { id: 'quantity_pcs', kind: 'number', unit: '', min: 1, max: 1000000, step: 1, integer: true, initial: 1 },
  ],
  compute: (v) => {
    const shape = s(v, 'shape') as ProfileShape;
    const r = profileWeight({
      shape, size_a_mm: n(v, shape === 'hex_bar' ? 'across_flats_mm' : is('round_bar', 'round_tube')(v) ? 'diameter_mm' : 'width_mm'),
      size_b_mm: n(v, 'height_mm'), wall_mm: n(v, 'wall_mm'), length_mm: n(v, 'length_mm'), density_g_cm3: density(v), quantity_pcs: n(v, 'quantity_pcs'),
    });
    return r && { ...r, density_g_cm3: density(v) };
  },
  outputs: [
    { id: 'mass_per_piece_kg', fields: ['mass_per_piece_kg'], unit: 'kg', decimals: 3, small: GRAMS, main: true },
    { id: 'mass_total_kg', fields: ['mass_total_kg'], unit: 'kg', decimals: 3, small: GRAMS },
    { id: 'mass_per_metre_kg', fields: ['mass_per_metre_kg'], unit: 'kg/m', decimals: 3 },
    { id: 'density_g_cm3', fields: ['density_g_cm3'], unit: 'g/cm³', decimals: 2 },
  ],
  formula: ['m = A · l · ρ', '○ A = π/4 · d²', '□ A = a · b', '⬡ A = √3/2 · s²', '◎ A = π · (d − t) · t', '▭ A = 2 · t · (a + b − 2 · t)'],
  sources: [
    { name: 'Zhejiang Guanyu, theoretical weight of steel', url: 'https://tubingchina.com/Calculation-of-theoretical-weight-of-steel.htm' },
    { name: 'Microns Hub', page: 'materials' },
  ],
  expectedFile: 'bar-tube-weight.json',
  charts: (v) => [{
    headers: [{ text: 'd, a, s (mm)' }, ...(['round_bar', 'square_bar', 'hex_bar'] as const).map((label) => ({ label, unit: 'kg/m' }))],
    rows: [5, 6, 8, 10, 12, 16, 20, 25, 30, 40, 50, 60, 80, 100].map((d) => [String(d), ...(['round_bar', 'square_bar', 'hex_bar'] as const).map((shape) => {
      const r = profileWeight({ shape, size_a_mm: d, length_mm: 1000, density_g_cm3: density(v), quantity_pcs: 1 })!;
      return num(r.mass_per_metre_kg, r.mass_per_metre_kg < 10 ? 3 : 1);
    })]),
  }],
  quote: { process: 'not-sure', quantity: 'quantity_pcs', material: (v) => formOf(s(v, 'material')) },
};

export default def;
