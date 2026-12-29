// Quotes with choices (flag quote.options, roadmap WP 2.4): per line of a quote up to three quantities and two speeds.
// Pure: microns-ops, the RPCs, the portal and the dashboard load this file, so an amount is computed in one place.
//
//   where        quote_workflows.pricing with v 2: PricingLine.options (staff data: it holds the partner's cost of every
//                quantity). A pricing with v 1, or without a line that has choices, is a quote as it always was.
//   requested    the line itself: its quantity and unit price, standard delivery. It is always on offer and it is what the
//                offer's total, rfqs.parts_details and an acceptance without a choice stand for.
//   breaks       at most two further quantities with a price each (partner's cost, calculator or typed). Where nothing
//                prices them they are suggestions for staff without a price (isSuggestion): not on offer, no obstacle
//   express      a second price per quantity: typed, or the standard price times the rule express_factor (one factor and one
//                lead time per line, for every quantity). On offer only
//                with a lead time in working days that a person typed or the rule express_lead_days gave.
//   choice       quote_workflows.choice, written with the order: what was chosen, at the stored prices
// Rules
//   - lineOffer() is the only way options leave the staff area: quantity, speed, prices and working days, nothing else.
//   - A choice from a browser holds line numbers, quantities and speeds. Its prices are looked up here in the approved
//     pricing (pricedChoice); one that is not on offer has no price and is refused.
//   - Rounding: roundMoney() (half up to the cent) for every unit price, line total and sum; only a price made from a
//     partner's cost is rounded up (priceFromCost). Totals: quoteSums(). The minimum order value counts once per quote, on
//     the chosen lines, before shipping; shipping is the approved amount whatever is chosen.
//   - Delivery date of an order with a choice: the slowest chosen line, in working days (working-days.ts) from the
//     acceptance; standard delivery takes the working days printed on every offer. A quality document (quality-docs.ts)
//     comes with the parts and counts no days.

import type { LinePartnerCost, PartnerPrice } from './partner-cost';
import type { QualityDoc } from './quality-docs';
import { addWorkingDays } from './working-days';

export const QUOTE_OPTIONS_FLAG = 'quote.options' as const;

/** Standard delivery time printed on every offer (owner, 14 Dec 2026: keep 21 working days). */
export const STANDARD_WORKING_DAYS = 21;
/** Working days of each speed the quote form offers, for a quote without choices (rfqs.delivery_speed). */
const SPEED_WORKING_DAYS: ReadonlyMap<unknown, number> = new Map([['urgent', 7], ['express', 14], ['standard', STANDARD_WORKING_DAYS]]);
/** A request without a speed gets the time its offer names. */
export const workingDaysOfSpeed = (speed: unknown): number => SPEED_WORKING_DAYS.get(speed) ?? STANDARD_WORKING_DAYS;
/** Days an offer is valid; it can be accepted to the end of the last day. */
export const OFFER_VALID_DAYS = 14;
/** Quantities next to the requested one. */
export const MAX_BREAKS = 2;
export const QTY_MAX = 1_000_000;
/** Highest unit price or amount of a quote. */
export const PRICE_MAX = 10_000_000;
/** Quantities the calculator is asked for when no partner named larger ones: 2 and 5 times the requested one. They are
 *  proposals to the person who approves, who can change them. */
export const SUGGESTED_MULTIPLES: readonly number[] = [2, 5];

export type QuoteSpeed = 'standard' | 'express';

const DAY_MS = 86_400_000;

/** Rounds half away from zero to cents: the rounding of every quote amount. */
export function roundMoney(x: number): number {
  const r = Math.round(Math.abs(x) * 100 + 1e-7) / 100;
  return x < 0 ? -r : r;
}

// ----- stored per line (staff only) -----

export interface LineBreak {
  qty: number;
  unit_price: number | null;
  /** A person typed the price: a partner's cost that comes later does not change it. */
  typed: boolean;
  /** The calculator's price for this quantity, if it has one. */
  calculator: number | null;
  partner_cost?: LinePartnerCost;
  partner_price?: PartnerPrice;
}

export interface LineExpress {
  offered: boolean;
  /** From the rule express_factor; null without one. */
  factor: number | null;
  rule_id: string | null;
  /** Working days; null = not known, so express is not on offer. */
  days: number | null;
  /** Prices a person typed, per quantity; they win over the factor. */
  typed: Array<{ qty: number; unit_price: number }>;
}

export interface LineOptions {
  /** false: this line has no choices. */
  offered: boolean;
  /** A person changed the quantities: they are not proposed anew. */
  edited: boolean;
  breaks: LineBreak[];
  express: LineExpress;
  /** Calculator prices of the proposed quantities, for a cost that is withdrawn later. */
  calculator: Array<{ qty: number; unit_price: number }>;
}

/** The fields of a pricing line this file reads. */
export interface OptionLine {
  line_no: number;
  part_id?: string | null;
  qty?: number;
  unit_price?: number | null;
  options?: LineOptions;
  /** A quality document (quality-docs.ts): one option, which takes no time of its own. */
  document?: QualityDoc;
}

export interface OptionPricing {
  v?: number;
  lines?: readonly OptionLine[];
  basis?: { min_order_value: number | null } | null;
  shipping?: number | null;
}

// ----- on offer (what a customer may see) -----

export interface OfferOption {
  qty: number;
  speed: QuoteSpeed;
  unit_price: number;
  line_total: number;
  /** Working days. */
  days: number;
}

export interface OfferLine {
  line_no: number;
  part_id: string | null;
  /** The requested quantity: with standard delivery it is the choice nobody has to make. */
  qty: number;
  options: OfferOption[];
  /** Set on the line of a quality document. */
  document?: QualityDoc;
}

function isQty(q: unknown): q is number {
  return typeof q === 'number' && Number.isSafeInteger(q) && q > 0 && q <= QTY_MAX;
}

function isPrice(p: unknown): p is number {
  return typeof p === 'number' && Number.isFinite(p) && p > 0 && p <= PRICE_MAX;
}

export function isLeadDays(d: unknown): d is number {
  return typeof d === 'number' && Number.isSafeInteger(d) && d > 0 && d < STANDARD_WORKING_DAYS;
}

/** The express price of a quantity, or null when there is none (without looking at the lead time). */
export function expressPrice(e: LineExpress, qty: number, standard: number | null): number | null {
  const typed = e.typed.find((t) => t.qty === qty);
  const price = typed ? typed.unit_price : e.factor !== null && isPrice(standard) ? roundMoney(standard * e.factor) : null;
  return isPrice(price) ? price : null;
}

/** Quantities of a line with their standard price, smallest first. */
export function lineQuantities(line: OptionLine): Array<{ qty: number; unit_price: number | null }> {
  const own = { qty: line.qty ?? 0, unit_price: line.unit_price ?? null };
  return [own, ...(line.options?.offered ? line.options.breaks : []).map(({ qty, unit_price }) => ({ qty, unit_price }))].sort((a, b) => a.qty - b.qty);
}

/** A quantity that was proposed without a price and that nobody has touched. */
export function isSuggestion(o: LineOptions, qty: number | null): boolean {
  return !o.edited && o.breaks.some((b) => b.qty === qty && b.unit_price === null);
}

/** What a customer may choose for a line: standard prices first, then express, each from the smallest quantity up. */
export function lineOffer(line: OptionLine): OfferLine {
  const option = (qty: number, speed: QuoteSpeed, unit_price: number, days: number): OfferOption => ({ qty, speed, unit_price, line_total: roundMoney(unit_price * qty), days });
  // A line whose own price is open offers nothing yet.
  const quantities = (typeof line.unit_price === 'number' ? lineQuantities(line) : []).filter((q): q is { qty: number; unit_price: number } => isQty(q.qty) && typeof q.unit_price === 'number');
  const options = quantities.map((q) => option(q.qty, 'standard', q.unit_price, line.document ? 0 : STANDARD_WORKING_DAYS));
  const express = line.options?.offered ? line.options.express : null;
  if (express?.offered && isLeadDays(express.days)) {
    for (const q of quantities) {
      const price = expressPrice(express, q.qty, q.unit_price);
      if (price !== null) options.push(option(q.qty, 'express', price, express.days));
    }
  }
  return { line_no: line.line_no, part_id: line.part_id ?? null, qty: line.qty ?? 0, options, ...(line.document ? { document: line.document } : {}) };
}

/** True when a customer has something to choose on this quote. */
export function hasChoices(pricing: OptionPricing | null | undefined): boolean {
  return pricing?.v === 2 && (pricing.lines ?? []).some((l) => lineOffer(l).options.length > 1);
}

/** Only quantities at which a piece costs less than at every smaller one are worth proposing. One without a price stays: it
 *  is a suggestion. unitPrice null: the line's own price is still open. */
export function cheaperOnly<B extends { unit_price: number | null }>(unitPrice: number | null, breaks: readonly B[]): B[] {
  let last = unitPrice;
  return breaks.filter((b) => {
    if (b.unit_price === null) return true;
    if (last !== null && b.unit_price >= last) return false;
    last = b.unit_price;
    return true;
  });
}

/** A line can have choices when its price reaches its part: a part id that no other line has. */
export function canHaveOptions(line: OptionLine, all: readonly OptionLine[]): boolean {
  return Boolean(line.part_id) && isQty(line.qty) && all.filter((l) => l.part_id === line.part_id).length === 1;
}

/** Why the choices of a line cannot go out as they are, in plain words for staff, or null. */
export function optionProblem(line: OptionLine): string | null {
  const o = line.options;
  if (!o?.offered) return null;
  const quantities = lineQuantities(line);
  if (o.breaks.length > MAX_BREAKS || quantities.some((q) => !isQty(q.qty)) || new Set(quantities.map((q) => q.qty)).size !== quantities.length) return 'the quantities must be different whole numbers';
  const open = o.breaks.find((b) => !isPrice(b.unit_price) && !isSuggestion(o, b.qty));
  if (open) return `enter a price for ${open.qty} pieces`;
  const rising = (list: Array<{ qty: number; unit_price: number | null }>) => list.find((q, i) => i > 0 && q.unit_price !== null && list[i - 1].unit_price !== null && (q.unit_price as number) > (list[i - 1].unit_price as number));
  const dearer = rising(quantities.filter((q) => q.unit_price !== null));
  if (dearer) return `the price for ${dearer.qty} pieces is above the price for fewer`;
  if (!o.express.offered) return null;
  if (o.express.typed.some((t) => !isPrice(t.unit_price))) return 'the express prices must be above 0';
  if (o.express.days === null) return o.express.typed.length ? 'enter the working days of express delivery' : null;
  if (!isLeadDays(o.express.days)) return `express must take fewer than the standard ${STANDARD_WORKING_DAYS} working days`;
  const express = quantities.map((q) => ({ qty: q.qty, unit_price: expressPrice(o.express, q.qty, q.unit_price), standard: q.unit_price }));
  const cheap = express.find((q) => q.unit_price !== null && q.standard !== null && q.unit_price < q.standard);
  if (cheap) return `express for ${cheap.qty} pieces is cheaper than standard`;
  const dearerExpress = rising(express.filter((q) => q.unit_price !== null));
  return dearerExpress ? `the express price for ${dearerExpress.qty} pieces is above the price for fewer` : null;
}

// ----- sums -----

export interface QuoteSums {
  subtotal: number;
  min_order_surcharge: number;
  /** With surcharge and shipping, without VAT. */
  total_net: number;
}

export function quoteSums(lineTotals: readonly number[], minOrderValue: number | null, shipping: number | null): QuoteSums {
  const subtotal = roundMoney(lineTotals.reduce((s, t) => s + t, 0));
  const min_order_surcharge = roundMoney(Math.max((minOrderValue ?? 0) - subtotal, 0));
  return { subtotal, min_order_surcharge, total_net: roundMoney(subtotal + min_order_surcharge + (shipping ?? 0)) };
}

/** The minimum order value when a choice can fall below it, else null: nothing else about it leaves the server. */
export function offerMinimum(offer: readonly OfferLine[], minOrderValue: number | null): number | null {
  if (minOrderValue === null || offer.some((o) => o.options.length === 0)) return null;
  const least = offer.reduce((s, o) => s + Math.min(...o.options.map((x) => x.line_total)), 0);
  return roundMoney(least) < minOrderValue ? minOrderValue : null;
}

// ----- the choice -----

/** What a browser sends: no price, no total. */
export interface QuoteChoice {
  quote_version: number;
  lines: Array<{ line_no: number; qty: number; speed: QuoteSpeed }>;
}

export interface ChosenLine extends OfferOption {
  line_no: number;
  part_id: string | null;
}

/** quote_workflows.choice */
export interface StoredChoice extends QuoteSums {
  v: 1;
  by: 'customer' | 'staff';
  /** false: accepted as requested, nobody picked (e.g. an answer by e-mail). */
  picked: boolean;
  at: string;
  lines: ChosenLine[];
  shipping: number;
  /** YYYY-MM-DD */
  delivery_date: string;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const onlyKeys = (x: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(x).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(x, k));

/** Strict: a field with another name (a price, a total) makes the whole choice invalid. */
export function isQuoteChoice(x: unknown): x is QuoteChoice {
  return (
    isObj(x) && onlyKeys(x, ['quote_version', 'lines']) && Number.isSafeInteger(x.quote_version) && Array.isArray(x.lines) && x.lines.length <= 1000 &&
    x.lines.every((l) => isObj(l) && onlyKeys(l, ['line_no', 'qty', 'speed']) && Number.isSafeInteger(l.line_no) && isQty(l.qty) && (l.speed === 'standard' || l.speed === 'express'))
  );
}

/** The chosen lines at the prices on offer, every line of the quote exactly once; null when the choice is not on offer. */
export function pricedChoice(offer: readonly OfferLine[], lines: QuoteChoice['lines']): ChosenLine[] | null {
  if (lines.length !== offer.length || new Set(lines.map((l) => l.line_no)).size !== lines.length) return null;
  const out: ChosenLine[] = [];
  for (const o of offer) {
    const wanted = lines.find((l) => l.line_no === o.line_no);
    const option = wanted && o.options.find((x) => x.qty === wanted.qty && x.speed === wanted.speed);
    if (!option) return null;
    out.push({ line_no: o.line_no, part_id: o.part_id, ...option });
  }
  return out;
}

/** The requested quantities with standard delivery. */
export function requestedLines(offer: readonly OfferLine[]): QuoteChoice['lines'] {
  return offer.map((o) => ({ line_no: o.line_no, qty: o.qty, speed: 'standard' }));
}

export function isSameChoice(stored: QuoteChoice['lines'], lines: QuoteChoice['lines']): boolean {
  return stored.length === lines.length && stored.every((s) => lines.some((l) => l.line_no === s.line_no && l.qty === s.qty && l.speed === s.speed));
}

/** The slowest line decides: an order is one delivery. */
export function choiceDeliveryDate(lines: readonly ChosenLine[], from: Date): string {
  return addWorkingDays(from, Math.max(...lines.map((l) => l.days)));
}

// ----- parts_details of the request -----

export const SURCHARGE_SOURCE = 'quote_surcharge';

type Part = Record<string, unknown>;

export function isSurcharge(p: Part): boolean {
  return ((p.original_values as Part | null | undefined) ?? {})['source'] === SURCHARGE_SOURCE;
}

/** The parts with quantity and prices of the chosen lines; the minimum order surcharge is a part of its own, once. */
export function partsWithChoice<P extends Part>(parts: readonly P[], lines: readonly ChosenLine[], surcharge: number, surchargePart: (price: number, before: P | undefined) => P): P[] {
  const byPart = new Map(lines.map((l) => [l.part_id, l]));
  const out = parts.filter((p) => !isSurcharge(p)).map((p) => {
    const l = byPart.get(String(p.id ?? ''));
    return l ? { ...p, quantity: l.qty, unit_price: l.unit_price, total_price: l.line_total } : { ...p };
  });
  return surcharge > 0 ? [...out, surchargePart(surcharge, parts.find(isSurcharge))] : out;
}

/** The part that carries the minimum order surcharge, in the fields the portal, the PDF and the order read. */
export function surchargePartOf(price: number): Part {
  return { product_name: 'Minimum order surcharge', description: 'Minimum order value', quantity: 1, unit_price: price, total_price: price, original_values: { source: SURCHARGE_SOURCE } };
}

/** True while the request still carries the approved prices of the offer. When staff changed quantities or prices by hand
 *  after the quote went out, those count and the options are no longer on offer. */
export function carriesOffer(pricing: OptionPricing, parts: readonly Part[], shipping: unknown): boolean {
  const lines = pricing.lines ?? [];
  const own = parts.filter((p) => !isSurcharge(p));
  if (own.length !== lines.length || roundMoney(Number(shipping ?? 0)) !== roundMoney(pricing.shipping ?? 0)) return false;
  const sums = quoteSums(lines.map((l) => roundMoney((l.unit_price ?? 0) * (l.qty ?? 0))), pricing.basis?.min_order_value ?? null, null);
  if (roundMoney(parts.filter(isSurcharge).reduce((s, p) => s + Number(p.total_price ?? 0), 0)) !== sums.min_order_surcharge) return false;
  return lines.every((l) => own.some((p) => p.id === l.part_id && Number(p.quantity) === l.qty && Number(p.unit_price) === l.unit_price && Number(p.total_price) === roundMoney((l.unit_price ?? 0) * (l.qty ?? 0))));
}

// ----- validity -----

/** Offer day of a quote row: the date of the PDF that was sent, else (quotes before WP 2.4) the day the row was made. */
export function offerDay(row: { offer_date?: unknown; created_at?: unknown }): string | null {
  const day = String(row.offer_date ?? row.created_at ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/** Last day of an offer, as printed. */
export function validUntilDay(offerDate: string): string {
  return new Date(Date.parse(`${offerDate}T00:00:00Z`) + OFFER_VALID_DAYS * DAY_MS).toISOString().slice(0, 10);
}

// ----- edits of the approval editor -----

export interface LineOptionsEdit {
  line_no: number;
  offered: boolean;
  /** The further quantities; unit_price null = the proposed price. */
  breaks: Array<{ qty: number; unit_price: number | null }>;
  /** prices: per quantity, only where a person typed one. */
  express: { offered: boolean; days: number | null; prices: Array<{ qty: number; unit_price: number }> };
}

/** Shape and limits; whether the prices make sense together is optionProblem()'s answer. */
export function isLineOptionsEdit(x: unknown): x is LineOptionsEdit {
  if (!isObj(x) || !onlyKeys(x, ['line_no', 'offered', 'breaks', 'express']) || !Number.isSafeInteger(x.line_no) || typeof x.offered !== 'boolean') return false;
  const e = x.express;
  return (
    Array.isArray(x.breaks) && x.breaks.length <= MAX_BREAKS && x.breaks.every((b) => isObj(b) && onlyKeys(b, ['qty', 'unit_price']) && isQty(b.qty) && (b.unit_price === null || isPrice(b.unit_price))) &&
    isObj(e) && onlyKeys(e, ['offered', 'days', 'prices']) && typeof e.offered === 'boolean' && (e.days === null || (Number.isSafeInteger(e.days) && (e.days as number) > 0 && (e.days as number) <= 365)) &&
    Array.isArray(e.prices) && e.prices.length <= MAX_BREAKS + 1 && e.prices.every((p) => isObj(p) && onlyKeys(p, ['qty', 'unit_price']) && isQty(p.qty) && isPrice(p.unit_price))
  );
}

/** The line's options after an edit. A quantity nobody priced before has the typed price or none. */
export function editedOptions(o: LineOptions, e: LineOptionsEdit): LineOptions {
  return {
    ...o,
    offered: e.offered,
    edited: true,
    breaks: e.breaks.map((b) => {
      const known = o.breaks.find((k) => k.qty === b.qty);
      const calculator = known?.calculator ?? o.calculator.find((c) => c.qty === b.qty)?.unit_price ?? null;
      const proposed = known?.partner_price?.unit_price ?? calculator;
      return { ...(known ?? {}), qty: b.qty, unit_price: b.unit_price ?? proposed, typed: b.unit_price !== null, calculator };
    }),
    express: { ...o.express, offered: e.express.offered, days: e.express.days, typed: e.express.prices.map((p) => ({ qty: p.qty, unit_price: p.unit_price })) },
  };
}
