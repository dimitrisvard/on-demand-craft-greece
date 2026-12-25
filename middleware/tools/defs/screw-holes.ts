// Clearance hole, counterbore and countersink (roadmap WP 10.4).
import { HOLE_FITS, SCREW_SIZES, screwHole, type HoleFit } from '../compute/screwHoles';
import { s, trimmed } from './shared';
import type { ToolDef } from '../types';

const sizeOf = (label: string): number => Number(label.slice(1));

const def: ToolDef = {
  id: 'screw-holes',
  inputs: [
    { id: 'screw_size', kind: 'choice', initial: 'M8', options: () => SCREW_SIZES.map((x) => `M${x.d_mm}`), label: (v) => v },
    { id: 'hole_fit', kind: 'choice', initial: 'fit_medium', options: () => HOLE_FITS, word: true },
  ],
  compute: (v) => {
    const r = screwHole({ nominal_diameter_mm: sizeOf(s(v, 'screw_size')), fit: s(v, 'hole_fit') as HoleFit });
    return r && { ...r };
  },
  outputs: [
    { id: 'clearance_hole_mm', fields: ['clearance_hole_mm'], unit: 'mm', decimals: 1, main: true },
    { id: 'counterbore_diameter_mm', fields: ['counterbore_diameter_mm'], unit: 'mm', decimals: 1 },
    { id: 'counterbore_depth_mm', fields: ['counterbore_depth_mm'], unit: 'mm', decimals: 1 },
    { id: 'countersink_diameter_mm', fields: ['countersink_diameter_mm'], unit: 'mm', decimals: 1 },
  ],
  formula: ['ISO 273: H12 / H13 / H14', 'ISO 4762', 'ISO 10642: 90°'],
  sources: [
    { name: 'ISO 273 (IS 1821:1987)', url: 'https://law.resource.org/pub/in/bis/S01/is.1821.1987.pdf' },
    { name: 'IS 3406-2:1986', url: 'https://law.resource.org/pub/in/bis/S01/is.3406.2.1986.pdf' },
    { name: 'IS 3406-1:1986', url: 'https://law.resource.org/pub/in/bis/S01/is.3406.1.1986.pdf' },
    { name: 'Würth, countersinks ISO 10642', url: 'https://tashev-galving.com/files/spec/127%20WUR%20870.pdf' },
  ],
  expectedFile: 'screw-holes.json',
  charts: () => [{
    headers: [{ label: 'screw_size' }, ...HOLE_FITS.map((label) => ({ label, unit: 'mm' })), { label: 'counterbore_diameter_mm', unit: 'mm' }, { label: 'counterbore_depth_mm', unit: 'mm' }, { label: 'countersink_diameter_mm', unit: 'mm' }],
    rows: SCREW_SIZES.map((x) => [
      `M${x.d_mm}`, ...x.holes_mm.map((h) => trimmed(h, 1)), ...x.counterbore_mm.map((c) => trimmed(c, 1)), x.countersink_mm ? trimmed(x.countersink_mm, 1) : '–',
    ]),
  }],
  quote: { process: 'not-sure' },
};

export default def;
