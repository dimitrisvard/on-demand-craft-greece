// Materials of the weight and cost calculators: a page of the material pages, its density, and its place in the quote form.
import { MATERIALS } from '../data/materials';
import type { FamilyId } from './types';

export interface SheetMaterial {
  slug: string;
  family: FamilyId;
  grade: string;
  /** Values of the quote form (src/components/quote-form/quoteOptions.ts); a material its sheet processes do not list
   *  goes there with the process "not sure" (src/lib/toolValues.ts). */
  material: string;
  subtype?: string;
}
export const SHEET_MATERIALS: readonly SheetMaterial[] = [
  { slug: 'structural-steel-s235-s355', family: 'steel', grade: 'S235 / S355', material: 'steel' },
  { slug: 'stainless-steel-304', family: 'stainless-steel', grade: '1.4301 (304)', material: 'stainless-steel', subtype: '304' },
  { slug: 'stainless-steel-316l', family: 'stainless-steel', grade: '1.4404 (316L)', material: 'stainless-steel', subtype: '316L' },
  { slug: 'aluminium-6061', family: 'aluminum', grade: 'EN AW-6061', material: 'aluminum', subtype: '6061' },
  { slug: 'aluminium-6082', family: 'aluminum', grade: 'EN AW-6082', material: 'aluminum', subtype: '6082' },
  { slug: 'aluminium-7075', family: 'aluminum', grade: 'EN AW-7075', material: 'aluminum' },
  { slug: 'copper-cu-etp', family: 'copper', grade: 'Cu-ETP', material: 'copper', subtype: 'e-cu' },
  { slug: 'titanium-grade-5', family: 'titanium', grade: 'Grade 5', material: 'titanium', subtype: 'grade5' },
  { slug: 'pom-acetal', family: 'plastic', grade: 'POM', material: 'pom', subtype: 'delrin' },
];
export const sheetMaterial = (slug: string): SheetMaterial | undefined => SHEET_MATERIALS.find((m) => m.slug === slug);

/** Density in g/cm3 from the material pages, so page and calculator can never disagree. */
export function densityOf(slug: string): number {
  const value = MATERIALS.find((m) => m.slug === slug)?.properties.find((p) => p.id === 'density')?.value;
  return Number(value);
}
