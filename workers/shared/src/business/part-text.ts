// How a part's process and material read in one line: mails, customer portal, shared quote, order copy. Pure.
//
// Rules
//   - The material family is written only when the grade does not name it: "Aluminium 5754", not "Aluminum Aluminium 5754".
//   - A grade that is only "Not sure" stands in brackets after its family; alone when the family is "Not sure" as well.
//   - The same words are never written twice in one line.
//   - People read one spelling, "Aluminium" (browser test of 29 December 2026: the form said "Aluminium", the dashboard and the
//     PDF "aluminum"). Stored rows and codes keep what they have; the spelling is set where a text is shown. The customer's
//     own notes are never respelled, only the material line of a description.

/** "Aluminum" as people here write it, with the case it came in; every other word stays. */
export const britishMetal = (v: string): string => v.replace(/(alumin)(um)(?=s?(?![a-z]))/gi, (_, a: string, b: string) => `${a}${b === 'UM' ? 'I' : 'i'}${b}`);

/** One spelling for a comparison: no case, accents, spaces or punctuation; "aluminum" = "aluminium". */
const same = (v: string): string => britishMetal(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^titan(?=\s)/, 'titanium').replace(/[^\p{L}\p{N}]+/gu, '');

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Family and grade as one text; '' when neither is given. `gradeCode` = the stored code of the grade, when known. */
export function materialText(family: unknown, grade: unknown, gradeCode?: unknown): string {
  const f = britishMetal(str(family));
  const g = britishMetal(str(grade));
  if (!f || !g) return f || g;
  if (same(g).includes(same(f))) return g;
  return str(gradeCode) === 'not-sure' || /^not sure/i.test(g) ? `${f} (${g})` : `${f} ${g}`;
}

/** The texts that say something, each once. */
export function onceEach(values: ReadonlyArray<string | null | undefined>): string[] {
  const seen = new Set<string>();
  return values.flatMap((v) => {
    const t = str(v);
    if (!t || seen.has(same(t))) return [];
    seen.add(same(t));
    return [t];
  });
}

/** Material of a stored part (parts_details[].original_values), null when none is given. */
export function materialOfValues(ov: Readonly<Record<string, unknown>>): string | null {
  return materialText(str(ov.materialLabel) || ov.material, str(ov.materialSubtypeLabel) || ov.materialSubtype, ov.materialSubtype) || null;
}

/** Stored part description as people read it: the material line in our spelling, every other line as it was written. */
export function shownDescription(description: unknown): string {
  if (typeof description !== 'string') return '';
  return description.split('\n').map((l) => (/^\s*material\s*:/i.test(l) ? britishMetal(l) : l)).join('\n');
}
