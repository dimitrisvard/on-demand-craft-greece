// Surface roughness Ra, Rz and N grade (roadmap WP 10.4).
import { N_GRADES, raOfGrade, raOfRz, roughness } from '../compute/roughness';
import { n, num, s, trimmed } from './shared';
import type { ToolDef, ToolResult, ToolValues } from '../types';

const mode = (id: string) => (v: ToolValues): boolean => s(v, 'convert_from') === id;
const ra = (v: ToolValues): number => (s(v, 'convert_from') === 'from_grade' ? raOfGrade(s(v, 'n_grade')) : n(v, 'ra_um'));
/** The finest roughness of the quote form that keeps the value; none for a rough surface. */
function formValue(ra_um: number): string {
  if (ra_um < 0.4) return '';
  return ra_um < 0.8 ? '0.4' : ra_um < 1.6 ? '0.8' : ra_um < 3.2 ? '1.6' : 'standard';
}

const def: ToolDef = {
  id: 'surface-roughness',
  inputs: [
    { id: 'convert_from', kind: 'choice', initial: 'from_ra', options: () => ['from_ra', 'from_rz', 'from_grade'], word: true },
    { id: 'ra_um', kind: 'number', unit: 'µm', min: 0.025, max: 50, step: 0.001, initial: 1.6, when: mode('from_ra') },
    { id: 'rz_um', kind: 'number', unit: 'µm', min: 0.1, max: 350, step: 0.1, initial: 10, when: mode('from_rz') },
    { id: 'n_grade', kind: 'choice', initial: 'N7', options: () => N_GRADES.map((g) => g.grade), label: (x) => x, when: mode('from_grade') },
  ],
  compute: (v): ToolResult | null => {
    if (s(v, 'convert_from') === 'from_rz') {
      const r = raOfRz(n(v, 'rz_um'));
      return n(v, 'rz_um') > 0 ? { ra_low_um: r.low_um, ra_high_um: r.high_um } : null;
    }
    const r = roughness(ra(v));
    return r && { ...r };
  },
  outputs: [
    { id: 'rz_range_um', fields: ['rz_low_um', 'rz_high_um'], unit: 'µm', decimals: 1, digits: 2, main: true },
    { id: 'ra_range_um', fields: ['ra_low_um', 'ra_high_um'], unit: 'µm', decimals: 1, digits: 2, main: true },
    { id: 'ra_um', fields: ['ra_um'], unit: 'µm', decimals: 3 },
    { id: 'ra_uin', fields: ['ra_uin'], unit: 'µin', decimals: 0 },
    { id: 'n_grade', fields: ['n_grade'], unit: '', decimals: 0, text: true },
  ],
  formula: ['4 · Ra ≤ Rz ≤ 7 · Ra', '1 µm = 39.37 µin'],
  sources: [
    { name: 'ISO 1302 (IS 10719:1983)', url: 'https://law.resource.org/pub/in/bis/S01/is.10719.1983.pdf' },
    { name: 'Strack Norma, surface roughness', url: 'https://www.strack.de/media/22/bd/27/1710834034/Oberflchenbeschaffenheit.pdf' },
    { name: 'Modern Machine Shop, From Ra to Rz', url: 'https://mmsonline.com/columns/surface-texture-from-ra-to-rz' },
  ],
  expectedFile: 'surface-roughness.json',
  charts: () => [{
    headers: [{ label: 'n_grade' }, { label: 'ra_um', unit: 'µm' }, { label: 'ra_uin', unit: 'µin' }, { label: 'rz_low_um', unit: 'µm' }, { label: 'rz_high_um', unit: 'µm' }],
    rows: N_GRADES.map((g) => {
      const r = roughness(g.ra_um)!;
      return [{ name: g.grade }, trimmed(r.ra_um, 3), num(r.ra_uin, 0), trimmed(r.rz_low_um, 1), trimmed(r.rz_high_um, 2)];
    }),
  }],
  quote: { process: 'not-sure', fields: (v) => ({ surfaceRoughness: s(v, 'convert_from') === 'from_rz' ? '' : formValue(ra(v)) }) },
};

export default def;
