// The non-disclosure agreement accepted in this visit (roadmap WP 2.5): in memory only, so a page load ends it and
// nothing new is kept in the browser. Set by NdaBox, read by the quote form when it sends a request.
// Also the ids of acceptances that were tried: the answer can get lost after the server stored one, so the same entries
// keep their id for the whole visit, also when the dialog or the form was closed in between.
export interface VisitNda {
  id: string;
  version: string;
  email: string;
}

let visit: VisitNda | null = null;
const attempts = new Map<string, string>();

export const acceptedNda = (): VisitNda | null => visit;

export function setAcceptedNda(a: VisitNda | null): void {
  visit = a;
  attempts.clear();
}

/** The id for one set of entries: a new one the first time, then the same. */
export function attemptId(entries: string): string {
  const id = attempts.get(entries) ?? crypto.randomUUID();
  attempts.set(entries, id);
  return id;
}

/** The server refused these entries for good (409): the next try is a new acceptance. */
export function forgetAttempt(entries: string): void {
  attempts.delete(entries);
}
