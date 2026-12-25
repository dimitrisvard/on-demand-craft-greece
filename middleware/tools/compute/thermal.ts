// Thermal expansion (roadmap WP 10.4). Pure: no clock, no I/O, units in the field names.
//
//   dL = alpha * L * (T2 - T1)
// Coefficients for 20 to 100 degrees C from the sources named in defs/thermal-expansion.ts; each was compared with a
// second publication (Engineering ToolBox or another data sheet). Plastics are not in the list: their sources differ
// too much, the page has a field for a value of one's own.
// A later version in another language has to pass middleware/tools/expected/thermal-expansion.json.

/** 1e-6 per kelvin. */
export const EXPANSION: Readonly<Record<string, number>> = {
  s355: 12, '1.4301': 16, '1.4404': 16, '5754': 23.9, '5083': 24.2, '6061': 23, '6082': 23.4, '7075': 23.4, 'cu-etp': 16.8, cuzn37: 19,
};
export const ABSOLUTE_ZERO_C = -273.15;

export interface ExpansionInput { length_mm: number; from_c: number; to_c: number; alpha_um_m_k: number }
export interface ExpansionResult { change_mm: number; new_length_mm: number }

/** null for a length that is not positive, a coefficient below 0 or a temperature below absolute zero. */
export function thermalExpansion(i: ExpansionInput): ExpansionResult | null {
  if (![i.length_mm, i.from_c, i.to_c, i.alpha_um_m_k].every(Number.isFinite) || i.length_mm <= 0 || i.alpha_um_m_k < 0 || Math.min(i.from_c, i.to_c) < ABSOLUTE_ZERO_C) return null;
  const change_mm = i.alpha_um_m_k * 1e-6 * i.length_mm * (i.to_c - i.from_c);
  return { change_mm, new_length_mm: i.length_mm + change_mm };
}
