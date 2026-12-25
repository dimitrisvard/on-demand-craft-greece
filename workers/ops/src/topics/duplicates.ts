// Does a title say what the website already covers? (roadmap WP 7.1) By rule on the words of titles and slugs; the search
// index is asked as well when it is on (propose.ts).
//
// Rules
//   - Words are compared by their stem, in one spelling (aluminum = aluminium), without words every title has.
//   - The same subject: nearly all words of the shorter title are in the other one, or most words of both are the same.
//   - In doubt it is a duplicate: a missed topic costs nothing, a second article on one subject costs both their place.

import { topicWords } from '../content/generate-prompt';

const SAME: Readonly<Record<string, string>> = { aluminum: 'aluminium', fibre: 'fiber', centre: 'center', mould: 'mold', molding: 'mold', moulding: 'mold', molded: 'mold', colour: 'color', grey: 'gray', weld: 'weld', tolerancing: 'tolerance', machined: 'machin', machine: 'machin', bent: 'bend', cut: 'cut', cutting: 'cut', anodised: 'anodiz', anodising: 'anodiz' };
const EVERYWHERE = new Set(['guide', 'complete', 'understanding', 'explained', 'practice', 'best', 'tip', 'rule', 'everything', 'need', 'know', 'using', 'use', 'versu', 'right', 'choose', 'choosing', 'select', 'selection', 'comparison', 'compare', 'does', 'can', 'are', 'its', 'manufactur', 'calculator', 'microns', 'hub']);

export function stem(w: string): string {
  if (SAME[w]) return SAME[w];
  const s = w.length > 4 ? w.replace(/(?:ies)$/, 'y').replace(/(?<!s)s$/, '') : w;
  if (SAME[s]) return SAME[s];
  return s.length > 6 ? s.replace(/(?:ing|ed)$/, '') : s;
}

export const subjectOf = (title: string): Set<string> => new Set([...topicWords(title)].map(stem).filter((w) => !EVERYWHERE.has(w)));

/** 0 to 1: how much two subjects overlap (shared words of all words). */
export function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>): { jaccard: number; contained: number; shared: number } {
  const shared = [...a].filter((w) => b.has(w)).length;
  const smaller = Math.min(a.size, b.size);
  return { shared, jaccard: shared / Math.max(1, a.size + b.size - shared), contained: smaller === 0 ? 0 : shared / smaller };
}

export function sameSubject(a: string, b: string): boolean {
  const [x, y] = [subjectOf(a), subjectOf(b)];
  if (x.size === 0 || y.size === 0) return a.trim().toLowerCase() === b.trim().toLowerCase();
  const o = overlap(x, y);
  return o.jaccard >= 0.6 || (o.contained >= 0.8 && (o.shared >= 3 || (o.shared === 2 && Math.max(x.size, y.size) <= 4)));
}

/** The first existing title of the same subject, or null. */
export const duplicateOf = (title: string, existing: Iterable<string>): string | null => {
  for (const e of existing) if (sameSubject(title, e)) return e;
  return null;
};
