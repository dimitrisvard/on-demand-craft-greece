// ISO 286 fits (roadmap WP 7.6): classes and the columns of the charts.
import { fit, HOLE_GRADES, holeLimits_um, MAIN_STEPS_MM, parseClass, SHAFT_GRADES, shaftLimits_um, type Grade, type HoleLetter, type ShaftLetter } from '../compute/iso286';
import { n, s } from './shared';
import type { ToolDef } from '../types';

const classes = (grades: Readonly<Record<string, readonly Grade[]>>): string[] => Object.entries(grades).flatMap(([letter, gs]) => gs.map((g) => `${letter}${g}`));
const HOLE_CLASSES = classes(HOLE_GRADES);
const SHAFT_CLASSES = classes(SHAFT_GRADES);
const CHART_HOLES = ['H7', 'H8', 'H9', 'H11', 'F8', 'G7', 'K7', 'N7', 'P7'] as const;
const CHART_SHAFTS = ['h6', 'h7', 'h9', 'f7', 'g6', 'k6', 'm6', 'n6', 'p6'] as const;

function limitsOf(kind: 'hole' | 'shaft', d_mm: number, cls: string): string {
  const c = parseClass(cls)!;
  const l = kind === 'hole' ? holeLimits_um(d_mm, c.letter as HoleLetter, c.grade as Grade)! : shaftLimits_um(d_mm, c.letter as ShaftLetter, c.grade as Grade)!;
  const sign = (v: number): string => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');
  return `${sign(l.upper_um)} / ${sign(l.lower_um)}`;
}
const stepName = (i: number): string => `${i === 0 ? 0 : MAIN_STEPS_MM[i - 1]} < d ≤ ${MAIN_STEPS_MM[i]}`;

const ISO_286 = [
  { name: 'ISO 286-1, ISO 286-2 (IS 919-1:1993, IS 919-2:1993)', url: 'https://law.resource.org/pub/in/bis/S01/is.919.2.1993.pdf' },
];

const def: ToolDef = {
  id: 'fits-tolerances',
  inputs: [
    { id: 'nominal_mm', kind: 'number', unit: 'mm', min: 0.1, max: 500, step: 0.1, initial: 25 },
    { id: 'hole_class', kind: 'choice', initial: 'H7', options: () => HOLE_CLASSES, label: (v) => v },
    { id: 'shaft_class', kind: 'choice', initial: 'g6', options: () => SHAFT_CLASSES, label: (v) => v },
  ],
  compute: (v) => {
    const r = fit({ nominal_mm: n(v, 'nominal_mm'), hole_class: s(v, 'hole_class'), shaft_class: s(v, 'shaft_class') });
    return r && { ...r };
  },
  outputs: [
    { id: 'fit', fields: ['fit'], unit: '', decimals: 0, word: true, main: true },
    { id: 'clearance_um', fields: ['clearance_min_um', 'clearance_max_um'], unit: 'µm', decimals: 1, signed: true },
    { id: 'hole_size_mm', fields: ['hole_min_mm', 'hole_max_mm'], unit: 'mm', decimals: 4 },
    { id: 'hole_deviation_um', fields: ['hole_lower_um', 'hole_upper_um'], unit: 'µm', decimals: 1, signed: true },
    { id: 'shaft_size_mm', fields: ['shaft_min_mm', 'shaft_max_mm'], unit: 'mm', decimals: 4 },
    { id: 'shaft_deviation_um', fields: ['shaft_lower_um', 'shaft_upper_um'], unit: 'µm', decimals: 1, signed: true },
  ],
  formula: ['i = 0.45 · ∛D + 0.001 · D  (µm, mm)', `IT6 = 10 i, IT7 = 16 i, IT8 = 25 i, IT9 = 40 i, IT10 = 64 i, IT11 = 100 i`, 'd = 16 · D^0.44, e = 11 · D^0.41, f = 5.5 · D^0.41, g = 2.5 · D^0.34', 'k = 0.6 · ∛D, m = IT7 − IT6, n = 5 · D^0.34'],
  sources: ISO_286,
  expectedFile: 'fits-tolerances.json',
  charts: () => [
    { headers: [{ label: 'nominal_mm', unit: 'mm' }, ...CHART_HOLES.map((c) => ({ text: c }))], rows: MAIN_STEPS_MM.map((end, i) => [stepName(i), ...CHART_HOLES.map((c) => limitsOf('hole', end, c))]) },
    { headers: [{ label: 'nominal_mm', unit: 'mm' }, ...CHART_SHAFTS.map((c) => ({ text: c }))], rows: MAIN_STEPS_MM.map((end, i) => [stepName(i), ...CHART_SHAFTS.map((c) => limitsOf('shaft', end, c))]) },
  ],
  quote: { process: 'not-sure' },
};

export default def;
