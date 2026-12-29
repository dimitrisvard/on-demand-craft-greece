// The specification of a request's part as staff edit it: process, material, grade, thickness, finish, tolerance. Pure.
//
// Rules
//   - Codes are the quote form's, because pricing, the flat pattern and the customer portal read them. Words that are not
//     on a list (a request by e-mail, a grade typed in) are kept as they are.
//   - Only what was changed is written: the code and label in original_values and the matching "Label: value" line of the
//     description, which the offer PDF prints.
//   - A part typed in by staff has no original_values and gets none (they mean "sent with the form", attribution.ts); its
//     description holds the specification.
//   - The customer's own words for the confirmation (original_values.shown) go once process or material change.
import { materialOptions, surfaceTreatmentOptions, toleranceOptions } from '@/components/quote-form/constants/materialOptions';
import { britishMetal, materialText } from '../../../workers/shared/src/business/part-text';

export interface PartSpec { process: string; material: string; grade: string; thickness: string; finish: string; tolerance: string }
export interface SpecPart { description?: string | null; original_values?: Record<string, unknown> | null }
export interface Option { value: string; label: string }

export const PROCESS_OPTIONS: readonly Option[] = [
  { value: 'cnc-milling', label: 'CNC Milling' },
  { value: 'turning', label: 'Turning' },
  { value: 'laser-cutting', label: 'Laser Cutting' },
  { value: 'sheet-metal', label: 'Sheet Metal' },
  { value: '3d-printing', label: '3D Printing' },
  { value: 'injection-molding', label: 'Injection Molding' },
  { value: 'not-sure', label: 'Not sure, recommend one' },
];
export const MATERIAL_OPTIONS: readonly Option[] = materialOptions;
export const FINISH_OPTIONS: readonly Option[] = [{ value: 'none', label: 'No finish' }, ...surfaceTreatmentOptions.filter((o) => o.value !== 'other')];
export const TOLERANCE_OPTIONS: readonly Option[] = toleranceOptions;
export const gradeOptions = (material: string): readonly Option[] => materialOptions.find((m) => m.value === material)?.subtypes ?? [];

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
/** The code of a stored code or label. Labels stored before 29 December 2026 say "Aluminum"; both spellings are the same label. */
const codeOf = (options: readonly Option[], v: string): string => {
  const said = britishMetal(v).toLowerCase();
  return options.find((o) => o.value === v || britishMetal(o.label).toLowerCase() === said)?.value ?? v;
};
const labelOf = (options: readonly Option[], v: string): string => options.find((o) => o.value === v)?.label ?? v;

/** The description line of each field: the label we write, and every label it is found under. */
const LINES = {
  process: ['Process', 'Manufacturing Process'],
  material: ['Material'],
  finish: ['Surface Treatment', 'Treatment', 'Finishing'],
  tolerance: ['Tolerance', 'Tolerances'],
  thickness: ['Thickness'],
} as const;
type LineKey = keyof typeof LINES;
const lineKey = (line: string): LineKey | null => {
  const label = line.slice(0, Math.max(line.indexOf(':'), 0)).trim().toLowerCase();
  return label ? (Object.keys(LINES) as LineKey[]).find((k) => LINES[k].some((l) => l.toLowerCase() === label)) ?? null : null;
};

/** The specification of a stored part: from original_values, else from its description. */
export function specOfPart(part: SpecPart): PartSpec {
  const ov = part.original_values;
  if (ov) {
    const pick = (code: string, options: readonly Option[]): string => codeOf(options, text(ov[code]) || text(ov[`${code}Label`]));
    const material = pick('material', MATERIAL_OPTIONS);
    const finish = text(ov.surfaceTreatment) === 'other' ? text(ov.surfaceTreatmentLabel).replace(/^Other - /, '') : pick('surfaceTreatment', FINISH_OPTIONS);
    return {
      process: pick('process', PROCESS_OPTIONS), material, grade: pick('materialSubtype', gradeOptions(material)),
      thickness: text(ov.thickness), finish: finish || 'none', tolerance: pick('tolerance', TOLERANCE_OPTIONS),
    };
  }
  const said: Partial<Record<LineKey, string>> = {};
  for (const line of text(part.description).split('\n')) {
    const key = lineKey(line);
    if (key && said[key] === undefined) said[key] = line.slice(line.indexOf(':') + 1).trim();
  }
  return {
    process: codeOf(PROCESS_OPTIONS, said.process ?? ''), material: codeOf(MATERIAL_OPTIONS, said.material ?? ''), grade: '',
    thickness: (said.thickness ?? '').replace(/\s*mm$/i, ''), finish: codeOf(FINISH_OPTIONS, said.finish ?? '') || 'none', tolerance: codeOf(TOLERANCE_OPTIONS, said.tolerance ?? ''),
  };
}

/** The description with these lines set ('' removes one); a line that was not there goes before the comments. */
function withLines(description: string, set: Partial<Record<LineKey, string>>): string {
  const left = new Map(Object.entries(set) as Array<[LineKey, string]>);
  const lines = description.split('\n').flatMap((line) => {
    const key = lineKey(line);
    if (!key || set[key] === undefined) return [line];
    const value = left.get(key);
    left.delete(key);
    return value ? [`${line.slice(0, line.indexOf(':'))}: ${value}`] : [];
  });
  const added = [...left].flatMap(([key, value]) => (value ? [`${LINES[key][0]}: ${value}`] : []));
  if (added.length === 0) return lines.join('\n');
  const notes = lines.findIndex((l) => /^\s*(comments|notes)\s*:/i.test(l));
  if (notes < 0) return [...(description.trim() ? lines : []), ...added].join('\n');
  return [...lines.slice(0, notes), ...added, ...lines.slice(notes)].join('\n');
}

/** What an edit from `before` to `after` changes in the part; the description is the one in the dialog. */
export function applySpec(part: SpecPart, before: PartSpec, after: PartSpec): { description: string; original_values?: Record<string, unknown> } {
  const clean: PartSpec = { ...after, thickness: after.thickness.replace(',', '.').replace(/\s*mm\s*$/i, '').trim(), grade: codeOf(gradeOptions(after.material), after.grade.trim()) };
  const changed = (...keys: Array<keyof PartSpec>): boolean => keys.some((k) => before[k] !== clean[k]);
  const family = labelOf(MATERIAL_OPTIONS, clean.material);
  const grade = labelOf(gradeOptions(clean.material), clean.grade);
  const finish = clean.finish === 'none' ? '' : labelOf(FINISH_OPTIONS, clean.finish);
  const process = labelOf(PROCESS_OPTIONS, clean.process);
  const tolerance = labelOf(TOLERANCE_OPTIONS, clean.tolerance);
  const description = withLines(part.description ?? '', {
    ...(changed('process') ? { process } : {}),
    ...(changed('material', 'grade') ? { material: materialText(family, grade, clean.grade) } : {}),
    ...(changed('finish') ? { finish } : {}),
    ...(changed('tolerance') ? { tolerance } : {}),
    ...(changed('thickness') ? { thickness: clean.thickness ? `${clean.thickness} mm` : '' } : {}),
  });
  if (!part.original_values) return { description };
  const { shown, ...ov } = part.original_values;
  return {
    description,
    original_values: {
      ...ov,
      ...(shown !== undefined && !changed('process', 'material', 'grade') ? { shown } : {}),
      ...(changed('process') ? { process: clean.process, processLabel: process } : {}),
      ...(changed('material', 'grade') ? { material: clean.material, materialLabel: family, materialSubtype: clean.grade, materialSubtypeLabel: grade } : {}),
      ...(changed('finish') ? { surfaceTreatment: clean.finish, surfaceTreatmentLabel: finish } : {}),
      ...(changed('tolerance') ? { tolerance: clean.tolerance, toleranceLabel: tolerance } : {}),
      ...(changed('thickness') ? { thickness: clean.thickness } : {}),
    },
  };
}
