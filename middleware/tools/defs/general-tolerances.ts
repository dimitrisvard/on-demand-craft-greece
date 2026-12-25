// General tolerances ISO 2768 (roadmap WP 10.4).
import { degreesMinutes, GEOMETRIC_CLASSES, LINEAR_CLASSES, LINEAR_MM, LINEAR_STEPS_MM, generalTolerance, SMALLEST_MM, type GeometricClass, type LinearClass } from '../compute/iso2768';
import { n, num, s } from './shared';
import type { ToolDef } from '../types';

const ends = [SMALLEST_MM, ...LINEAR_STEPS_MM];

const def: ToolDef = {
  id: 'general-tolerances',
  inputs: [
    {
      id: 'nominal_mm', kind: 'number', unit: 'mm', min: 0.5, max: 4000, step: 0.1, initial: 100,
      ranges: (v) => (s(v, 'linear_class') === 'f' ? [{ above: 0, to: 2000 }] : [{ above: s(v, 'linear_class') === 'v' ? 3 : 0, to: 4000 }]),
    },
    { id: 'linear_class', kind: 'choice', initial: 'm', options: () => LINEAR_CLASSES, label: (v) => `ISO 2768-${v}` },
    { id: 'geometric_class', kind: 'choice', initial: 'K', options: () => GEOMETRIC_CLASSES, label: (v) => `ISO 2768-${v}` },
  ],
  compute: (v) => {
    const r = generalTolerance({ nominal_mm: n(v, 'nominal_mm'), linear_class: s(v, 'linear_class') as LinearClass, geometric_class: s(v, 'geometric_class') as GeometricClass });
    return r && { ...r, angle_tolerance: `±${degreesMinutes(r.angle_tolerance_min)}` };
  },
  outputs: [
    { id: 'linear_tolerance_mm', fields: ['linear_tolerance_mm'], unit: 'mm', decimals: 2, plusMinus: true, main: true },
    { id: 'size_limits_mm', fields: ['size_min_mm', 'size_max_mm'], unit: 'mm', decimals: 3 },
    { id: 'edge_tolerance_mm', fields: ['edge_tolerance_mm'], unit: 'mm', decimals: 1, plusMinus: true },
    { id: 'angle_tolerance', fields: ['angle_tolerance'], unit: '', decimals: 0, text: true },
    { id: 'flatness_mm', fields: ['flatness_mm'], unit: 'mm', decimals: 2 },
    { id: 'perpendicularity_mm', fields: ['perpendicularity_mm'], unit: 'mm', decimals: 1 },
    { id: 'symmetry_mm', fields: ['symmetry_mm'], unit: 'mm', decimals: 1 },
    { id: 'runout_mm', fields: ['runout_mm'], unit: 'mm', decimals: 1 },
  ],
  formula: ['N − t ≤ L ≤ N + t'],
  sources: [
    { name: 'ISO 2768-1 (IS 2102-1:1993)', url: 'https://law.resource.org/pub/in/bis/S01/is.2102.1.1993.pdf' },
    { name: 'ISO 2768-2 (IS 2102-2:1993)', url: 'https://law.resource.org/pub/in/bis/S01/is.2102.2.1993.pdf' },
  ],
  expectedFile: 'general-tolerances.json',
  charts: () => [{
    headers: [{ label: 'nominal_mm', unit: 'mm' }, ...LINEAR_CLASSES.map((c) => ({ text: `${c} (± mm)` }))],
    rows: LINEAR_STEPS_MM.map((end, i) => [
      `${i === 0 ? `${ends[0]} ≤` : `${ends[i]} <`} N ≤ ${end}`,
      ...LINEAR_CLASSES.map((c) => { const t = LINEAR_MM[c][i]; return t === null ? '–' : num(t, 2); }),
    ]),
  }],
  quote: { process: 'not-sure', fields: (v) => (['m', 'f'].includes(s(v, 'linear_class')) ? { tolerance: `iso2768-${s(v, 'linear_class')}` } : { tolerance: 'drawing' }) },
};

export default def;
