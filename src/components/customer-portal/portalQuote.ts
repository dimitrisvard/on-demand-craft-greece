// Customer portal rules in one place (rebuild Phase 5, portal clean-up): the plain-word status of a request, whether
// it can be accepted, the VAT line and money formatting. Pure functions; the pages only render what these answer.
//
// Status words (one mapping, every page): Received, Being reviewed, Quote ready, Accepted, Declined, Expired.
//   rfqs.status   price > 0   offer validity      plain word
//   draft         any         any                 Received        (created by the quote form, or a copy)
//   received      any         any                 Being reviewed  (staff marked it as under review)
//   sent          no          any                 Being reviewed  (no price yet: nothing to accept)
//   sent          yes         passed              Expired
//   sent          yes         open or unknown     Quote ready
//   approved      any         any                 Accepted
//   rejected      any         any                 Declined
//   anything else                                 Received
// "Accept" is offered only for Quote ready: a price above zero and not expired. The server decides again
// (quote_accept): quoted status, price above zero, owner of the request.
//
// VAT (read only what exists, no invented rates):
//   country Greece                                    VAT 24% of (parts + delivery), the Greek standard rate
//   other EU member state and a VAT ID on the request reverse charge, no VAT on the quote
//   anything else                                     "VAT calculated on the invoice" (no amount); no settings row
//                                                     defines another rule today
//
// Quotes with choices (roadmap WP 2.4): the options and their prices come from the server (my_quote_offer). What is picked is
// shown as the request would look after the acceptance (withPicks), so parts, totals and VAT have one calculation, with the
// sums and the rounding of workers/shared/src/business/quote-options.ts. Only quantities and speeds are sent back.

import { docOfPart, isAddedPart, type QualityDoc } from '../../../workers/shared/src/business/quality-docs';
import { partsWithChoice, pricedChoice, quoteSums, requestedLines, roundMoney, surchargePartOf, type ChosenLine, type OfferLine, type QuoteChoice, type QuoteSpeed } from '../../../workers/shared/src/business/quote-options';

export type PortalStatus = 'received' | 'reviewing' | 'quote_ready' | 'accepted' | 'declined' | 'expired';
export type StatusTone = 'ok' | 'warning' | 'problem' | 'info' | 'neutral';

export interface PortalPart {
  id?: string;
  product_name?: string | null;
  description?: string | null;
  quantity?: number | null;
  unit_price?: number | string | null;
  total_price?: number | string | null;
  original_values?: Record<string, unknown>;
}

export interface PortalRfq {
  id: string;
  rfq_number?: string | null;
  title?: string | null;
  status?: string | null;
  currency?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  shipping_cost?: number | null;
  country?: string | null;
  vat_id?: string | null;
  customer_id?: string | null;
  parts_details?: PortalPart[] | string | null;
}

/** The e-mailed offer of a request (my_quote_offer), when the quote workflow sent one. */
export interface QuoteOffer {
  quote_version: number;
  offer_date: string;
  valid_until: string;
  sent_at: string | null;
  pdf_emailed: boolean;
  /** What can be chosen; absent for a quote without choices. */
  options?: { lines: OfferLine[]; min_order_value: number | null; shipping: number };
  /** What was ordered, once a quote with choices is accepted. */
  choice?: { lines: ChosenLine[]; total_net: number; delivery_date: string };
}

/** What the customer picked, by line number; a line that is not in it stands for the requested quantity. */
export type Picks = Readonly<Record<number, { qty: number; speed: QuoteSpeed }>>;

/** The picks that are still on offer, the requested quantity with standard delivery for every other line. */
export function pickedLines(options: NonNullable<QuoteOffer['options']>, picks: Picks): QuoteChoice['lines'] {
  return requestedLines(options.lines).map((l) => {
    const p = picks[l.line_no];
    const open = p && options.lines.find((o) => o.line_no === l.line_no)?.options.some((o) => o.qty === p.qty && o.speed === p.speed);
    return open ? { line_no: l.line_no, qty: p.qty, speed: p.speed } : l;
  });
}

/** The request as it will be once these picks are accepted, and the working days of the slowest line. */
export function withPicks(rfq: PortalRfq, options: NonNullable<QuoteOffer['options']>, picks: Picks): { rfq: PortalRfq; days: number | null } {
  const lines = pricedChoice(options.lines, pickedLines(options, picks));
  if (!lines) return { rfq, days: null };
  const sums = quoteSums(lines.map((l) => l.line_total), options.min_order_value, options.shipping);
  const parts = partsWithChoice(partsOf(rfq) as Array<PortalPart & Record<string, unknown>>, lines, sums.min_order_surcharge, (price, before) => ({ ...before, ...surchargePartOf(price) }));
  return { rfq: { ...rfq, parts_details: parts, shipping_cost: options.shipping }, days: Math.max(...lines.map((l) => l.days)) };
}

type Translate = (key: string, fallback: string, options?: Record<string, unknown>) => string;

export const STATUS_TONE: Readonly<Record<PortalStatus, StatusTone>> = {
  received: 'neutral',
  reviewing: 'warning',
  quote_ready: 'info',
  accepted: 'ok',
  declined: 'problem',
  expired: 'neutral',
};

export function statusLabel(status: PortalStatus, t: Translate): string {
  switch (status) {
    case 'received': return t('mh_portal_status_received', 'Received');
    case 'reviewing': return t('mh_portal_status_reviewing', 'Being reviewed');
    case 'quote_ready': return t('mh_portal_status_quote_ready', 'Quote ready');
    case 'accepted': return t('mh_portal_status_accepted', 'Accepted');
    case 'declined': return t('mh_portal_status_declined', 'Declined');
    case 'expired': return t('mh_portal_status_expired', 'Expired');
  }
}

/** The parts of a request (parts_details may arrive as JSON text). */
export function partsOf(rfq: Pick<PortalRfq, 'parts_details'>): PortalPart[] {
  let v: unknown = rfq.parts_details;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  return Array.isArray(v) ? (v.filter((p) => p !== null && typeof p === 'object') as PortalPart[]) : [];
}

/** The parts of a request without the quality documents of its quote. */
export function sentParts(rfq: Pick<PortalRfq, 'parts_details'>): PortalPart[] {
  return partsOf(rfq).filter((p) => partDocument(p) === null);
}

/** The quality document a part stands for, or null. */
export function partDocument(p: PortalPart): QualityDoc | null {
  return docOfPart(p as PortalPart & Record<string, unknown>);
}

export function amountOf(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : 0;
  return Number.isFinite(n) ? n : 0;
}

/** Sum of the parts' total prices: the price quote_accept checks. */
export function partsSubtotal(rfq: Pick<PortalRfq, 'parts_details'>): number {
  return partsOf(rfq).reduce((sum, p) => sum + amountOf(p.total_price), 0);
}

export function hasPrice(rfq: Pick<PortalRfq, 'parts_details'>): boolean {
  return partsSubtotal(rfq) > 0;
}

export function totalPieces(rfq: Pick<PortalRfq, 'parts_details'>): number {
  return sentParts(rfq).reduce((sum, p) => sum + amountOf(p.quantity), 0);
}

/** True when the offer's last valid day is before today (dates compared as YYYY-MM-DD in UTC). */
export function isOfferExpired(offer: Pick<QuoteOffer, 'valid_until'> | null | undefined, now: Date = new Date()): boolean {
  if (!offer || !/^\d{4}-\d{2}-\d{2}$/.test(offer.valid_until)) return false;
  return offer.valid_until < now.toISOString().slice(0, 10);
}

export function portalStatusOf(rfq: Pick<PortalRfq, 'status' | 'parts_details'>, offer?: QuoteOffer | null, now: Date = new Date()): PortalStatus {
  switch (rfq.status) {
    case 'draft': return 'received';
    case 'received': return 'reviewing';
    case 'sent':
      if (!hasPrice(rfq)) return 'reviewing';
      return isOfferExpired(offer, now) ? 'expired' : 'quote_ready';
    case 'approved': return 'accepted';
    case 'rejected': return 'declined';
    default: return 'received';
  }
}

/** "Accept" is shown only for a priced quote that has not expired. */
export function canAccept(rfq: Pick<PortalRfq, 'status' | 'parts_details'>, offer?: QuoteOffer | null, now: Date = new Date()): boolean {
  return portalStatusOf(rfq, offer, now) === 'quote_ready';
}

/**
 * The customer may change the parts (Edit Specs, duplicate, remove) only before anything is priced: the rfqs column
 * guard refuses a customer's parts that carry prices, and a priced quote is changed by asking the engineer.
 */
export function canEditParts(rfq: Pick<PortalRfq, 'status' | 'parts_details'>): boolean {
  return (rfq.status === 'draft' || rfq.status === 'received') && !hasPrice(rfq);
}

/** A copy of the parts without any price key and without what the quote added (documents, minimum order surcharge), for a new request made from an old one. */
export function partsWithoutPrices(parts: PortalPart[]): PortalPart[] {
  return parts.filter((p) => !isAddedPart(p as PortalPart & Record<string, unknown>)).map((p) => {
    const { unit_price: _u, total_price: _t, ...rest } = p as PortalPart & Record<string, unknown>;
    const copy: Record<string, unknown> = { ...rest };
    delete copy.unitPrice;
    delete copy.totalPrice;
    delete copy.price;
    return copy as PortalPart;
  });
}

// ===== VAT =====

const EU_MEMBERS: ReadonlySet<string> = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
]);

/** English names (the stored value of the quote form) and common spellings of the EU member states. */
/* i18n-ignore-start (lookup table of stored values, never shown) */
const EU_NAMES: Readonly<Record<string, string>> = {
  austria: 'AT', belgium: 'BE', bulgaria: 'BG', croatia: 'HR', cyprus: 'CY', 'czech republic': 'CZ', czechia: 'CZ',
  denmark: 'DK', estonia: 'EE', finland: 'FI', france: 'FR', germany: 'DE', greece: 'GR', hellas: 'GR', ellada: 'GR',
  'ελλαδα': 'GR', 'ελλας': 'GR', hungary: 'HU', ireland: 'IE', italy: 'IT', latvia: 'LV', lithuania: 'LT', luxembourg: 'LU',
  malta: 'MT', netherlands: 'NL', 'the netherlands': 'NL', poland: 'PL', portugal: 'PT', romania: 'RO', slovakia: 'SK',
  slovenia: 'SI', spain: 'ES', sweden: 'SE',
};
/* i18n-ignore-end */

/** ISO code of an EU member state from a stored country (code or name), or null. Greece also as EL / GRC. */
export function euCountryCode(country: string | null | undefined): string | null {
  const raw = String(country ?? '').trim();
  if (!raw) return null;
  const folded = raw.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (folded === 'el' || folded === 'grc') return 'GR';
  const upper = raw.toUpperCase();
  if (upper.length === 2 && EU_MEMBERS.has(upper)) return upper;
  return EU_NAMES[folded] ?? null;
}

export const GREEK_VAT_RATE = 0.24;

export type VatTreatment =
  | { kind: 'greek'; rate: number }
  | { kind: 'reverse_charge' }
  | { kind: 'on_invoice' };

export function vatTreatment(country: string | null | undefined, vatId: string | null | undefined): VatTreatment {
  const code = euCountryCode(country);
  if (code === 'GR') return { kind: 'greek', rate: GREEK_VAT_RATE };
  if (code && String(vatId ?? '').trim() !== '') return { kind: 'reverse_charge' };
  return { kind: 'on_invoice' };
}

export interface QuoteTotals {
  subtotal: number;
  /** null: no delivery cost recorded on the request. */
  delivery: number | null;
  net: number;
  vat: VatTreatment;
  /** null: VAT is not known before the invoice. */
  vatAmount: number | null;
  /** null when the VAT amount is not known. */
  gross: number | null;
}

const round2 = roundMoney;

export function quoteTotals(rfq: PortalRfq): QuoteTotals {
  const subtotal = round2(partsSubtotal(rfq));
  const shipping = rfq.shipping_cost;
  const delivery = typeof shipping === 'number' && Number.isFinite(shipping) && shipping > 0 ? round2(shipping) : null;
  const net = round2(subtotal + (delivery ?? 0));
  const vat = vatTreatment(rfq.country, rfq.vat_id);
  const vatAmount = vat.kind === 'greek' ? round2(net * vat.rate) : vat.kind === 'reverse_charge' ? 0 : null;
  return { subtotal, delivery, net, vat, vatAmount, gross: vatAmount === null ? null : round2(net + vatAmount) };
}

export function vatLabel(v: VatTreatment, t: Translate): string {
  switch (v.kind) {
    case 'greek': return t('mh_portal_vat_greek', 'VAT {{rate}}%', { rate: Math.round(v.rate * 100) });
    case 'reverse_charge': return t('mh_portal_vat_reverse', 'VAT: reverse charge (EU business with a VAT ID)');
    case 'on_invoice': return t('mh_portal_vat_invoice', 'VAT calculated on the invoice');
  }
}

// ===== Formatting =====

export function formatMoney(amount: number, currency: string | null | undefined, lang: string): string {
  const code = currency && /^[A-Z]{3}$/.test(currency) ? currency : 'EUR';
  try {
    return new Intl.NumberFormat(lang || 'en', { style: 'currency', currency: code }).format(amount);
  } catch {
    return new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' }).format(amount);
  }
}

export function formatDay(iso: string | null | undefined, lang: string): string {
  if (!iso) return '';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(lang || 'en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/**
 * The language a signed-in customer gets when the browser has no saved choice (for example a new device opened
 * from an e-mail): the language saved with the newest request that has one. The form saves it with the parts
 * (`original_values.language`); the table has no column of its own. Null: keep the current language.
 */
export function requestLanguage(rows: ReadonlyArray<{ parts_details?: unknown; created_at?: string | null }>, supported: readonly string[]): string | null {
  const sorted = [...rows].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
  for (const r of sorted) {
    const part = (Array.isArray(r.parts_details) ? r.parts_details : []).find((p) => p?.original_values?.language);
    const lang = String(part?.original_values.language ?? '').trim().toLowerCase().slice(0, 2);
    if (lang && supported.includes(lang)) return lang;
  }
  return null;
}

/** Name of a request in lists and headings. */
export function requestName(rfq: Pick<PortalRfq, 'id' | 'rfq_number' | 'title'>): string {
  return rfq.rfq_number || rfq.title || rfq.id.slice(0, 8);
}

/**
 * Text for the second line of an error toast in the portal. The server (quote_accept, quote_decline) and the data
 * layer answer in English; a customer sees the matching sentence in the page language, or a general one.
 */
export function portalErrorText(err: unknown, t: Translate): string {
  const message = (err instanceof Error ? err.message : typeof err === 'string' ? err : '').trim().toLowerCase();
  if (message.includes('no quote to accept')) return t('mh_portal_err_no_quote_accept', 'This request has no quote to accept yet.');
  if (message.includes('no quote to decline')) return t('mh_portal_err_no_quote_decline', 'This request has no quote to decline.');
  if (message.includes('are required to accept')) return t('mh_portal_err_details', 'Please fill in the company, the VAT number and every line of the addresses.');
  if (message.includes('other payment terms')) return t('mh_portal_err_po_other', 'This quote is already accepted with other payment terms. You find the order under Orders.');
  if (message.includes('payment term has changed')) return t('mh_portal_err_po_changed', 'The payment terms have changed. Please check them and accept again.');
  if (message.includes('payment by purchase order')) return t('mh_portal_err_po_off', 'Payment against a purchase order is no longer available here. You can accept without it.');
  if (message.includes('purchase order file')) return t('mh_portal_err_po_file', 'Your purchase order file is no longer there. Remove it and upload it again.');
  if (message.includes('purchase order number')) return t('mh_portal_po_number_error', 'Enter the number of your purchase order: at most 40 characters, only letters, digits, spaces and . / _ # -');
  if (message.includes('another choice')) return t('mh_portal_err_other_choice', 'This quote is already accepted with another choice. You find the order under Orders.');
  if (message.includes('this choice')) return t('mh_portal_err_choice', 'This choice is not part of the quote. Please choose again.');
  if (message.includes('quote has changed')) return t('mh_portal_err_changed', 'The quote has changed. Please check it and choose again.');
  if (message.includes('quote has expired')) return t('mh_portal_err_expired', 'This quote has expired. Ask us for an updated quote.');
  if (message.includes('no price')) return t('mh_portal_err_no_price', 'This quote has no price yet.');
  if (message.includes('declined request')) return t('mh_portal_err_declined', 'A declined request cannot become an order.');
  if (message.includes('not found')) return t('mh_portal_err_not_found', 'This request was not found in your account.');
  if (message.includes('permission denied') || message.includes('jwt')) {
    return t('mh_portal_err_permission', 'Your session has ended or this request belongs to another account. Please sign in again.');
  }
  return t('mh_portal_err_retry', 'Please try again. If it keeps failing, write to us.');
}
