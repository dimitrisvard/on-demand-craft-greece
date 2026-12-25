// Material recognition for pricing: canonical grades with their common aliases (EN numbers, AISI, DIN short names,
// trade names), the material family of a grade, family densities, catalogue matching and the EUR-per-kg derivation.
//
// Rules
//   - A grade is recognised by normalised alias (upper case, spaces, hyphens, dots and slashes removed) anywhere in
//     the material text; the longest alias wins, so '304L' is not read as '304'.
//   - Family without a grade: keyword match (several languages); density comes from the family (physical constants,
//     kg/m3), never from a business table.
//   - Catalogue match for sheet metal: form_factor 'sheet', same canonical grade, dimensions.thickness_mm within
//     +/- 0.05 mm, available; for CNC: same grade, any form. Ties: a row with price_per_kg first, then by id.
//   - EUR per kg: price_per_kg, else price_per_unit when stock_unit is 'kg', else price_per_unit / weight_per_unit;
//     anything else (or a currency other than EUR) is unknown and makes the material component manual.

import type { CatalogMaterialRow, EurPerKgSource } from './types';
import { GRADES, normaliseGradeText, recogniseMaterial, type MaterialFamily } from '../../../shared/src/business/material-names';

export { normaliseGradeText, recogniseMaterial, type MaterialFamily };

/** Density per family in kg/m3. */
export const DENSITY_KG_M3: Readonly<Record<MaterialFamily, number>> = Object.freeze({
  steel: 7850,
  stainless: 7950,
  aluminium: 2700,
  copper: 8960,
  brass: 8500,
  titanium: 4430,
});

/** Material names of the unfold service's K-factor table (sheet-metal-service/config.py:22-29). */
const UNFOLD_MATERIAL: Readonly<Record<MaterialFamily, string>> = Object.freeze({
  steel: 'steel',
  stainless: 'stainless_steel',
  aluminium: 'aluminum',
  copper: 'copper',
  brass: 'brass',
  titanium: 'steel',
});

/** The unfold service's material name for a family (its default 'steel' when unknown). */
export function unfoldMaterial(family: string | null): string {
  return family && family in UNFOLD_MATERIAL ? UNFOLD_MATERIAL[family as MaterialFamily] : 'steel';
}

/** Family of a canonical grade, else null. */
export function familyOfGrade(grade: string | null): MaterialFamily | null {
  if (!grade) return null;
  return GRADES.find((g) => g.grade === grade)?.family ?? recogniseMaterial(grade).family;
}

function num(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

/** EUR per kg of a catalogue row and where it came from, or null. */
export function eurPerKg(row: CatalogMaterialRow): { value: number; source: EurPerKgSource } | null {
  if (row.currency && row.currency.toUpperCase() !== 'EUR') return null;
  const perKg = num(row.price_per_kg);
  if (perKg !== null && perKg > 0) return { value: perKg, source: 'price_per_kg' };
  const perUnit = num(row.price_per_unit);
  if (perUnit === null || perUnit <= 0) return null;
  if ((row.stock_unit ?? '').toLowerCase() === 'kg') return { value: perUnit, source: 'kg_unit' };
  const weight = num(row.weight_per_unit);
  if (weight !== null && weight > 0) return { value: perUnit / weight, source: 'unit_per_weight' };
  return null;
}

export const THICKNESS_TOLERANCE_MM = 0.05;

/** The catalogue row used for a line's material price (see the rules above), or null. */
export function matchCatalog(rows: readonly CatalogMaterialRow[], o: { grade: string | null; thickness_mm: number | null; process: 'sheet_metal' | 'cnc' | 'other' }): CatalogMaterialRow | null {
  if (!o.grade) return null;
  const candidates = rows.filter((r) => {
    if (r.is_available === false) return false;
    if (recogniseMaterial(r.material_grade).grade !== o.grade) return false;
    if (o.process !== 'sheet_metal') return true;
    if (r.form_factor !== 'sheet' || o.thickness_mm === null) return false;
    const t = num((r.dimensions ?? {}).thickness_mm);
    return t !== null && Math.abs(t - o.thickness_mm) <= THICKNESS_TOLERANCE_MM + 1e-9;
  });
  const rank = (r: CatalogMaterialRow): number => {
    const price = eurPerKg(r);
    return price === null ? 2 : price.source === 'price_per_kg' ? 0 : 1;
  };
  return [...candidates].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))[0] ?? null;
}
