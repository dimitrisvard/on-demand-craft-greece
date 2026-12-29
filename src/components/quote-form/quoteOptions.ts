// Quote form v2 (rebuild Phase 5, step p5-quote-design): the choices a part offers, filtered by process and
// material, their visible labels (i18n keys with English defaults), and the local draft.
//
// Stored values stay the ones the request payload and the admin pages already know (cnc-milling, stainless-steel,
// 304, iso2768-m, ...). Only the labels shown to the visitor are new. English admin labels for the payload stay in
// constants/materialOptions.ts.
//
// No unconfirmed facts here (rebuild rule 8): delivery speeds carry no days, nothing promises a tolerance.

import type { FormValues, PartDetails } from './types';

export type Translate = (key: string, fallback: string, options?: Record<string, unknown>) => string;

/** Metal 3D printing is not offered (owner decision of 28 December 2026): the form and the site texts say plastics and resins only. */
export const METAL_3D_PRINTING = false;

export const SHEET_PROCESSES = ['laser-cutting', 'sheet-metal'] as const;
/** Processes that need a sheet thickness (the server-side meaning of "thickness required" is unchanged). */
export const THICKNESS_PROCESSES = ['laser-cutting', 'sheet-metal', 'plasma-cutting'];

export const PROCESS_VALUES = ['cnc-milling', 'turning', 'sheet-metal', 'laser-cutting', '3d-printing', 'injection-molding', 'not-sure'] as const;

/** Tenant capability keys mapped to process values (tenant sites show only their enabled processes). */
export const CAPABILITY_TO_PROCESS: Record<string, string> = {
  cnc_milling: 'cnc-milling',
  cnc_turning: 'turning',
  laser_cutting: 'laser-cutting',
  sheet_metal: 'sheet-metal',
  '3d_printing': '3d-printing',
  injection_molding: 'injection-molding',
};

export function processLabel(t: Translate, value: string): string {
  switch (value) {
    case 'cnc-milling': return t('mh_q_proc_cnc_milling', 'CNC milling');
    case 'turning': return t('mh_q_proc_turning', 'CNC turning');
    case 'sheet-metal': return t('mh_q_proc_sheet_metal', 'Sheet metal (cut and bent)');
    case 'laser-cutting': return t('mh_q_proc_laser_cutting', 'Laser cutting (flat parts)');
    case '3d-printing': return t('mh_q_proc_3d_printing', '3D printing');
    case 'injection-molding': return t('mh_q_proc_injection_molding', 'Injection molding');
    case 'not-sure': return t('mh_q_not_sure', 'Not sure, recommend one');
    default: return value;
  }
}

/** A process guess from the file extension; the visitor can change it. Empty when there is no sensible guess. */
export function suggestProcess(fileName: string): string {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (ext === 'dxf' || ext === 'dwg') return 'laser-cutting';
  if (ext === 'stl' || ext === '3mf' || ext === 'obj') return '3d-printing';
  return '';
}

// ---- materials ----

export const MATERIAL_FAMILIES = ['aluminum', 'stainless-steel', 'steel', 'copper', 'brass', 'titanium', 'plastic', 'pom', '3dp-plastic', '3dp-metal', 'not-sure'] as const;

export function materialLabel(t: Translate, value: string): string {
  switch (value) {
    case 'aluminum': return t('mh_q_mat_aluminium', 'Aluminium');
    case 'stainless-steel': return t('mh_q_mat_stainless', 'Stainless steel');
    case 'steel': return t('mh_q_mat_steel', 'Steel');
    case 'copper': return t('mh_q_mat_copper', 'Copper');
    case 'brass': return t('mh_q_mat_brass', 'Brass');
    case 'titanium': return t('mh_q_mat_titanium', 'Titanium');
    case 'plastic': return t('mh_q_mat_plastic', 'Engineering plastic');
    case 'pom': return t('mh_q_mat_pom', 'POM (acetal)');
    case '3dp-plastic': return t('mh_q_mat_3dp_plastic', 'Plastic for 3D printing');
    case '3dp-metal': return t('mh_q_mat_3dp_metal', 'Metal for 3D printing');
    case 'not-sure': return t('mh_q_not_sure', 'Not sure, recommend one');
    default: return value;
  }
}

/**
 * Grades: value as stored, designation (language-neutral: numbers, EN and DIN names), an optional plain-language
 * note shown in brackets after it (translated: [i18n key, English default]), and the processes it suits.
 */
type Route = 'machining' | 'sheet' | 'molding' | 'printing';
type GradeNote = readonly [key: string, fallback: string];
interface Grade { value: string; designation?: string; note?: GradeNote; routes: Route[] }

const NOTE_COLD_ROLLED: GradeNote = ['mh_q_note_cold_rolled', 'cold-rolled sheet'];
const NOTE_GALVANISED: GradeNote = ['mh_q_note_galvanised', 'galvanised sheet'];
const NOTE_FREE_CUTTING: GradeNote = ['mh_q_note_free_cutting', 'free-cutting'];
const NOTE_SHEET: GradeNote = ['mh_q_note_sheet', 'sheet'];
const NOTE_ACRYLIC: GradeNote = ['mh_q_note_acrylic', 'acrylic'];
const NOTE_POLYCARBONATE: GradeNote = ['mh_q_note_polycarbonate', 'polycarbonate'];
const NOTE_NYLON6: GradeNote = ['mh_q_note_nylon6', 'nylon 6'];
const NOTE_POLYPROPYLENE: GradeNote = ['mh_q_note_polypropylene', 'polypropylene'];
const NOTE_GLASS_FILLED: GradeNote = ['mh_q_note_glass_filled', 'glass-filled'];
const NOTE_ACETAL: GradeNote = ['mh_q_note_acetal', 'acetal'];

const M: Route[] = ['machining'];
const MS: Route[] = ['machining', 'sheet'];
const MM: Route[] = ['machining', 'molding'];
const S: Route[] = ['sheet'];
const P: Route[] = ['printing'];
const ALL: Route[] = ['machining', 'sheet', 'molding', 'printing'];

const GRADES: Record<string, Grade[]> = {
  aluminum: [
    { value: 'any', routes: ALL },
    { value: '2007', designation: '2007 / 3.1645 / AlCuMgPb', routes: M },
    { value: '2017A', designation: '2017A / 3.1325 / AlCu4MgSi', routes: M },
    { value: '5083', designation: '5083 / 3.3547 / AlMg4.5Mn', routes: MS },
    { value: '5754', designation: '5754 / 3.3535 / AlMg3', routes: MS },
    { value: '6060', designation: '6060 / 3.3206 / AlMgSi', routes: M },
    { value: '6061', designation: '6061 / 3.3211 / AlMg1SiCu', routes: MS },
    { value: '6082', designation: '6082 / 3.2315 / AlSi1MgMn', routes: MS },
    { value: '7075', designation: '7075 / 3.4365 / AlZn5.5MgCu', routes: M },
  ],
  'stainless-steel': [
    { value: 'any', routes: ALL },
    { value: '303', designation: '303 / 1.4305 / X8CrNiS18-9', routes: M },
    { value: '304', designation: '304 / 1.4301 / X5CrNi18-10', routes: MS },
    { value: '304L', designation: '304L / 1.4307 / X2CrNi18-9', routes: MS },
    { value: '316', designation: '316 / 1.4401 / X5CrNiMo17-12-2', routes: MS },
    { value: '316L', designation: '316L / 1.4404 / X2CrNiMo17-12-2', routes: MS },
    { value: '316Ti', designation: '316Ti / 1.4571 / X6CrNiMoTi17-12-2', routes: M },
  ],
  steel: [
    { value: 'any', routes: ALL },
    { value: 'dc01', designation: 'DC01 / 1.0330', note: NOTE_COLD_ROLLED, routes: S },
    { value: 'dx51d', designation: 'DX51D+Z / 1.0226', note: NOTE_GALVANISED, routes: S },
    { value: '1.0038', designation: 'S235JR / 1.0038', routes: MS },
    { value: '1.0577', designation: 'S355J2 / 1.0577', routes: MS },
    { value: 'C35', designation: 'C35 / 1.0501', routes: M },
    { value: '1.0511', designation: 'C40 / 1.0511', routes: M },
    { value: 'C45', designation: 'C45 / 1.0503', routes: M },
    { value: 'C45U', designation: 'C45U / 1.1730', routes: M },
    { value: '1.2379', designation: 'X153CrMoV12 / 1.2379', routes: M },
    { value: '1.2842', designation: '90MnCrV8 / 1.2842', routes: M },
    { value: '1.7131', designation: '16MnCr5 / 1.7131', routes: M },
    { value: '1.7139', designation: '16MnCrS5 / 1.7139', routes: M },
    { value: '1.7147', designation: '20MnCr5 / 1.7147', routes: M },
    { value: '1.7149', designation: '20MnCrS5 / 1.7149', routes: M },
    { value: '1.7218', designation: '25CrMo4 / 1.7218', routes: M },
    { value: '1.7225', designation: '42CrMo4 / 1.7225', routes: M },
    { value: '1.7227', designation: '42CrMoS4 / 1.7227', routes: M },
  ],
  copper: [
    { value: 'e-cu', designation: 'Cu-ETP / CW004A / 2.0065', routes: MS },
    { value: 'not-sure', routes: ALL },
  ],
  brass: [
    { value: 'ms58', designation: 'CuZn39Pb3 / CW614N / 2.0401', note: NOTE_FREE_CUTTING, routes: M },
    { value: 'cuzn37', designation: 'CuZn37 / CW508L / 2.0321', note: NOTE_SHEET, routes: S },
    { value: 'not-sure', routes: ALL },
  ],
  titanium: [
    { value: 'grade2', designation: 'Grade 2 / 3.7035', routes: M },
    { value: 'grade5', designation: 'Grade 5 / 3.7165 / Ti-6Al-4V', routes: M },
    { value: 'not-sure', routes: ALL },
  ],
  plastic: [
    { value: 'abs', designation: 'ABS', routes: MM },
    { value: 'pmma', designation: 'PMMA', note: NOTE_ACRYLIC, routes: MM },
    { value: 'pc', designation: 'PC', note: NOTE_POLYCARBONATE, routes: MM },
    { value: 'pa6', designation: 'PA 6', note: NOTE_NYLON6, routes: MM },
    { value: 'pp', designation: 'PP', note: NOTE_POLYPROPYLENE, routes: MM },
    { value: 'peek', designation: 'PEEK', routes: MM },
    { value: 'peek-gf', designation: 'PEEK GF30', note: NOTE_GLASS_FILLED, routes: MM },
    { value: 'ptfe', designation: 'PTFE', routes: M },
    { value: 'pe-uhmw', designation: 'PE-UHMW', routes: M },
    { value: 'not-sure', routes: ALL },
  ],
  pom: [
    { value: 'delrin', designation: 'POM-C / POM-H', note: NOTE_ACETAL, routes: MM },
    { value: 'not-sure', routes: ALL },
  ],
  '3dp-plastic': [
    { value: 'pa12', designation: 'PA 12 (SLS)', routes: P },
    { value: 'resin', routes: P },
    { value: 'not-sure', routes: ALL },
  ],
  '3dp-metal': [
    { value: 'not-sure', routes: ALL },
  ],
  'not-sure': [
    { value: 'not-sure', routes: ALL },
  ],
};

/** The listed grade a material note names ("EN AW-6082 T6", "1.4301"), by a whole designation; null when none fits. */
export function gradeFromText(text: string): { material: string; materialSubtype: string } | null {
  const words = (s: string): string => ` ${s.toUpperCase().replace(/\bAW(?=\d)/g, ' ').replace(/[^A-Z0-9.]+/g, ' ').trim()} `;
  const note = words(text);
  for (const [material, grades] of Object.entries(GRADES)) {
    if (material.startsWith('3dp-')) continue;
    const hit = grades.find((g) => g.designation?.split(' / ').some((d) => note.includes(words(d))));
    if (hit) return { material, materialSubtype: hit.value };
  }
  return null;
}

function routeOf(process: string): Route | null {
  switch (process) {
    case 'cnc-milling':
    case 'turning': return 'machining';
    case 'sheet-metal':
    case 'laser-cutting': return 'sheet';
    case 'injection-molding': return 'molding';
    case '3d-printing': return 'printing';
    default: return null; // not-sure or nothing chosen: every grade
  }
}

/** Material families offered for a process, "Not sure, recommend one" always last. */
export function materialsForProcess(process: string): string[] {
  let list: string[];
  switch (process) {
    case 'cnc-milling':
    case 'turning':
      list = ['aluminum', 'stainless-steel', 'steel', 'brass', 'copper', 'titanium', 'plastic', 'pom'];
      break;
    case 'sheet-metal':
    case 'laser-cutting':
      list = ['steel', 'stainless-steel', 'aluminum', 'copper', 'brass'];
      break;
    case '3d-printing':
      list = METAL_3D_PRINTING ? ['3dp-plastic', '3dp-metal'] : ['3dp-plastic'];
      break;
    case 'injection-molding':
      list = ['plastic', 'pom'];
      break;
    default:
      list = ['aluminum', 'stainless-steel', 'steel', 'brass', 'copper', 'titanium', 'plastic', 'pom', '3dp-plastic'];
  }
  return [...list, 'not-sure'];
}

/** Grade values of a family that suit the process. */
export function gradesFor(material: string, process: string): string[] {
  const route = routeOf(process);
  return (GRADES[material] ?? [])
    .filter((g) => route === null || g.routes.includes(route))
    .map((g) => g.value);
}

export function gradeLabel(t: Translate, material: string, grade: string): string {
  if (grade === 'not-sure') return t('mh_q_not_sure', 'Not sure, recommend one');
  if (grade === 'any') return t('mh_q_grade_any', 'Any suitable grade');
  if (grade === 'resin') return t('mh_q_grade_resin', 'Standard resin (SLA)');
  const g = (GRADES[material] ?? []).find((x) => x.value === grade);
  if (!g?.designation) return grade;
  return g.note ? `${g.designation} (${t(g.note[0], g.note[1])})` : g.designation;
}

/** True when the material (and grade) can stay after the process changed. */
export function materialFits(process: string, material: string, grade: string): boolean {
  if (!material) return true;
  if (!materialsForProcess(process).includes(material)) return false;
  return !grade || gradesFor(material, process).includes(grade);
}

// ---- finishes ----

const METALS = ['aluminum', 'stainless-steel', 'steel', 'copper', 'brass', 'titanium', '3dp-metal'];
const FINISH_MATERIALS: Record<string, string[] | 'all'> = {
  none: 'all',
  anodizing: ['aluminum', 'titanium'],
  'hard-anodizing': ['aluminum'],
  'powder-coating': ['aluminum', 'steel', 'stainless-steel'],
  'black-finishing': ['steel', 'stainless-steel'],
  passivating: ['stainless-steel', '3dp-metal'],
  'nickel-plating': ['steel', 'copper', 'brass', 'aluminum'],
  galvanizing: ['steel'],
  hardening: ['steel'],
  'quenching-tempering': ['steel'],
  'case-hardening': ['steel'],
  nitriding: ['steel', 'stainless-steel'],
  'laser-engraving': 'all',
  polishing: [...METALS, 'plastic', 'pom'],
  grinding: METALS,
  sandblasting: METALS,
  'glass-bead-blasting': [...METALS, '3dp-plastic'],
  other: 'all',
};

export const FINISH_VALUES = Object.keys(FINISH_MATERIALS);

export function finishesFor(material: string): string[] {
  return FINISH_VALUES.filter((f) => {
    const allowed = FINISH_MATERIALS[f];
    return allowed === 'all' || !material || material === 'not-sure' || allowed.includes(material);
  });
}

export function finishLabel(t: Translate, value: string): string {
  switch (value) {
    case '':
    case 'none': return t('mh_q_fin_none', 'No finish');
    case 'anodizing': return t('mh_q_fin_anodizing', 'Anodised');
    case 'hard-anodizing': return t('mh_q_fin_hard_anodizing', 'Hard anodised');
    case 'powder-coating': return t('mh_q_fin_powder', 'Powder coated');
    case 'black-finishing': return t('mh_q_fin_black', 'Black oxide');
    case 'passivating': return t('mh_q_fin_passivating', 'Passivated');
    case 'nickel-plating': return t('mh_q_fin_nickel', 'Nickel plated');
    case 'galvanizing': return t('mh_q_fin_zinc', 'Zinc plated');
    case 'hardening': return t('mh_q_fin_hardening', 'Hardened');
    case 'quenching-tempering': return t('mh_q_fin_qt', 'Quenched and tempered');
    case 'case-hardening': return t('mh_q_fin_case', 'Case hardened');
    case 'nitriding': return t('mh_q_fin_nitriding', 'Nitrided');
    case 'laser-engraving': return t('mh_q_fin_engraving', 'Laser engraved');
    case 'polishing': return t('mh_q_fin_polishing', 'Polished');
    case 'grinding': return t('mh_q_fin_grinding', 'Ground');
    case 'sandblasting': return t('mh_q_fin_sandblasting', 'Sandblasted');
    case 'glass-bead-blasting': return t('mh_q_fin_bead', 'Bead blasted');
    case 'other': return t('mh_q_fin_other', 'Other finish (describe it)');
    default: return value;
  }
}

// ---- tolerance, roughness, documentation, speed ----

export const DEFAULT_TOLERANCE = 'iso2768-m';
export const TOLERANCE_VALUES = ['iso2768-m', 'iso2768-f', 'iso286-8', 'iso286-7', 'iso286-6', 'drawing'];

export function toleranceLabel(t: Translate, value: string): string {
  switch (value) {
    case 'iso2768-m': return t('mh_q_tol_m', 'Standard, ISO 2768-m');
    case 'iso2768-f': return t('mh_q_tol_f', 'Fine, ISO 2768-f');
    case 'iso286-8': return t('mh_q_tol_it8', 'ISO 286, IT8 on marked features');
    case 'iso286-7': return t('mh_q_tol_it7', 'ISO 286, IT7 on marked features');
    case 'iso286-6': return t('mh_q_tol_it6', 'ISO 286, IT6 on marked features');
    case 'drawing': return t('mh_q_tol_drawing', 'As on my drawing');
    case '': return t('mh_q_not_specified', 'Not specified');
    default: return value;
  }
}

export const ROUGHNESS_VALUES = ['', 'standard', '1.6', '0.8', '0.4'];

export function roughnessLabel(t: Translate, value: string): string {
  switch (value) {
    case '': return t('mh_q_not_specified', 'Not specified');
    case 'standard': return t('mh_q_rough_standard', 'Standard, Ra 3.2 µm');
    default: return `Ra ${value} µm`;
  }
}

export const DOCUMENTATION_VALUES = ['none', 'basic', 'detailed'];

export function documentationLabel(t: Translate, value: string): string {
  switch (value) {
    case 'basic': return t('mh_q_doc_basic', 'Basic');
    case 'detailed': return t('mh_q_doc_detailed', 'Detailed');
    default: return t('mh_q_doc_none', 'None');
  }
}

export const SPEED_VALUES = ['standard', 'express', 'urgent'] as const;

export function speedLabel(t: Translate, value: string): string {
  switch (value) {
    case 'express': return t('mh_q_speed_express', 'Express');
    case 'urgent': return t('mh_q_speed_urgent', 'Urgent');
    case 'standard': return t('mh_q_speed_standard', 'Standard');
    default: return t('mh_q_not_specified', 'Not specified');
  }
}

export function speedHint(t: Translate, value: string): string {
  switch (value) {
    case 'express': return t('mh_q_speed_express_hint', 'Faster production, priced higher');
    case 'urgent': return t('mh_q_speed_urgent_hint', 'The fastest slot we can offer, priced highest');
    default: return t('mh_q_speed_standard_hint', 'The best price for your parts');
  }
}

// ---- parts ----

export function emptyPart(name: string, fields: Partial<PartDetails> = {}): PartDetails {
  return {
    name,
    quantity: 1,
    multiplier: 1,
    files: [],
    process: '',
    material: '',
    materialSubtype: '',
    surfaceTreatment: 'none',
    surfaceRoughness: '',
    documentation: 'none',
    comments: '',
    userModifiedName: false,
    tolerance: DEFAULT_TOLERANCE,
    surfaceTreatmentOther: '',
    thickness: '',
    needsBending: fields?.process === 'sheet-metal',
    ...fields,
  };
}

/** "Part 1", "Part 2", ... for every part the visitor has not named; the form has no name field but requires a name. */
export function renumberParts(t: Translate, parts: PartDetails[]): PartDetails[] {
  return parts.map((p, i) => (p.userModifiedName ? p : { ...p, name: `${t('quote_form_part', 'Part')} ${i + 1}` }));
}

/** Bytes as "31 KB" / "2.4 MB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function fileKind(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return ext.toUpperCase();
}

/** The 3D formats the browser preview can open (STEP, STL, OBJ); everything else is stored without a preview. */
export function hasPreview(name: string): boolean {
  return /\.(stl|step|stp|obj)$/i.test(name);
}

/** Field id for a Formik path: parts[0].material -> q-parts-0-material. */
export function fieldId(path: string): string {
  return `q-${path.replace(/[[\].]+/g, '-').replace(/-+$/, '')}`;
}

// ---- local draft (values only, never files) ----

export const DRAFT_VERSION = 1;
export const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface QuoteDraft {
  v: number;
  savedAt: number;
  values: FormValues;
}

/** The values as stored in localStorage: files replaced by their names, consent and captcha never kept. */
export function serializeDraft(values: FormValues, now: number): string {
  const parts = values.parts.map((p) => {
    const names = [...(p.draftFileNames ?? []), ...(p.files ?? []).map((f) => f.name)];
    return { ...p, files: [], draftFileNames: Array.from(new Set(names)) };
  });
  const draft: QuoteDraft = { v: DRAFT_VERSION, savedAt: now, values: { ...values, parts, termsAccepted: false, marketingOptIn: undefined, captchaToken: '' } };
  return JSON.stringify(draft);
}

/**
 * A stored draft merged onto the defaults, or null when there is none, it is too old or it cannot be read.
 * It keeps its country. The exception are drafts saved until 29 Dec 2026 with the mark `countryAsked`: the form had filled
 * in a country from the network address there and nobody can tell it from a chosen one, so it is asked for again. Such
 * drafts are gone 30 days later (DRAFT_MAX_AGE_MS); the exception can go then.
 */
export function parseDraft(raw: string | null, defaults: FormValues, now: number): FormValues | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<QuoteDraft>;
    if (d.v !== DRAFT_VERSION || typeof d.savedAt !== 'number' || now - d.savedAt > DRAFT_MAX_AGE_MS) return null;
    const { countryAsked, ...v } = (d.values ?? {}) as Partial<FormValues> & { countryAsked?: unknown };
    if (!Array.isArray(v.parts)) return null;
    const parts = v.parts.slice(0, 50).map((p, i) => ({ ...emptyPart(`Part ${i + 1}`), ...p, files: [] as File[] }));
    return {
      ...defaults,
      ...v,
      address: { ...defaults.address, ...(v.address ?? {}), ...(countryAsked ? { country: defaults.address.country } : {}) },
      contact: { ...defaults.contact, ...(v.contact ?? {}) },
      delivery: { ...defaults.delivery, ...(v.delivery ?? {}) },
      parts,
      termsAccepted: false,
      marketingOptIn: undefined,
      captchaToken: '',
    };
  } catch {
    return null;
  }
}

/** True when the visitor has entered something worth keeping. */
export function draftHasContent(values: FormValues): boolean {
  return values.parts.length > 0
    || !!values.contact.email || !!values.contact.firstName || !!values.contact.lastName || !!values.companyName
    || !!values.generalNotes;
}
