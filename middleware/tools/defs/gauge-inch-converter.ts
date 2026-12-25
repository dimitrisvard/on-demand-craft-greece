// Sheet gauge, inch and fraction converter (roadmap WP 10.4).
import { convertMm, GAUGE_MAX, GAUGE_MIN, GAUGE_SYSTEMS, gaugeInch, MM_PER_INCH, type GaugeSystem } from '../compute/gauge';
import { n, num, s } from './shared';
import type { ToolDef, ToolValues } from '../types';

const MODES = ['from_mm', 'from_inch', 'from_fraction', 'from_gauge'];
const mode = (id: string) => (v: ToolValues): boolean => s(v, 'convert_from') === id;
const gauges = Array.from({ length: GAUGE_MAX - GAUGE_MIN + 1 }, (_, i) => GAUGE_MIN + i);

function millimetres(v: ToolValues): number {
  switch (s(v, 'convert_from')) {
    case 'from_mm': return n(v, 'length_in_mm');
    case 'from_inch': return n(v, 'length_in_inch') * MM_PER_INCH;
    case 'from_fraction': return (n(v, 'inch_whole') + n(v, 'inch_top') / n(v, 'inch_bottom')) * MM_PER_INCH;
    default: return (gaugeInch(s(v, 'gauge_system') as GaugeSystem, n(v, 'gauge')) ?? NaN) * MM_PER_INCH;
  }
}

const def: ToolDef = {
  id: 'gauge-inch-converter',
  inputs: [
    { id: 'convert_from', kind: 'choice', initial: 'from_gauge', options: () => MODES, word: true },
    { id: 'length_in_mm', kind: 'number', unit: 'mm', min: 0.01, max: 10000, step: 0.01, initial: 2, when: mode('from_mm') },
    { id: 'length_in_inch', kind: 'number', unit: 'in', min: 0.001, max: 400, step: 0.001, initial: 0.25, when: mode('from_inch') },
    { id: 'inch_whole', kind: 'number', unit: 'in', min: 0, max: 400, step: 1, integer: true, initial: 0, when: mode('from_fraction') },
    { id: 'inch_top', kind: 'number', unit: '', min: 0, max: 63, step: 1, integer: true, initial: 5, when: mode('from_fraction') },
    { id: 'inch_bottom', kind: 'choice', initial: '16', options: () => ['2', '4', '8', '16', '32', '64'], label: (x) => x, when: mode('from_fraction') },
    { id: 'gauge_system', kind: 'choice', initial: 'gauge_steel', options: () => GAUGE_SYSTEMS, word: true, when: mode('from_gauge') },
    { id: 'gauge', kind: 'number', unit: '', min: GAUGE_MIN, max: GAUGE_MAX, step: 1, integer: true, initial: 16, when: mode('from_gauge') },
  ],
  compute: (v) => {
    const r = convertMm(millimetres(v));
    return r && { ...r };
  },
  outputs: [
    { id: 'result_mm', fields: ['mm'], unit: 'mm', decimals: 3, main: true },
    { id: 'result_inch', fields: ['inch'], unit: 'in', decimals: 4 },
    { id: 'result_fraction', fields: ['fraction'], unit: 'in', decimals: 0, text: true },
    { id: 'fraction_error_mm', fields: ['fraction_error_mm'], unit: 'mm', decimals: 3, signed: true },
  ],
  formula: ['1 in = 25.4 mm', 's = 0.005 in · 92^((36 − n) / 39)'],
  sources: [
    { name: '15 U.S.C. § 206', url: 'https://www.law.cornell.edu/uscode/text/15/206' },
    { name: 'Wikipedia, Sheet metal: gauge', url: 'https://en.wikipedia.org/wiki/Sheet_metal' },
    { name: 'Wikipedia, American wire gauge', url: 'https://en.wikipedia.org/wiki/American_wire_gauge' },
  ],
  expectedFile: 'gauge-inch-converter.json',
  charts: () => [
    {
      headers: [{ label: 'gauge' }, ...GAUGE_SYSTEMS.map((label) => ({ label, unit: 'mm' }))],
      rows: gauges.map((g) => [String(g), ...GAUGE_SYSTEMS.map((x) => num(gaugeInch(x, g)! * MM_PER_INCH, 2))]),
    },
    {
      headers: [{ label: 'result_fraction', unit: 'in' }, { label: 'result_inch', unit: 'in' }, { label: 'result_mm', unit: 'mm' }],
      rows: Array.from({ length: 16 }, (_, i) => (i + 1) / 16).map((inch) => {
        const r = convertMm(inch * MM_PER_INCH)!;
        return [r.fraction, num(r.inch, 4), num(r.mm, 3)];
      }),
    },
  ],
  quote: { process: 'not-sure' },
};

export default def;
