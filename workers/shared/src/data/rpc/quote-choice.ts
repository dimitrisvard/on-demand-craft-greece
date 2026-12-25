// The choices of a sent quote as the RPCs read them (roadmap WP 2.4; rules in business/quote-options.ts): which options
// are on offer for a request, whether a choice is one of them, and what of it a customer may see.
//
// Rules
//   - Everything is read from the stored, approved pricing of the latest quote that was sent. A caller gives line numbers,
//     quantities and speeds only; a body with any other field is refused.
//   - No options are on offer when the quote has none, or when staff changed the request's quantities, prices or shipping by
//     hand after the quote went out: then the request is accepted as it stands, as before this package.

import {
  carriesOffer,
  choiceDeliveryDate,
  hasChoices,
  isQuoteChoice,
  isSameChoice,
  lineOffer,
  offerMinimum,
  pricedChoice,
  quoteSums,
  requestedLines,
  type OfferLine,
  type OptionPricing,
  type QuoteChoice,
  type StoredChoice,
} from '../../business/quote-options';
import type { SqlValue } from '../types';
import type { RpcContext } from './registry';
import { isObject, raise, runOne } from './util';

export interface OfferOptions {
  lines: OfferLine[];
  min_order_value: number | null;
  shipping: number;
}

export interface SentOffer {
  row: Record<string, SqlValue>;
  options: OfferOptions | null;
  choice: StoredChoice | null;
}

function json(v: unknown): unknown {
  if (typeof v !== 'string') return v ?? null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

/** The latest quote of the request that was e-mailed, or null. */
export async function loadOffer(rc: RpcContext, rfqId: string, partsDetails: unknown, shipping: unknown): Promise<SentOffer | null> {
  const row = (await runOne(rc.driver, {
    sql: 'SELECT "id", "quote_version", "created_at", "offer_date", "sent_at", "quote_pdf_r2_key", "pricing", "choice" FROM "quote_workflows"'
      + ' WHERE "rfq_id" = ? AND "sent_at" IS NOT NULL AND "status" <> \'cancelled\' ORDER BY "quote_version" DESC, "created_at" DESC LIMIT 1',
    params: [rfqId],
  })).rows[0];
  if (!row) return null;
  const stored = json(row.pricing);
  const pricing: OptionPricing | null = isObject(stored) && Array.isArray(stored.lines) ? (stored as OptionPricing) : null;
  const parts = json(partsDetails);
  const open = pricing !== null && hasChoices(pricing) && Array.isArray(parts) && carriesOffer(pricing, parts.filter(isObject), shipping);
  const choice = json(row.choice);
  return {
    row,
    options: open ? { lines: (pricing.lines ?? []).map(lineOffer), min_order_value: pricing.basis?.min_order_value ?? null, shipping: pricing.shipping ?? 0 } : null,
    choice: isObject(choice) ? (choice as unknown as StoredChoice) : null,
  };
}

/** What the portal shows of the options. */
export function publicOptions(o: OfferOptions): Record<string, unknown> {
  return { lines: o.lines, min_order_value: offerMinimum(o.lines, o.min_order_value), shipping: o.shipping };
}

/** What the portal shows of an accepted choice. */
export function publicChoice(c: StoredChoice): Record<string, unknown> {
  return { lines: c.lines, subtotal: c.subtotal, min_order_surcharge: c.min_order_surcharge, shipping: c.shipping, total_net: c.total_net, delivery_date: c.delivery_date };
}

/** The p_choice argument, null when it was not given. Anything that was given and is not a choice is refused: it must never
 *  become an order for the requested quantities. */
export function choiceArg(v: unknown): QuoteChoice | null {
  if (v === undefined || v === null) return null;
  const x = json(v);
  if (!isQuoteChoice(x)) raise('This choice is not valid.');
  return x;
}

export const OTHER_CHOICE = 'This quote is already accepted with another choice.';
export const OFFER_CHANGED = 'This quote has changed. Please reload the page.';

/** Refuses a choice that is not the one the request was ordered with. An order without a stored choice (not written by
 *  writeOrderFromRfq) stands for the requested quantities with standard delivery. */
export function sameChoiceOrRaise(offer: SentOffer | null, choice: QuoteChoice | null): void {
  if (!choice) return;
  const ordered = offer?.choice?.lines ?? (offer?.options ? requestedLines(offer.options.lines) : null);
  if (!ordered) raise(OFFER_CHANGED);
  if (!isSameChoice(ordered, choice.lines)) raise(OTHER_CHOICE);
}

/** The stored form of what is ordered, at the approved prices; null for a quote without options. */
export function storedChoice(offer: SentOffer | null, choice: QuoteChoice | null, by: StoredChoice['by'], now: Date): StoredChoice | null {
  if (!offer?.options) {
    if (choice) raise(OFFER_CHANGED);
    return null;
  }
  if (choice && choice.quote_version !== Number(offer.row.quote_version)) raise(OFFER_CHANGED);
  const lines = pricedChoice(offer.options.lines, choice?.lines ?? requestedLines(offer.options.lines));
  if (!lines) raise('This choice is not part of the quote.');
  return {
    v: 1,
    by,
    picked: choice !== null,
    at: now.toISOString(),
    lines,
    ...quoteSums(lines.map((l) => l.line_total), offer.options.min_order_value, offer.options.shipping),
    shipping: offer.options.shipping,
    delivery_date: choiceDeliveryDate(lines, now),
  };
}
