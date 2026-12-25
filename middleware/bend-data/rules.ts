// The workshop's bend data (roadmap WP 10.5): shape and checks of data/bend-rules.json, the one source of the page, the
// downloads (./files.ts), the PDF (workers/ops/src/bend-data/pdf.ts) and the Fusion add-in (WP 10.6). Pure.
//
//   schema          1
//   status          "example" (never served) or "workshop" (the workshop's own test bends)
//   name            name printed in every file
//   version, date   counted up and dated by scripts/roadmap/bend-data.mjs
//   page            address printed in every file
//   process         "Sheet metal bending", or the exact process if the owner names it, e.g. "Air bending"
//   bend_angle_deg  90: the angle through which the sheet was bent in the test bends
//   rules[]         one row per material, thickness and inside radius:
//     material            name as in a drawing, e.g. "1.4301"
//     thickness_mm, inside_radius_mm
//     tool                name of punch and die
//     die_opening_mm      V opening of the die; null for a machine without a die
//     k_factor            neutral line as a share of the thickness from the inside face (ANSI), 3 decimals
//     bend_deduction_mm   for bend_angle_deg, from the outside legs to the virtual sharp corner, 2 decimals
//     min_flange_mm       shortest outside leg
//     standard            the radius to take when the material is given without one: exactly one row per material and thickness
//
// What counts as impossible
//   - Outside the range of the calculator (../tools/defs/bend-allowance.ts): thickness 0.3 to 20, radius 0 to 200.
//   - k_factor not above 0 or above 0.5. The neutral line starts in the middle of the sheet (0.5) and moves inwards when
//     bending (SOLIDWORKS Help "K-Factor": ratio of the neutral sheet to the thickness; the calculator has the same limit).
//   - A deduction that does not follow from thickness, radius and k_factor (SOLIDWORKS Help "Bend Allowance and Bend
//     Deduction": BD = twice the outside setback - BA). Allowed difference: rounding only, see deductionTolerance_mm.
//   - An outside leg shorter than the setback R + T: the bend itself needs that much.
//   - In a V die at 90 degrees both legs stand at 45 degrees and rest on the edges of the opening V. On sharp edges the leg
//     would have to reach V / sqrt(2) = 0.71 V from the virtual corner. On an edge of radius r, with die flanks at the angle a
//     to the horizontal, it is V / sqrt(2) + r * (sqrt(2) * tan(a / 2) - 1): 0.4 r less for an 88 degree die. The table does
//     not say r, and the usual charts give about 0.7 V, so only a leg below MIN_LEG_PER_OPENING * V is refused.
//   - An opening below sqrt(2) * (R + T): its edges would touch the rounded part.
//   - A material number with fewer than four decimals (1.431): a spreadsheet dropped the last zero of 1.4310.
import { bendAllowance, type BendAllowanceResult } from '../tools/compute/bendAllowance';

export const BEND_ANGLE_DEG = 90;
export const BEND_DATA_PAGE = 'https://www.micronshub.eu/en/tools/bend-data';
export const MAX_RULES = 500;
/** 0.6 leaves room for a die edge radius of a quarter of the opening. */
export const MIN_LEG_PER_OPENING = 0.6;

export interface BendRule {
  material: string;
  thickness_mm: number;
  tool: string;
  die_opening_mm: number | null;
  inside_radius_mm: number;
  k_factor: number;
  bend_deduction_mm: number;
  min_flange_mm: number;
  standard: boolean;
}

export interface BendData {
  schema: 1;
  status: 'example' | 'workshop';
  name: string;
  version: number;
  date: string;
  page: string;
  process: string;
  bend_angle_deg: 90;
  rules: BendRule[];
}

/** The bend itself, whatever the legs are; null for impossible values. */
export function bendOf(r: Pick<BendRule, 'thickness_mm' | 'inside_radius_mm' | 'k_factor'>, bend_angle_deg: number = BEND_ANGLE_DEG): Omit<BendAllowanceResult, 'flat_length_mm'> | null {
  return bendAllowance({ thickness_mm: r.thickness_mm, inside_radius_mm: r.inside_radius_mm, k_factor: r.k_factor, bend_angle_deg, leg_a_mm: 1e6, leg_b_mm: 1e6 });
}

/** The k_factor that belongs to a measured deduction at 90 degrees. */
export const kFromDeduction = (thickness_mm: number, inside_radius_mm: number, bend_deduction_mm: number): number =>
  ((2 * (inside_radius_mm + thickness_mm) - bend_deduction_mm) / (Math.PI / 2) - inside_radius_mm) / thickness_mm;

/** Rounding of the deduction to 0.01 mm and of k_factor to 0.001: at most 0.021 mm at 20 mm. The page states 0.03 mm. */
export const deductionTolerance_mm = (thickness_mm: number): number => 0.005 + (Math.PI / 2) * thickness_mm * 0.0005 + 1e-9;
export const STATED_DIFFERENCE_MM = 0.03;

/** Part of a file name for a material. */
export const materialSlug = (material: string): string => material.replace(/ß/g, 'ss').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Starts with a letter or digit, so no spreadsheet reads it as a formula; no quotes, line breaks or control characters.
const TEXT_RE = /^[\p{L}\p{N}][\p{L}\p{N} .,:/()+°×-]{0,59}$/u;
const isDate = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().startsWith(x);
const decimals = (x: number, max: number): boolean => Math.abs(x * 10 ** max - Math.round(x * 10 ** max)) < 1e-6;
const mm = (x: number): string => `${Math.round(x * 100) / 100} mm`;

function ruleProblems(r: Partial<BendRule> | null): string[] {
  if (typeof r !== 'object' || r === null) return ['is not a row'];
  const out: string[] = [];
  for (const field of ['material', 'tool'] as const) {
    if (typeof r[field] !== 'string' || !TEXT_RE.test(r[field])) out.push(`${field}: enter a name of up to 60 letters and digits that starts with a letter or digit`);
  }
  if (typeof r.material === 'string' && /^\d[.,]\d{1,3}$/.test(r.material)) {
    out.push(`material: "${r.material}" is not a complete material number, which has four decimals. If it is ${r.material.replace(',', '.').padEnd(6, '0')}, the spreadsheet dropped the zero: format the column as text and enter it again`);
  }
  const number = (field: 'thickness_mm' | 'inside_radius_mm' | 'k_factor' | 'bend_deduction_mm' | 'min_flange_mm', min: number, max: number, places: number): boolean => {
    const x = r[field];
    if (typeof x !== 'number' || !Number.isFinite(x)) return out.push(`${field}: a number is missing`), false;
    if (x < min || x > max) return out.push(`${field}: ${x} is outside ${min} to ${max}`), false;
    if (!decimals(x, places)) return out.push(`${field}: ${x} has more than ${places} decimals`), false;
    return true;
  };
  const known = [
    number('thickness_mm', 0.3, 20, 3),
    number('inside_radius_mm', 0, 200, 3),
    number('k_factor', 0.001, 0.5, 3),
    number('bend_deduction_mm', 0.01, 1000, 2),
    number('min_flange_mm', 0.1, 1000, 3),
  ];
  if (typeof r.standard !== 'boolean') out.push('standard: yes or no is missing');
  const die = r.die_opening_mm;
  const dieOk = die === null || (typeof die === 'number' && Number.isFinite(die) && die > 0 && die <= 1000);
  if (!dieOk) out.push('die_opening_mm: enter the V opening, or leave it empty for a machine without a die');
  if (!known.every(Boolean) || !dieOk) return out;
  const { thickness_mm: t, inside_radius_mm: ri, k_factor: k, bend_deduction_mm: bd, min_flange_mm: flange } = r as BendRule;
  const expected = bendOf({ thickness_mm: t, inside_radius_mm: ri, k_factor: k })!.bend_deduction_mm;
  if (Math.abs(expected - bd) > deductionTolerance_mm(t)) {
    out.push(`bend_deduction_mm: ${bd} does not fit; radius, thickness and K-factor ${k} give ${mm(expected)}, and a deduction of ${bd} would mean a K-factor of ${kFromDeduction(t, ri, bd).toFixed(3)}. Enter only the one you measured`);
  }
  if (flange < ri + t) out.push(`min_flange_mm: ${flange} is impossible; the bend alone needs ${mm(ri + t)} (radius plus thickness)`);
  if (die != null) {
    if (die < Math.SQRT2 * (ri + t)) out.push(`die_opening_mm: ${die} is too small for radius ${ri} and thickness ${t}; at least ${mm(Math.SQRT2 * (ri + t))}`);
    else if (flange < MIN_LEG_PER_OPENING * die - 1e-9) out.push(`min_flange_mm: ${flange} is too short for a die of ${die} mm; the leg would slip into the opening. About ${mm(0.7 * die)} is usual, less than ${mm(MIN_LEG_PER_OPENING * die)} is not accepted`);
  }
  return out;
}

/** Everything that is wrong, in plain sentences with the number of the row (1 = first row of values); [] = the file is good. */
export function bendDataProblems(data: unknown): string[] {
  const d = data as Partial<BendData> | null;
  if (typeof d !== 'object' || d === null || Array.isArray(d)) return ['The file is not a bend data file.'];
  const out: string[] = [];
  if (d.schema !== 1) out.push('schema must be 1.');
  if (d.status !== 'example' && d.status !== 'workshop') out.push('status must be "example" or "workshop".');
  for (const field of ['name', 'process'] as const) if (typeof d[field] !== 'string' || !TEXT_RE.test(d[field])) out.push(`${field} is missing.`);
  if (!Number.isInteger(d.version) || Number(d.version) < 0) out.push('version must be a whole number.');
  if (!isDate(d.date)) out.push('date must be a day such as 2027-01-31.');
  if (d.page !== BEND_DATA_PAGE) out.push(`page must be ${BEND_DATA_PAGE}.`);
  if (d.bend_angle_deg !== BEND_ANGLE_DEG) out.push('bend_angle_deg must be 90.');
  if (!Array.isArray(d.rules) || d.rules.length === 0 || d.rules.length > MAX_RULES) return [...out, `Between 1 and ${MAX_RULES} rows are needed.`];
  const rows = d.rules.map((r) => ruleProblems(r));
  rows.forEach((list, i) => out.push(...list.map((p) => `Row ${i + 1}, ${p}.`)));
  if (rows.some((list) => list.length > 0)) return out;

  const names = new Map<string, string>();
  const seen = new Map<string, number>();
  const standards = new Map<string, number>();
  d.rules.forEach((r, i) => {
    const slug = materialSlug(r.material);
    if (slug === '') out.push(`Row ${i + 1}, material: "${r.material}" needs at least one plain letter or digit.`);
    if (names.has(slug) && names.get(slug) !== r.material) out.push(`Row ${i + 1}, material: "${r.material}" and "${names.get(slug)}" look like the same material; write them the same way.`);
    names.set(slug, names.get(slug) ?? r.material);
    if (d.status === 'workshop' && /example/i.test(`${r.material} ${r.tool}`)) out.push(`Row ${i + 1} is still an example.`);
    const key = `${slug}|${r.thickness_mm}|${r.inside_radius_mm}`;
    if (seen.has(key)) out.push(`Row ${i + 1} repeats row ${seen.get(key)! + 1}: same material, thickness and inside radius.`);
    seen.set(key, seen.get(key) ?? i);
    const group = `${r.material}, ${r.thickness_mm} mm`;
    standards.set(group, (standards.get(group) ?? 0) + (r.standard ? 1 : 0));
  });
  for (const [group, count] of standards) if (count !== 1) out.push(`${group}: mark exactly one inside radius as standard (${count} are marked).`);
  return out;
}

/** The data when it may be shown: the workshop's own values, without a problem. */
export const usableBendData = (data: unknown): BendData | null =>
  (data as { status?: unknown } | null)?.status === 'workshop' && bendDataProblems(data).length === 0 ? (data as BendData) : null;

/** The rows by material (order of the file), each with its thicknesses and radii in ascending order. */
export function byMaterial(data: BendData): Array<{ material: string; slug: string; sheets: Array<{ thickness_mm: number; rules: BendRule[] }> }> {
  const groups = new Map<string, Map<number, BendRule[]>>();
  for (const r of data.rules) {
    const sheets = groups.get(r.material) ?? new Map<number, BendRule[]>();
    groups.set(r.material, sheets.set(r.thickness_mm, [...(sheets.get(r.thickness_mm) ?? []), r]));
  }
  return [...groups].map(([material, sheets]) => ({
    material,
    slug: materialSlug(material),
    sheets: [...sheets].sort(([a], [b]) => a - b).map(([thickness_mm, rules]) => ({ thickness_mm, rules: [...rules].sort((a, b) => a.inside_radius_mm - b.inside_radius_mm) })),
  }));
}
