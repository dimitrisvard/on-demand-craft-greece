// The files a visitor sent from the Fusion add-in (roadmap WP 10.6). /{lang}/addin-handover (workers/site/src/addin-page.ts)
// has put "token.key" into history.state of this tab; AddinPrefill fetches the files with it and adds them to the form.
//
// Rules
//   - The pair is only in memory and in the state of this entry of the tab: not in an address, a cookie or the browser's
//     storage. A reload finds it again; the server gives the files to this key as often as it asks, and to nobody else.
//   - Files that were fetched stay in memory, so another language or "Start over" does not ask again. Files the visitor
//     took out stay out.
//   - After the request is sent the pair is gone from both places.
import { ADDIN_STATE, HANDOVER_PAIR_RE } from '../../../workers/shared/src/business/addin-handover';

interface AddinVisit {
  pair: string;
  files: File[];
  /** The files are in the form, or the visitor took them out. */
  added: boolean;
}
let visit: AddinVisit | null = null;

function pairInState(): string | null {
  const v: unknown = typeof window === 'undefined' ? null : (window.history.state as Record<string, unknown> | null)?.[ADDIN_STATE];
  return typeof v === 'string' && HANDOVER_PAIR_RE.test(v) ? v : null;
}

/** The visit whose files are not in the form yet, or null: then nothing of the add-in is loaded or shown. */
export function addinVisit(): AddinVisit | null {
  const pair = pairInState();
  if (pair && visit?.pair !== pair) visit = { pair, files: [], added: false };
  return visit && !visit.added ? visit : null;
}

/** The form is built again and has lost its files; the ones that were still in it are added once more. */
export function offerAddinAgain(files: readonly File[]): void {
  if (visit?.files.some((f) => files.includes(f))) visit.added = false;
}

export const addinPairFor = (files: readonly File[]): string | null => (visit?.files.some((f) => files.includes(f)) ? visit.pair : null);

export function dropAddin(): void {
  visit = null;
  if (!pairInState()) return;
  const { [ADDIN_STATE]: _, ...rest } = window.history.state as Record<string, unknown>;
  window.history.replaceState(rest, '');
}
