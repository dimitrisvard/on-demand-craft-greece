// The non-disclosure agreement accepted in this visit (roadmap WP 2.5): in memory only, so a page load ends it and
// nothing new is kept in the browser. Set by NdaBox, read by the quote form when it sends a request.
export interface VisitNda {
  id: string;
  version: string;
  email: string;
}

let visit: VisitNda | null = null;

export const acceptedNda = (): VisitNda | null => visit;

export function setAcceptedNda(a: VisitNda | null): void {
  visit = a;
}
