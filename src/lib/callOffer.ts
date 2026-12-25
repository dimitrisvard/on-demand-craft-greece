// What the call button offers (roadmap WP 5.2), from <meta name="mh-call"> that microns-site puts into the page while the
// flag site.call_button is on (workers/site/src/call-offer.ts). No request: without the tag nothing is shown, and a page
// answered before the flag was switched keeps what it said until the next full load.
import type { CallOffer } from '../../workers/shared/src/business/call-button';

let read: CallOffer | null | undefined;

/** Null for anything that does not have the expected shape. */
export function parseCallOffer(text: string | null | undefined): CallOffer | null {
  if (!text) return null;
  try {
    const o = JSON.parse(text) as Partial<CallOffer> | null;
    if (!o || typeof o.number !== 'string' || !/^\+[1-9]\d{6,14}$/.test(o.number) || typeof o.display !== 'string') return null;
    if (o.answers !== 'person' && o.answers !== 'assistant') return null;
    return { number: o.number, display: o.display, answers: o.answers, browser: o.browser === true };
  } catch {
    return null;
  }
}

export function callOfferOfPage(): CallOffer | null {
  if (typeof document === 'undefined') return null;
  if (read === undefined) read = parseCallOffer(document.querySelector('meta[name="mh-call"]')?.getAttribute('content'));
  return read;
}

/** Tests only. */
export function resetCallOffer(): void {
  read = undefined;
}
