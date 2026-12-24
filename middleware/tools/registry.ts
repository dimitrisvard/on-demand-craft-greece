// The calculators (roadmap WP 7.6, extended by WP 10.4). A tool is one entry here plus its slugs (slugs.ts), its
// texts in 14 languages (i18n/<lang>.json) and its expected values (expected/<id>.json); routing, the Worker page, the
// React page, sitemap, menus and the hand-over to the quote form follow from the entry.
//
// Rules
//   - compute is a pure function of the entered values (and, for a cost estimate, of the rates); it answers null for
//     anything out of range, and the page then says so instead of printing a number.
//   - Every value printed is calculated here or comes from a published table that `sources` names (PLAN section 8).
//   - No price in this file: rates come from public_estimate_rules.
import { MATERIALS } from '../data/materials';
import { bendAllowance } from './compute/bendAllowance';
import { sheetWeight } from './compute/sheetWeight';
import { laserCost } from './compute/laserCost';
import { fit, HOLE_GRADES, holeLimits_um, MAIN_STEPS_MM, parseClass, SHAFT_GRADES, shaftLimits_um, type Grade, type HoleLetter, type ShaftLetter } from './compute/iso286';
import { thread, THREADS } from './compute/thread';
import { LASER_THICKNESS_MM, laserExample, laserMaterials, laserThicknesses } from './rates';
import type { ToolId } from './slugs';
import type { ChartNumber, FamilyId, ToolDef, ToolValues } from './types';

/** Below 100 g a weight is printed in grams, so a small part never weighs "0 kg". */
const GRAMS = { below: 0.1, factor: 1000, unit: 'g', digits: 3 } as const;

const n = (v: ToolValues, id: string): number => Number(v[id]);
const s = (v: ToolValues, id: string): string => String(v[id]);
const num = (value: number, decimals: number, signed?: true): ChartNumber => ({ value, decimals, ...(signed ? { signed } : {}) });

// ── Sheet weight: materials of the material pages, with their density ────────────────────────────────────────────

interface SheetMaterial {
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
const sheetMaterial = (slug: string): SheetMaterial | undefined => SHEET_MATERIALS.find((m) => m.slug === slug);

/** Density in g/cm3 from the material pages, so page and calculator can never disagree. */
export function densityOf(slug: string): number {
  const value = MATERIALS.find((m) => m.slug === slug)?.properties.find((p) => p.id === 'density')?.value;
  return Number(value);
}

// ── Fits: classes and the columns of the charts ─────────────────────────────────────────────────────────────────

const classes = (grades: Readonly<Record<string, readonly Grade[]>>): string[] => Object.entries(grades).flatMap(([letter, gs]) => gs.map((g) => `${letter}${g}`));
const HOLE_CLASSES = classes(HOLE_GRADES);
const SHAFT_CLASSES = classes(SHAFT_GRADES);
const CHART_HOLES = ['H7', 'H8', 'H9', 'H11', 'F8', 'G7', 'K7', 'N7', 'P7'] as const;
const CHART_SHAFTS = ['h6', 'h7', 'h9', 'f7', 'g6', 'k6', 'm6', 'n6', 'p6'] as const;

function limitsOf(kind: 'hole' | 'shaft', d_mm: number, cls: string): string {
  const c = parseClass(cls)!;
  const l = kind === 'hole' ? holeLimits_um(d_mm, c.letter as HoleLetter, c.grade as Grade)! : shaftLimits_um(d_mm, c.letter as ShaftLetter, c.grade as Grade)!;
  const sign = (v: number): string => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');
  return `${sign(l.upper_um)} / ${sign(l.lower_um)}`;
}
const stepName = (i: number): string => `${i === 0 ? 0 : MAIN_STEPS_MM[i - 1]} < d ≤ ${MAIN_STEPS_MM[i]}`;

// ── Threads ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** "M8x1.25": size and pitch. */
const threadId = (d: number, p: number): string => `M${d}x${p}`;
const parseThread = (id: string): { d: number; p: number } => {
  const m = /^M([\d.]+)x([\d.]+)$/.exec(id);
  return m ? { d: Number(m[1]), p: Number(m[2]) } : { d: NaN, p: NaN };
};
const threadLabel = (id: string): string => {
  const { d, p } = parseThread(id);
  return THREADS.some((t) => t.d_mm === d && t.pitches_mm[0] === p) ? `M${d} (P = ${p})` : `M${d} × ${p}`;
};

const ISO_286 = [
  { name: 'ISO 286-1, ISO 286-2 (IS 919-1:1993, IS 919-2:1993)', url: 'https://law.resource.org/pub/in/bis/S01/is.919.2.1993.pdf' },
];

export const TOOLS: Readonly<Record<ToolId, ToolDef>> = {
  'bend-allowance': {
    id: 'bend-allowance',
    inputs: [
      { id: 'thickness_mm', kind: 'number', unit: 'mm', min: 0.3, max: 20, step: 0.1, initial: 2 },
      { id: 'inside_radius_mm', kind: 'number', unit: 'mm', min: 0, max: 200, step: 0.1, initial: 2 },
      { id: 'bend_angle_deg', kind: 'number', unit: '°', min: 1, max: 150, step: 1, initial: 90 },
      { id: 'k_factor', kind: 'number', unit: '', min: 0, max: 0.5, step: 0.01, initial: 0.33 },
      { id: 'leg_a_mm', kind: 'number', unit: 'mm', min: 1, max: 6000, step: 0.1, initial: 50 },
      { id: 'leg_b_mm', kind: 'number', unit: 'mm', min: 1, max: 6000, step: 0.1, initial: 30 },
    ],
    compute: (v) => {
      const r = bendAllowance({ thickness_mm: n(v, 'thickness_mm'), inside_radius_mm: n(v, 'inside_radius_mm'), bend_angle_deg: n(v, 'bend_angle_deg'), k_factor: n(v, 'k_factor'), leg_a_mm: n(v, 'leg_a_mm'), leg_b_mm: n(v, 'leg_b_mm') });
      return r && { ...r };
    },
    outputs: [
      { id: 'flat_length_mm', fields: ['flat_length_mm'], unit: 'mm', decimals: 2, main: true },
      { id: 'bend_allowance_mm', fields: ['bend_allowance_mm'], unit: 'mm', decimals: 2 },
      { id: 'bend_deduction_mm', fields: ['bend_deduction_mm'], unit: 'mm', decimals: 2 },
      { id: 'outside_setback_mm', fields: ['outside_setback_mm'], unit: 'mm', decimals: 2 },
    ],
    formula: ['BA = π / 180 · A · (R + K · T)', 'OSSB = (R + T) · tan(A / 2)', 'BD = 2 · OSSB − BA', 'L = a + b − BD'],
    sources: [
      { name: 'SOLIDWORKS Help: K-Factor', url: 'https://help.solidworks.com/2022/English/SolidWorks/sldworks/c_K_Factor.htm' },
      { name: 'SheetMetal.Me: Bend Deduction', url: 'https://sheetmetal.me/formulas-and-functions/bend-deduction/' },
    ],
    expectedFile: 'bend-allowance.json',
    // Sheet of 1 to 6 mm with R = T, for the entered angle and K-factor.
    charts: (v) => [{
      headers: [{ label: 'thickness_mm', unit: 'mm' }, { label: 'inside_radius_mm', unit: 'mm' }, { label: 'bend_allowance_mm', unit: 'mm' }, { label: 'bend_deduction_mm', unit: 'mm' }],
      rows: [1, 1.5, 2, 2.5, 3, 4, 5, 6].flatMap((t) => {
        const r = bendAllowance({ thickness_mm: t, inside_radius_mm: t, bend_angle_deg: n(v, 'bend_angle_deg'), k_factor: n(v, 'k_factor'), leg_a_mm: 1000, leg_b_mm: 1000 });
        return r ? [[num(t, 1), num(t, 1), num(r.bend_allowance_mm, 2), num(r.bend_deduction_mm, 2)]] : [];
      }),
    }],
    quote: { process: 'sheet-metal', thickness: 'thickness_mm', bending: true },
  },

  'sheet-weight': {
    id: 'sheet-weight',
    inputs: [
      { id: 'material', kind: 'choice', initial: 'structural-steel-s235-s355', options: () => SHEET_MATERIALS.map((m) => m.slug), label: (v) => sheetMaterial(v)?.grade ?? v, family: (v) => sheetMaterial(v)?.family ?? 'steel' },
      { id: 'length_mm', kind: 'number', unit: 'mm', min: 1, max: 20000, step: 1, initial: 1000 },
      { id: 'width_mm', kind: 'number', unit: 'mm', min: 1, max: 20000, step: 1, initial: 500 },
      { id: 'thickness_mm', kind: 'number', unit: 'mm', min: 0.1, max: 200, step: 0.1, initial: 2 },
      { id: 'quantity_pcs', kind: 'number', unit: '', min: 1, max: 100000, step: 1, integer: true, initial: 1 },
    ],
    compute: (v) => {
      const density_g_cm3 = densityOf(s(v, 'material'));
      const r = sheetWeight({ length_mm: n(v, 'length_mm'), width_mm: n(v, 'width_mm'), thickness_mm: n(v, 'thickness_mm'), quantity_pcs: n(v, 'quantity_pcs'), density_g_cm3 });
      return r && { ...r, density_g_cm3 };
    },
    outputs: [
      { id: 'mass_per_piece_kg', fields: ['mass_per_piece_kg'], unit: 'kg', decimals: 3, small: GRAMS, main: true },
      { id: 'mass_total_kg', fields: ['mass_total_kg'], unit: 'kg', decimals: 2, digits: 3, small: GRAMS },
      { id: 'mass_per_area_kg_m2', fields: ['mass_per_area_kg_m2'], unit: 'kg/m²', decimals: 2 },
      { id: 'density_g_cm3', fields: ['density_g_cm3'], unit: 'g/cm³', decimals: 2 },
    ],
    formula: ['m = l · b · t · ρ', '1 m² · 1 mm · 7.85 g/cm³ = 7.85 kg'],
    // Density per material as on the material pages, which print the basis of each value.
    sources: [{ name: 'EN 1993-1-2 (S235 / S355: 7850 kg/m³)' }, { name: 'EN 10088-1 (1.4301, 1.4404)' }, { name: 'Microns Hub', page: 'materials' }],
    expectedFile: 'sheet-weight.json',
    charts: () => [{
      headers: [{ label: 'thickness_mm', unit: 'mm' }, { text: 'S235 / S355' }, { text: '1.4301 (304)' }, { text: 'EN AW-6082' }, { text: 'Cu-ETP' }],
      rows: [0.5, 0.8, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20].map((t) => [
        num(t, 1), ...['structural-steel-s235-s355', 'stainless-steel-304', 'aluminium-6082', 'copper-cu-etp'].map((slug) => num(densityOf(slug) * t, 2)),
      ]),
    }],
    quote: {
      process: 'sheet-metal', thickness: 'thickness_mm', quantity: 'quantity_pcs',
      material: (v) => { const m = sheetMaterial(s(v, 'material')); return m ? { material: m.material, ...(m.subtype ? { materialSubtype: m.subtype } : {}) } : null; },
    },
  },

  'laser-cutting-cost': {
    id: 'laser-cutting-cost',
    inputs: [
      { id: 'material', kind: 'choice', initial: '', options: laserMaterials, family: (v) => v as FamilyId, label: () => '' },
      { id: 'length_mm', kind: 'number', unit: 'mm', min: 1, max: 6000, step: 1, initial: 400 },
      { id: 'width_mm', kind: 'number', unit: 'mm', min: 1, max: 3000, step: 1, initial: 300 },
      { id: 'thickness_mm', kind: 'number', unit: 'mm', ...LASER_THICKNESS_MM, step: 0.1, initial: 2, ranges: (v, rates) => laserThicknesses(rates, s(v, 'material')) },
      { id: 'quantity_pcs', kind: 'number', unit: '', min: 1, max: 100000, step: 1, integer: true, initial: 10 },
    ],
    example: (rates) => laserExample(rates) ?? {},
    compute: (v, rates) => {
      const r = laserCost({ length_mm: n(v, 'length_mm'), width_mm: n(v, 'width_mm'), thickness_mm: n(v, 'thickness_mm'), material: s(v, 'material'), quantity_pcs: n(v, 'quantity_pcs') }, rates);
      return r && { ...r };
    },
    outputs: [
      { id: 'cost_range_eur', fields: ['cost_low_eur', 'cost_high_eur'], unit: 'EUR', decimals: 0, money: true, main: true },
      { id: 'area_total_m2', fields: ['area_total_m2'], unit: 'm²', decimals: 3, digits: 3 },
    ],
    formula: ['A = l · b · n', 'EUR = A · f'],
    sources: [{ name: 'Microns Hub' }],
    expectedFile: 'laser-cutting-cost.json',
    charts: () => [],
    quote: { process: 'laser-cutting', thickness: 'thickness_mm', quantity: 'quantity_pcs', material: (v) => ({ material: s(v, 'material') }) },
  },

  'fits-tolerances': {
    id: 'fits-tolerances',
    inputs: [
      { id: 'nominal_mm', kind: 'number', unit: 'mm', min: 0.1, max: 500, step: 0.1, initial: 25 },
      { id: 'hole_class', kind: 'choice', initial: 'H7', options: () => HOLE_CLASSES, label: (v) => v },
      { id: 'shaft_class', kind: 'choice', initial: 'g6', options: () => SHAFT_CLASSES, label: (v) => v },
    ],
    compute: (v) => {
      const r = fit({ nominal_mm: n(v, 'nominal_mm'), hole_class: s(v, 'hole_class'), shaft_class: s(v, 'shaft_class') });
      return r && { ...r };
    },
    outputs: [
      { id: 'fit', fields: ['fit'], unit: '', decimals: 0, word: true, main: true },
      { id: 'clearance_um', fields: ['clearance_min_um', 'clearance_max_um'], unit: 'µm', decimals: 1, signed: true },
      { id: 'hole_size_mm', fields: ['hole_min_mm', 'hole_max_mm'], unit: 'mm', decimals: 4 },
      { id: 'hole_deviation_um', fields: ['hole_lower_um', 'hole_upper_um'], unit: 'µm', decimals: 1, signed: true },
      { id: 'shaft_size_mm', fields: ['shaft_min_mm', 'shaft_max_mm'], unit: 'mm', decimals: 4 },
      { id: 'shaft_deviation_um', fields: ['shaft_lower_um', 'shaft_upper_um'], unit: 'µm', decimals: 1, signed: true },
    ],
    formula: ['i = 0.45 · ∛D + 0.001 · D  (µm, mm)', `IT6 = 10 i, IT7 = 16 i, IT8 = 25 i, IT9 = 40 i, IT10 = 64 i, IT11 = 100 i`, 'd = 16 · D^0.44, e = 11 · D^0.41, f = 5.5 · D^0.41, g = 2.5 · D^0.34', 'k = 0.6 · ∛D, m = IT7 − IT6, n = 5 · D^0.34'],
    sources: ISO_286,
    expectedFile: 'fits-tolerances.json',
    charts: () => [
      { headers: [{ label: 'nominal_mm', unit: 'mm' }, ...CHART_HOLES.map((c) => ({ text: c }))], rows: MAIN_STEPS_MM.map((end, i) => [stepName(i), ...CHART_HOLES.map((c) => limitsOf('hole', end, c))]) },
      { headers: [{ label: 'nominal_mm', unit: 'mm' }, ...CHART_SHAFTS.map((c) => ({ text: c }))], rows: MAIN_STEPS_MM.map((end, i) => [stepName(i), ...CHART_SHAFTS.map((c) => limitsOf('shaft', end, c))]) },
    ],
    quote: { process: 'not-sure' },
  },

  'thread-chart': {
    id: 'thread-chart',
    inputs: [{ id: 'thread', kind: 'choice', initial: 'M8x1.25', options: () => THREADS.flatMap((t) => t.pitches_mm.map((p) => threadId(t.d_mm, p))), label: threadLabel }],
    compute: (v) => {
      const { d, p } = parseThread(s(v, 'thread'));
      const r = thread({ nominal_diameter_mm: d, pitch_mm: p });
      return r && { ...r, pitch_mm: p };
    },
    outputs: [
      { id: 'tapping_drill_mm', fields: ['tapping_drill_mm'], unit: 'mm', decimals: 2, main: true },
      { id: 'pitch_mm', fields: ['pitch_mm'], unit: 'mm', decimals: 2 },
      { id: 'pitch_diameter_mm', fields: ['pitch_diameter_mm'], unit: 'mm', decimals: 3 },
      { id: 'minor_diameter_mm', fields: ['minor_diameter_mm'], unit: 'mm', decimals: 3 },
      { id: 'root_diameter_mm', fields: ['root_diameter_mm'], unit: 'mm', decimals: 3 },
      { id: 'stress_area_mm2', fields: ['stress_area_mm2'], unit: 'mm²', decimals: 1 },
    ],
    formula: ['H = √3 / 2 · P', 'd₂ = D₂ = d − 0.6495 · P', 'd₁ = D₁ = d − 1.0825 · P', 'd₃ = d₁ − H / 6', 'Aₛ = π / 4 · ((d₂ + d₃) / 2)²', 'd − P'],
    sources: [
      { name: 'ISO 724 (IS 4218-3:1999)', url: 'https://law.resource.org/pub/in/bis/S01/is.4218.3.1999.pdf' },
      { name: 'ISO 898-1 (IS 1367-3:2002)', url: 'https://law.resource.org/pub/in/bis/S01/is.1367.3.2002.pdf' },
    ],
    expectedFile: 'thread-chart.json',
    charts: () => [true, false].map((coarse) => ({
      headers: [{ label: 'thread' }, { label: 'pitch_mm', unit: 'mm' }, { label: 'pitch_diameter_mm', unit: 'mm' }, { label: 'minor_diameter_mm', unit: 'mm' }, { label: 'stress_area_mm2', unit: 'mm²' }, { label: 'tapping_drill_mm', unit: 'mm' }],
      rows: THREADS.flatMap((t) => (coarse ? t.pitches_mm.slice(0, 1) : t.pitches_mm.slice(1)).map((p) => {
        const r = thread({ nominal_diameter_mm: t.d_mm, pitch_mm: p })!;
        return [coarse ? `M${t.d_mm}` : `M${t.d_mm} × ${p}`, num(p, 2), num(r.pitch_diameter_mm, 3), num(r.minor_diameter_mm, 3), num(r.stress_area_mm2, 1), num(r.tapping_drill_mm, 2)];
      })),
    })),
    quote: { process: 'not-sure' },
  },
};

