// What the page and the PDF show for a result (roadmap WP 10.1). Pure. The page knows a point only by its code; the
// sentence is ours. Read values have passed the fixed shapes of drawing-check-rules.ts and are printed as plain text.
import type { CheckResult, PointState } from '../../workers/shared/src/business/drawing-check';
import type { Lang } from '../types';
import { drawingCheckPath } from './slugs';
import type { DrawingCheckText, PointCode } from './types';

/** The entry of the check in the list of all calculators. */
export const drawingCheckLink = (lang: Lang, t: DrawingCheckText) => ({ id: 'drawing-check' as const, name: t.ui.nav, lead: t.ui.lead, href: drawingCheckPath(lang) });

export interface ShownPoint {
  code: PointCode;
  label: string;
  text: string;
  /** "Please check" for a point that was read with low confidence. */
  note: string | null;
}
export interface ShownValue {
  id: string;
  label: string;
  value: string;
  note: string | null;
}
export interface ShownResult {
  read: ShownValue[];
  missing: ShownPoint[];
  price: ShownPoint[];
}

/** Values that are measures: they get the decimal sign of the page (comma, except in English). Names keep theirs: M1.6, 1.4301, ISO 2768-m. */
const MEASURE = /^(?:±|(?:Ra|Rz|Rmax|Rt) \d|\d+(?:[.,]\d+)?:\d)/;
const localNumber = (text: string, lang: string): string => (MEASURE.test(text) ? text.replace(/(\d)[.,](?=\d)/g, `$1${lang === 'en' ? '.' : ','}`) : text);

export function shownResult(r: CheckResult, t: DrawingCheckText, lang: string): ShownResult {
  const note = (state: PointState): string | null => (state === 'sure' ? null : t.ui.pleaseCheck);
  const points = (list: ReadonlyArray<{ code: PointCode; state: PointState }>): ShownPoint[] =>
    list.filter((p) => t.points[p.code]).map((p) => ({ code: p.code, label: t.labels[p.code], text: t.points[p.code], note: note(p.state) }));
  return {
    read: r.read.filter((v) => t.labels[v.id]).map((v) => ({ id: v.id, label: t.labels[v.id], value: (v.text === undefined ? undefined : localNumber(v.text, lang)) ?? (t.words as Readonly<Record<string, string>>)[v.code ?? ''] ?? '', note: note(v.state) })).filter((v) => v.value !== ''),
    missing: points(r.missing),
    price: points(r.price),
  };
}
