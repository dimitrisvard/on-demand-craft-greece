// Hardness conversion HV, HB, HRB, HRC and tensile strength (roadmap WP 10.4).
import { convertHardness, HV_RANGE, hardnessRange, type HardnessScale } from '../compute/hardness';
import { n, num, s } from './shared';
import type { ToolDef } from '../types';

/** Option of the input -> scale. */
const SCALES: Readonly<Record<string, { scale: HardnessScale; label: string }>> = {
  hv: { scale: 'hv', label: 'HV 10' }, hb: { scale: 'hb', label: 'HB' }, hrc: { scale: 'hrc', label: 'HRC' }, hrb: { scale: 'hrb', label: 'HRB' }, rm: { scale: 'rm', label: 'Rm (MPa)' },
};
const CHART_HV = [80, 100, 120, 140, 160, 180, 200, 240, 280, 320, 360, 400, 450, 500, 550, 600, 650, 700, 800, 900];

const def: ToolDef = {
  id: 'hardness-conversion',
  inputs: [
    { id: 'hardness_scale', kind: 'choice', initial: 'hrc', options: () => Object.keys(SCALES), label: (v) => SCALES[v]?.label ?? v },
    {
      id: 'hardness_value', kind: 'number', unit: '', min: 20.3, max: 2180, step: 0.1, initial: 45,
      ranges: (v) => { const r = hardnessRange(SCALES[s(v, 'hardness_scale')]?.scale ?? 'hv'); return [{ above: r.low - 0.1, to: r.high }]; },
    },
  ],
  compute: (v) => {
    const scale = SCALES[s(v, 'hardness_scale')]?.scale;
    const r = scale ? convertHardness(scale, n(v, 'hardness_value')) : null;
    return r && { ...r };
  },
  outputs: [
    { id: 'hardness_hv', fields: ['hv'], unit: '', decimals: 0, main: true },
    { id: 'hardness_hb', fields: ['hb'], unit: '', decimals: 0 },
    { id: 'hardness_hrb', fields: ['hrb'], unit: '', decimals: 1 },
    { id: 'hardness_hrc', fields: ['hrc'], unit: '', decimals: 1 },
    { id: 'tensile_mpa', fields: ['rm'], unit: 'MPa', decimals: 0 },
  ],
  formula: [`${HV_RANGE[0]} HV ≤ x ≤ ${HV_RANGE[1]} HV`, 'y = y₁ + (x − x₁) · (y₂ − y₁) / (x₂ − x₁)'],
  sources: [
    { name: 'ISO 18265, table A.1: WS Stahl', url: 'https://ws-stahl.de/wp-content/uploads/2020/12/Haertevergleichstabelle-DE.pdf' },
    { name: 'MachineMFG, metal hardness comparison', url: 'https://www.machinemfg.com/de/metal-hardness-comparison-chart' },
  ],
  expectedFile: 'hardness-conversion.json',
  charts: () => [{
    headers: [{ text: 'HV 10' }, { text: 'HB' }, { text: 'HRB' }, { text: 'HRC' }, { label: 'tensile_mpa', unit: 'MPa' }],
    rows: CHART_HV.map((hv) => {
      const r = convertHardness('hv', hv)!;
      const cell = (x: number | undefined, decimals: number) => (x === undefined ? '–' : num(x, decimals));
      return [String(hv), cell(r.hb, 0), cell(r.hrb, 1), cell(r.hrc, 1), cell(r.rm, 0)];
    }),
  }],
  quote: { process: 'not-sure' },
};

export default def;
