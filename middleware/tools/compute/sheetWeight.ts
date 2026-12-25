// Weight of flat sheet (roadmap WP 7.6): mass = volume * density. Pure: no clock, no I/O, units in the field names.
// A later version in another language has to pass middleware/tools/expected/sheet-weight.json.

export interface SheetWeightInput {
  length_mm: number;
  width_mm: number;
  thickness_mm: number;
  density_g_cm3: number;
  quantity_pcs: number;
}

export interface SheetWeightResult {
  area_m2: number;
  mass_per_area_kg_m2: number;
  mass_per_piece_kg: number;
  mass_total_kg: number;
}

/** null when an input is not a positive number or the quantity is not whole. */
export function sheetWeight(i: SheetWeightInput): SheetWeightResult | null {
  const { length_mm, width_mm, thickness_mm, density_g_cm3, quantity_pcs } = i;
  if (![length_mm, width_mm, thickness_mm, density_g_cm3, quantity_pcs].every((x) => Number.isFinite(x) && x > 0)) return null;
  if (!Number.isInteger(quantity_pcs)) return null;
  const area_m2 = (length_mm * width_mm) / 1_000_000;
  // 1 mm of thickness on 1 m2 is 1 dm3, so g/cm3 (= kg/dm3) times mm is kg/m2.
  const mass_per_area_kg_m2 = density_g_cm3 * thickness_mm;
  const mass_per_piece_kg = area_m2 * mass_per_area_kg_m2;
  return { area_m2, mass_per_area_kg_m2, mass_per_piece_kg, mass_total_kg: mass_per_piece_kg * quantity_pcs };
}
