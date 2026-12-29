// K-factor, bend allowance and bend deduction. The same table and rules as sheet-metal-service/core/kfactor.py.
//
//   allowance BA = angle * (R + K * T)          angle in rad, 90 degrees for an L, 0 for a flat sheet
//   deduction BD = 2 * (R + T) * tan(angle / 2) - BA
//   flat length  = sum of the straight lengths + sum of BA = sum of the outer lengths - sum of BD

const TABLE: Readonly<Record<string, readonly (readonly [maxThickness: number, k: number])[]>> = {
  mild_steel: [[2, 0.33], [4, 0.38], [Infinity, 0.4]],
  steel: [[Infinity, 0.44]],
  stainless_steel: [[Infinity, 0.35]],
  aluminum: [[Infinity, 0.33]],
  copper: [[Infinity, 0.35]],
  brass: [[Infinity, 0.35]],
};

/** Material names as requests carry them ("Aluminium 5754", "Stainless Steel 304", "AISI 316L / 1.4404"). */
const FAMILIES: readonly (readonly [family: string, names: RegExp])[] = [
  ['stainless_steel', /stainless|inox|\b1\.4\d{3}\b|\b(aisi|ss)?\s*(304|316)l?\b/i],
  ['aluminum', /alumin|\ben[\s-]?aw\b|\balmg/i],
  ['brass', /brass|\bcuzn/i],
  ['copper', /copper|\bcu-?(etp|of)\b/i],
  ['steel', /steel|galvan|zintec|corten|hardox|\bs\d{3}|\bdc\s?0\d/i],
];

/** False for a material the table says nothing about: it gets the value of steel, and the pattern says so. */
export const knowsMaterial = (material: string): boolean => FAMILIES.some(([, names]) => names.test(material)) || material.toLowerCase().replace(/[ -]/g, '_') in TABLE;

export function kFactorOf(material: string | undefined, thickness: number): number {
  const name = material ?? 'steel';
  let key = name.toLowerCase().replace(/[ -]/g, '_');
  if (!Object.prototype.hasOwnProperty.call(TABLE, key)) key = FAMILIES.find(([, names]) => names.test(name))?.[0] ?? 'steel';
  // Measured on the model: 2.0000001 mm is a 2 mm sheet.
  return TABLE[key].find(([max]) => thickness <= max + 1e-3)?.[1] ?? 0.44;
}

export const bendAllowance = (angle: number, inner: number, thickness: number, k: number): number => angle * (inner + k * thickness);

export function bendDeduction(angle: number, inner: number, thickness: number, k: number): number | null {
  return angle < Math.PI - 1e-3 ? 2 * (inner + thickness) * Math.tan(angle / 2) - bendAllowance(angle, inner, thickness, k) : null;
}
