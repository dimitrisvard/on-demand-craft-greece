// Thermal expansion (roadmap WP 10.4).
import { EXPANSION, thermalExpansion } from '../compute/thermal';
import { n, num, s } from './shared';
import type { FamilyId, ToolDef } from '../types';

const OWN = 'own_value';
const NAMES: Readonly<Record<string, { family: FamilyId; label: string; form: { material: string; materialSubtype: string } }>> = {
  s355: { family: 'steel', label: 'S235 / S355', form: { material: 'steel', materialSubtype: 'any' } },
  '1.4301': { family: 'stainless-steel', label: '1.4301 (304)', form: { material: 'stainless-steel', materialSubtype: '304' } },
  '1.4404': { family: 'stainless-steel', label: '1.4404 (316L)', form: { material: 'stainless-steel', materialSubtype: '316L' } },
  '5754': { family: 'aluminum', label: 'EN AW-5754', form: { material: 'aluminum', materialSubtype: '5754' } },
  '5083': { family: 'aluminum', label: 'EN AW-5083', form: { material: 'aluminum', materialSubtype: '5083' } },
  '6061': { family: 'aluminum', label: 'EN AW-6061', form: { material: 'aluminum', materialSubtype: '6061' } },
  '6082': { family: 'aluminum', label: 'EN AW-6082', form: { material: 'aluminum', materialSubtype: '6082' } },
  '7075': { family: 'aluminum', label: 'EN AW-7075', form: { material: 'aluminum', materialSubtype: '7075' } },
  'cu-etp': { family: 'copper', label: 'Cu-ETP', form: { material: 'copper', materialSubtype: 'e-cu' } },
  cuzn37: { family: 'brass', label: 'CuZn37', form: { material: 'brass', materialSubtype: 'cuzn37' } },
};
const IDS = Object.keys(NAMES);

const def: ToolDef = {
  id: 'thermal-expansion',
  inputs: [
    { id: 'material', kind: 'choice', initial: 's355', options: () => [...IDS, OWN], word: true, family: (v) => NAMES[v]?.family ?? 'steel', label: (v) => NAMES[v]?.label ?? v },
    { id: 'alpha_um_m_k', kind: 'number', unit: '10⁻⁶/K', min: 0, max: 500, step: 0.1, initial: 12, when: (v) => s(v, 'material') === OWN },
    { id: 'length_mm', kind: 'number', unit: 'mm', min: 0.01, max: 1000000, step: 1, initial: 1000 },
    { id: 'from_c', kind: 'number', unit: '°C', min: -200, max: 1000, step: 1, initial: 20 },
    { id: 'to_c', kind: 'number', unit: '°C', min: -200, max: 1000, step: 1, initial: 80 },
  ],
  compute: (v) => {
    const alpha = s(v, 'material') === OWN ? n(v, 'alpha_um_m_k') : EXPANSION[s(v, 'material')];
    const r = thermalExpansion({ length_mm: n(v, 'length_mm'), from_c: n(v, 'from_c'), to_c: n(v, 'to_c'), alpha_um_m_k: alpha });
    return r && { ...r, alpha };
  },
  outputs: [
    { id: 'change_mm', fields: ['change_mm'], unit: 'mm', decimals: 3, digits: 3, signed: true, main: true },
    { id: 'new_length_mm', fields: ['new_length_mm'], unit: 'mm', decimals: 3 },
    { id: 'alpha_um_m_k', fields: ['alpha'], unit: '10⁻⁶/K', decimals: 1 },
  ],
  formula: ['ΔL = α · L · (T₂ − T₁)'],
  sources: [
    { name: 'EN 1993-1-1 (S235 / S355)', url: 'https://www.phd.eng.br/wp-content/uploads/2015/12/en.1993.1.1.2005.pdf' },
    { name: 'EN 10088-1: Metall Service Menziken', url: 'https://www.metallservice.ch/msm/msm-home/services/metall-lexion/physikalische-eigenschaften-edelstahl-rostfrei.pdf' },
    { name: 'BIKAR-METALLE (EN AW-…, Cu-ETP)', url: 'https://www.bikar.com/fileadmin/Unterlagen_BIKAR/Unterlagen_BIKAR_eng/datasheets_collection.pdf' },
    { name: 'Deutsches Kupferinstitut, CuZn37', url: 'https://cdn.shopify.com/s/files/1/0652/7241/4476/files/Datenblatt_CuZn37.pdf' },
    { name: 'Engineering ToolBox', url: 'https://www.engineeringtoolbox.com/linear-expansion-coefficients-d_95.html' },
  ],
  expectedFile: 'thermal-expansion.json',
  charts: () => {
    const steps = [10, 20, 50, 100];
    return [{
      headers: [{ label: 'material' }, { label: 'alpha_um_m_k', unit: '10⁻⁶/K' }, ...steps.map((k) => ({ text: `ΔT ${k} K` }))],
      rows: IDS.map((id) => [{ name: NAMES[id].label }, num(EXPANSION[id], 1), ...steps.map((k) => num(thermalExpansion({ length_mm: 1000, from_c: 0, to_c: k, alpha_um_m_k: EXPANSION[id] })!.change_mm, 2))]),
    }];
  },
  quote: { process: 'not-sure', material: (v) => NAMES[s(v, 'material')]?.form ?? null },
};

export default def;
