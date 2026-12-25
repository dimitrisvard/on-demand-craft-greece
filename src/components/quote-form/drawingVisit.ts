// The drawing a visitor takes from the free drawing check to the quote form (roadmap WP 10.1): in memory only, so a page
// load ends it. Set by src/pages/DrawingCheckPage.tsx, put into the form once by DrawingPrefill (again after "Start over"); the token goes with
// the request while that file is still part of it.
import type { CheckPrefill } from '../../../workers/shared/src/business/drawing-check';

export interface CheckedDrawing {
  file: File;
  /** null: there is no result (limit reached); the form then gets the file only. */
  check: { token: string; prefill: CheckPrefill; comment: string } | null;
}

let visit: CheckedDrawing | null = null;
let added = false;

export function setCheckedDrawing(d: CheckedDrawing): void {
  visit = d;
  added = false;
}
export function dropCheckedDrawing(): void {
  visit = null;
}

/** A drawing that is not in the form yet. */
export const checkedDrawing = (): CheckedDrawing | null => (added ? null : visit);

/** The same, for the one place that adds it. */
export function takeCheckedDrawing(): CheckedDrawing | null {
  const d = checkedDrawing();
  added = true;
  return d;
}

/** The form starts again and loses its files: a drawing that was in it is added once more. One the visitor took out stays out. */
export function offerDrawingAgain(files: readonly File[]): void {
  if (visit && files.includes(visit.file)) added = false;
}

export const checkTokenFor = (files: readonly File[]): string | null => (visit?.check && files.includes(visit.file) ? visit.check.token : null);
