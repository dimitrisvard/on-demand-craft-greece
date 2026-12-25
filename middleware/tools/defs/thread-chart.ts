// Metric threads (roadmap WP 7.6).
import { thread, THREADS } from '../compute/thread';
import { num, s } from './shared';
import type { ToolDef } from '../types';

/** "M8x1.25": size and pitch. */
const threadId = (d: number, p: number): string => `M${d}x${p}`;
const parseThread = (id: string): { d: number; p: number } => {
  const m = /^M([\d.]+)x([\d.]+)$/.exec(id);
  return m ? { d: Number(m[1]), p: Number(m[2]) } : { d: NaN, p: NaN };
};
const threadLabel = (id: string): string => {
  const { d, p } = parseThread(id);
  return THREADS.some((t) => t.d_mm === d && t.pitches_mm[0] === p) ? `M${d} (P = ${p})` : `M${d} × ${p}`;
};

const def: ToolDef = {
  id: 'thread-chart',
  inputs: [{ id: 'thread', kind: 'choice', initial: 'M8x1.25', options: () => THREADS.flatMap((t) => t.pitches_mm.map((p) => threadId(t.d_mm, p))), label: threadLabel }],
  compute: (v) => {
    const { d, p } = parseThread(s(v, 'thread'));
    const r = thread({ nominal_diameter_mm: d, pitch_mm: p });
    return r && { ...r, pitch_mm: p };
  },
  outputs: [
    { id: 'tapping_drill_mm', fields: ['tapping_drill_mm'], unit: 'mm', decimals: 2, main: true },
    { id: 'pitch_mm', fields: ['pitch_mm'], unit: 'mm', decimals: 2 },
    { id: 'pitch_diameter_mm', fields: ['pitch_diameter_mm'], unit: 'mm', decimals: 3 },
    { id: 'minor_diameter_mm', fields: ['minor_diameter_mm'], unit: 'mm', decimals: 3 },
    { id: 'root_diameter_mm', fields: ['root_diameter_mm'], unit: 'mm', decimals: 3 },
    { id: 'stress_area_mm2', fields: ['stress_area_mm2'], unit: 'mm²', decimals: 1 },
  ],
  formula: ['H = √3 / 2 · P', 'd₂ = D₂ = d − 0.6495 · P', 'd₁ = D₁ = d − 1.0825 · P', 'd₃ = d₁ − H / 6', 'Aₛ = π / 4 · ((d₂ + d₃) / 2)²', 'd − P'],
  sources: [
    { name: 'ISO 724 (IS 4218-3:1999)', url: 'https://law.resource.org/pub/in/bis/S01/is.4218.3.1999.pdf' },
    { name: 'ISO 898-1 (IS 1367-3:2002)', url: 'https://law.resource.org/pub/in/bis/S01/is.1367.3.2002.pdf' },
  ],
  expectedFile: 'thread-chart.json',
  charts: () => [true, false].map((coarse) => ({
    headers: [{ label: 'thread' }, { label: 'pitch_mm', unit: 'mm' }, { label: 'pitch_diameter_mm', unit: 'mm' }, { label: 'minor_diameter_mm', unit: 'mm' }, { label: 'stress_area_mm2', unit: 'mm²' }, { label: 'tapping_drill_mm', unit: 'mm' }],
    rows: THREADS.flatMap((t) => (coarse ? t.pitches_mm.slice(0, 1) : t.pitches_mm.slice(1)).map((p) => {
      const r = thread({ nominal_diameter_mm: t.d_mm, pitch_mm: p })!;
      return [coarse ? `M${t.d_mm}` : `M${t.d_mm} × ${p}`, num(p, 2), num(r.pitch_diameter_mm, 3), num(r.minor_diameter_mm, 3), num(r.stress_area_mm2, 1), num(r.tapping_drill_mm, 2)];
    })),
  })),
  quote: { process: 'not-sure' },
};

export default def;
