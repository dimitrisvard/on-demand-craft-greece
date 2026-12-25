// Pipe threads G and R (roadmap WP 10.4).
import { PIPE_SIZES, pipeThread } from '../compute/pipeThread';
import { num, s, trimmed } from './shared';
import type { ToolDef } from '../types';

const TAPERED = PIPE_SIZES.filter((x) => x.taper).map((x) => `R ${x.size}`);
const ALL = [...PIPE_SIZES.map((x) => `G ${x.size}`), ...TAPERED];
const parse = (label: string) => ({ kind: label.slice(0, 1) as 'G' | 'R', size: label.slice(2) });

const def: ToolDef = {
  id: 'pipe-threads',
  inputs: [{ id: 'thread', kind: 'choice', initial: 'G 1/2', options: () => ALL, label: (v) => v }],
  compute: (v) => {
    const r = pipeThread(parse(s(v, 'thread')));
    return r && { ...r };
  },
  outputs: [
    { id: 'major_diameter_mm', fields: ['major_diameter_mm'], unit: 'mm', decimals: 3, main: true },
    { id: 'threads_per_inch', fields: ['threads_per_inch'], unit: '', decimals: 0 },
    { id: 'pitch_mm', fields: ['pitch_mm'], unit: 'mm', decimals: 3 },
    { id: 'pitch_diameter_mm', fields: ['pitch_diameter_mm'], unit: 'mm', decimals: 3 },
    { id: 'minor_diameter_mm', fields: ['minor_diameter_mm'], unit: 'mm', decimals: 3 },
    { id: 'bore_mm', fields: ['bore_min_mm', 'bore_max_mm'], unit: 'mm', decimals: 3 },
    { id: 'gauge_length_mm', fields: ['gauge_length_mm'], unit: 'mm', decimals: 1 },
    { id: 'useful_length_mm', fields: ['useful_length_mm'], unit: 'mm', decimals: 1 },
  ],
  formula: ['P = 25.4 / z', 'd₂ = d − 0.640327 · P', 'd₁ = d − 1.280654 · P', 'R: 1 : 16'],
  sources: [
    { name: 'ISO 228-1 (IS 2643:2005)', url: 'https://law.resource.org/pub/in/bis/S01/is.2643.2005.pdf' },
    { name: 'ISO 7-1 (IS 554:1999)', url: 'https://law.resource.org/pub/in/bis/S01/is.554.1999.pdf' },
  ],
  expectedFile: 'pipe-threads.json',
  charts: () => [
    {
      headers: [{ label: 'thread' }, { label: 'threads_per_inch' }, { label: 'major_diameter_mm', unit: 'mm' }, { label: 'pitch_diameter_mm', unit: 'mm' }, { label: 'minor_diameter_mm', unit: 'mm' }],
      rows: PIPE_SIZES.map((x) => {
        const r = pipeThread({ kind: 'G', size: x.size })!;
        return [`G ${x.size}`, String(x.tpi), num(r.major_diameter_mm, 3), num(r.pitch_diameter_mm, 3), num(r.minor_diameter_mm, 3)];
      }),
    },
    {
      headers: [{ label: 'thread' }, { label: 'gauge_length_mm', unit: 'mm' }, { label: 'useful_length_mm', unit: 'mm' }],
      rows: PIPE_SIZES.flatMap((x) => (x.taper ? [[`R ${x.size}`, trimmed(x.taper.gauge_length_mm, 1), trimmed(x.taper.useful_length_mm, 1)]] : [])),
    },
  ],
  quote: { process: 'turning' },
};

export default def;
