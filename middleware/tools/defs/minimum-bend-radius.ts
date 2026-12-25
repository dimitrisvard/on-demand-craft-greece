// Smallest bend radius and distance of holes from the bend (roadmap WP 10.4).
import { BEND_GRADES, bendRange_mm, isSteel, minimumBendRadius, type BendDirection } from '../compute/bendRadius';
import { n, num, s } from './shared';
import type { ToolDef } from '../types';

const CHART_MM = [1.5, 2, 3, 4, 5, 6, 8, 10, 12];
/** The grade of the quote form that the entry stands for. */
const FORM: Readonly<Record<string, { material: string; materialSubtype: string }>> = {
  S235JRC: { material: 'steel', materialSubtype: '1.0038' },
  S355J2C: { material: 'steel', materialSubtype: '1.0577' },
  'EN AW-5754 H111': { material: 'aluminum', materialSubtype: '5754' },
  'EN AW-5754 H22': { material: 'aluminum', materialSubtype: '5754' },
  'EN AW-5083 H111': { material: 'aluminum', materialSubtype: '5083' },
  'EN AW-6082 T6': { material: 'aluminum', materialSubtype: '6082' },
};

const def: ToolDef = {
  id: 'minimum-bend-radius',
  inputs: [
    { id: 'bend_grade', kind: 'choice', initial: 'S235JRC', options: () => BEND_GRADES, family: (v) => (isSteel(v) ? 'steel' : 'aluminum'), label: (v) => v },
    { id: 'thickness_mm', kind: 'number', unit: 'mm', min: 0.3, max: 30, step: 0.1, initial: 3, ranges: (v) => { const r = bendRange_mm(s(v, 'bend_grade')); return r ? [r] : []; } },
    { id: 'bend_direction', kind: 'choice', initial: 'transverse', options: () => ['transverse', 'parallel'], word: true, when: (v) => isSteel(s(v, 'bend_grade')) },
  ],
  compute: (v) => {
    const r = minimumBendRadius({ grade: s(v, 'bend_grade'), thickness_mm: n(v, 'thickness_mm'), direction: s(v, 'bend_direction') as BendDirection });
    return r && { ...r };
  },
  outputs: [
    { id: 'min_radius_mm', fields: ['min_radius_mm'], unit: 'mm', decimals: 1, main: true },
    { id: 'radius_factor', fields: ['radius_factor'], unit: '', decimals: 2 },
    { id: 'hole_distance_mm', fields: ['hole_distance_mm'], unit: 'mm', decimals: 1 },
  ],
  formula: ['a = 2.5 · s + r'],
  sources: [
    { name: 'EN 10025-2: thyssenkrupp Materials, S235JR', url: 'https://ucpcdn.thyssenkrupp.com/_legacy/UCPthyssenkruppBAMXFrance/assets.files/product_pdf/carbon_flat_steel_/plates_and_slabs_carbon_steel/s235jr_1_0038_11_2016_engl.pdf' },
    { name: 'EN 10025-2: thyssenkrupp Materials, S355', url: 'https://d2zo35mdb530wx.cloudfront.net/_binary/UCPthyssenkruppBAMaterialsSchulte/b77b3b4b-6b63-4ad2-9832-7e1d9890a9c4/Werkstoffdatenblatt-S355Jxx.pdf' },
    { name: 'EN 485-2: Color Metal', url: 'https://color-metal.ro/en/determining-minimum-bending-radius' },
    { name: 'EN 485-2: BIKAR-METALLE', url: 'https://www.bikar.com/fileadmin/Unterlagen_BIKAR/Unterlagen_BIKAR_eng/datasheets_collection.pdf' },
  ],
  expectedFile: 'minimum-bend-radius.json',
  charts: (v) => [{
    headers: [{ label: 'thickness_mm', unit: 'mm' }, ...BEND_GRADES.map((text) => ({ text: `${text} (mm)` }))],
    rows: CHART_MM.map((t) => [String(t), ...BEND_GRADES.map((grade) => {
      const r = minimumBendRadius({ grade, thickness_mm: t, direction: s(v, 'bend_direction') as BendDirection });
      return r ? num(r.min_radius_mm, 1) : '–';
    })]),
  }],
  quote: { process: 'sheet-metal', thickness: 'thickness_mm', bending: true, material: (v) => FORM[s(v, 'bend_grade')] ?? null },
};

export default def;
