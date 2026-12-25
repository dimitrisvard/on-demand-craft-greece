// Common materials with their names (roadmap WP 10.4), for the materials table, the weight of bars and tubes and the
// price range. One list, so a material has the same names, density and place in the quote form everywhere.
//
// Rules
//   - Density: the material pages (middleware/data/materials.ts) where the material has one, else the data sheet named
//     in SOURCES. A value the sources disagree on is left out (42CrMo4), never guessed.
//   - AISI/UNS and JIS names: only where two sources agree (SOURCES); null = no counterpart confirmed. They are the
//     nearest names, not a proof that two materials can replace each other.
//   - `form`: the values of the quote form (src/components/quote-form/quoteOptions.ts); a test compares them.
//   - `processes`: what the quote form offers for the grade; the same test compares them.
import { MATERIALS } from '../data/materials';
import type { FamilyId, SourceDef } from './types';

export type ProcessWord = 'machining' | 'sheet_metal' | 'moulding' | 'printing_3d';

export interface ListMaterial {
  id: string;
  family: FamilyId;
  /** EN name (EN 10025-2, EN 10083, EN 10088, EN 573, EN 12163), or the usual short name of a plastic. */
  en: string;
  /** Material number (DIN 17007 / EN 10027-2). */
  number: string | null;
  aisi: string | null;
  jis: string | null;
  density_g_cm3: number | null;
  /** Id of texts.words. */
  use: string;
  processes: readonly ProcessWord[];
  form: { material: string; materialSubtype: string };
}

/** Density in g/cm3 of a material page; "about 0.93" counts as 0.93. */
function pageDensity(slug: string): number {
  const value = MATERIALS.find((m) => m.slug === slug)?.properties.find((p) => p.id === 'density')?.value ?? '';
  return Number(value.replace('{about}', '').trim());
}

const M: readonly ProcessWord[] = ['machining'];
const MS: readonly ProcessWord[] = ['machining', 'sheet_metal'];
const MM: readonly ProcessWord[] = ['machining', 'moulding'];
const row = (
  id: string, family: FamilyId, en: string, number: string | null, aisi: string | null, jis: string | null,
  density: number | string | null, use: string, processes: readonly ProcessWord[], material: string, materialSubtype: string,
): ListMaterial => ({ id, family, en, number, aisi, jis, density_g_cm3: typeof density === 'string' ? pageDensity(density) : density, use, processes, form: { material, materialSubtype } });

export const LIST_MATERIALS: readonly ListMaterial[] = [
  row('s235jr', 'steel', 'S235JR', '1.0038', null, null, 'structural-steel-s235-s355', 'use_frames', MS, 'steel', '1.0038'),
  row('s355j2', 'steel', 'S355J2', '1.0577', null, null, 'structural-steel-s235-s355', 'use_frames', MS, 'steel', '1.0577'),
  row('c45', 'steel', 'C45', '1.0503', '1045', 'S45C', 'steel-c45', 'use_shafts', M, 'steel', 'C45'),
  row('42crmo4', 'steel', '42CrMo4', '1.7225', '4140', 'SCM440', null, 'use_gear_shafts', M, 'steel', '1.7225'),
  row('1.4301', 'stainless-steel', 'X5CrNi18-10', '1.4301', '304', 'SUS304', 'stainless-steel-304', 'use_food', MS, 'stainless-steel', '304'),
  row('1.4305', 'stainless-steel', 'X8CrNiS18-9', '1.4305', '303', 'SUS303', 7.9, 'use_turned', M, 'stainless-steel', '303'),
  row('1.4404', 'stainless-steel', 'X2CrNiMo17-12-2', '1.4404', '316L', 'SUS316L', 'stainless-steel-316l', 'use_marine', MS, 'stainless-steel', '316L'),
  row('5754', 'aluminum', 'EN AW-5754', '3.3535', '5754', null, 2.67, 'use_tanks', MS, 'aluminum', '5754'),
  row('5083', 'aluminum', 'EN AW-5083', '3.3547', '5083', 'A5083', 2.66, 'use_tanks', MS, 'aluminum', '5083'),
  row('6061', 'aluminum', 'EN AW-6061', '3.3211', '6061', 'A6061', 'aluminium-6061', 'use_housings', MS, 'aluminum', '6061'),
  row('6082', 'aluminum', 'EN AW-6082', '3.2315', '6082', null, 'aluminium-6082', 'use_machine_parts', MS, 'aluminum', '6082'),
  row('7075', 'aluminum', 'EN AW-7075', '3.4365', '7075', 'A7075', 'aluminium-7075', 'use_light_strong', M, 'aluminum', '7075'),
  row('cu-etp', 'copper', 'Cu-ETP (CW004A)', '2.0065', 'C11000', 'C1100', 'copper-cu-etp', 'use_busbars', MS, 'copper', 'e-cu'),
  row('cuzn37', 'brass', 'CuZn37 (CW508L)', '2.0321', null, null, 8.44, 'use_formed', ['sheet_metal'], 'brass', 'cuzn37'),
  row('cuzn39pb3', 'brass', 'CuZn39Pb3 (CW614N)', '2.0401', null, null, 'brass-cuzn39pb3', 'use_fittings', M, 'brass', 'ms58'),
  row('ti-grade5', 'titanium', 'TiAl6V4', '3.7165', null, null, 'titanium-grade-5', 'use_aerospace', M, 'titanium', 'grade5'),
  row('pom', 'plastic', 'POM', null, null, null, 'pom-acetal', 'use_sliding', MM, 'pom', 'delrin'),
  row('peek', 'plastic', 'PEEK', null, null, null, 'peek', 'use_hot_seals', MM, 'plastic', 'peek'),
  row('pa12', 'plastic', 'PA 12', null, null, null, 'pa12-nylon', 'use_prototypes', ['printing_3d'], '3dp-plastic', 'pa12'),
];

export const listMaterial = (id: string): ListMaterial | undefined => LIST_MATERIALS.find((m) => m.id === id);
/** Steel is known by its name, stainless steel by its number and AISI name. */
export function gradeName(m: ListMaterial): string {
  return m.family === 'stainless-steel' ? `${m.number} (${m.aisi})` : m.en;
}
export const formOf = (id: string): ListMaterial['form'] | null => listMaterial(id)?.form ?? null;
/** Materials that can be weighed. */
export const WEIGHED: readonly string[] = LIST_MATERIALS.filter((m) => m.density_g_cm3 !== null).map((m) => m.id);

export const MATERIAL_SOURCES: readonly SourceDef[] = [
  { name: 'Mitsubishi Materials, material cross reference list', url: 'https://mitsubishicarbide.net:443/contents/mmus/enus/manual/material_cross_reference.pdf' },
  { name: 'BIKAR-METALLE, datasheets (EN 485-2, EN 573-3)', url: 'https://www.bikar.com/fileadmin/Unterlagen_BIKAR/Unterlagen_BIKAR_eng/datasheets_collection.pdf' },
  { name: 'Swiss Steel Group, 1.4305', url: 'https://swisssteel-group.com/content-media/documents/Data-Sheets/Stainless-Steel/1.4305_de.pdf' },
  { name: 'Deutsches Kupferinstitut, CuZn37', url: 'https://cdn.shopify.com/s/files/1/0652/7241/4476/files/Datenblatt_CuZn37.pdf' },
];
