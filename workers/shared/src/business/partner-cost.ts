// "Ask partner for cost" (table partner_cost_requests, roadmap WP 4.1): what the partner is shown, what he answers,
// and the staff API /api/agent/partner-cost. Pure: Workers and the dashboard load this file.
//
// Rules
//   - content is all a partner ever sees. It has no field for a customer, a contact, a target price or our margin, and
//     staff press "Send" on exactly these texts.
//   - answers is what WP 4.2 (margin on partner cost) reads, through answeredLineCosts(): one entry per line with a
//     unit cost in EUR per asked quantity, the lead time in working days, a note, or cannot_make.
//   - costForQuantity(): the cost of a line's quantity is the one asked for that quantity, else the one of the next
//     smaller asked quantity (a smaller batch never costs less per piece). A larger quantity is never used: its cost
//     would be too low.
//   - A partner who was asked twice counts with his newest answer that says something about the line's quantity, also
//     when that is dearer or 'cannot make it' (lineCostOf).
//   - Price from a cost (roadmap WP 4.2): priceFromCost(). The margin is the share of the price that stays with us:
//     price = cost / (1 - margin), rounded up to the full cent, so rounding never takes from the margin. It is one pure
//     sum per piece: another quantity is another call with the cost of that quantity. A cost of zero, a margin of 100
//     percent or more and a price above PRICE_MAX give no price: a person enters it.
//     The minimum order value is not part of a unit price: it counts once per quote and is added as its own line.
//   - The status column has no CHECK; 'expired' is not stored, it follows from expires_at.

import { CUSTOMER_LANGUAGES } from '../mail/customer-messages.js';
import { qualityDocsOf, type QualityDoc } from './quality-docs';
import { PRICE_MAX } from './quote-options';
import { DOMAIN } from './web-address';

/** The site languages and Greek. */
export const PARTNER_LANGUAGES: readonly string[] = [...CUSTOMER_LANGUAGES, 'el'];

export const PARTNER_COST_FLAG = 'quote.partner_cost_link' as const;
export const PARTNER_LINK_DAYS = 7;
export const REMIND_AFTER_HOURS = 24;

export const PARTNER_COST_STATUSES = ['draft', 'failed', 'sent', 'answered', 'cancelled'] as const;
export type PartnerCostStatus = (typeof PARTNER_COST_STATUSES)[number];

export const LIMITS = Object.freeze({
  lines: 60,
  files: 60,
  quantities: 5,
  quantity: 1_000_000,
  unitCost: 1_000_000,
  leadDays: 365,
  text: 200,
  lineNote: 1000,
  partnerNote: 1000,
  /** How often a partner may send the form of one link. */
  answers: 20,
});

export type PartnerProcess = 'sheet_metal' | 'cnc' | 'other';

export interface PartnerFile {
  /** Key of the stored file; never leaves microns-ops. */
  key: string;
  /** Neutral name of the download, never the customer's file name. */
  name: string;
  kind: 'image' | 'pdf' | 'other';
}

/** The texts of a line, as staff checked them. */
export interface PartnerLineTexts {
  line_no: number;
  name: string;
  material: string;
  thickness: string;
  finish: string;
  tolerance: string;
  note: string;
  quantities: number[];
}

export interface PartnerLine extends PartnerLineTexts {
  part_id: string | null;
  process: PartnerProcess;
  files: PartnerFile[];
}

export interface PartnerContent {
  v: 1;
  /** Our number of the request. */
  reference: string;
  lines: PartnerLine[];
  /** Files that belong to no line. */
  files: PartnerFile[];
  /** Quality documents to supply with the parts (roadmap WP 4.5); absent without any. */
  documents?: QualityDoc[];
}

export interface PartnerAnswer {
  line_no: number;
  part_id: string | null;
  cannot_make: boolean;
  /** EUR per piece without VAT, per asked quantity the partner filled in. Empty with cannot_make. */
  costs: Array<{ quantity: number; unit_cost: number }>;
  /** Working days; null with cannot_make. */
  lead_time_days: number | null;
  note: string;
}

/** One line of one answered request, for the quote calculator. */
export interface PartnerLineCost extends PartnerAnswer {
  request_id: string;
  partner_id: string | null;
  submitted_at: string;
}

/** The cost that counts for a line of a quote (stored on the pricing line, staff only). */
export interface LinePartnerCost {
  request_id: string;
  partner_id: string | null;
  currency: 'EUR';
  /** Quantity the cost was given for: the line's own, or the next smaller one. */
  quantity: number;
  unit_cost: number;
  lead_time_days: number | null;
  note: string;
}

/** See the rules above; null when no cost can be used for this quantity. */
export function costForQuantity(costs: ReadonlyArray<{ quantity: number; unit_cost: number }>, qty: number): { quantity: number; unit_cost: number } | null {
  let best: { quantity: number; unit_cost: number } | null = null;
  for (const c of costs) if (c.quantity <= qty && (best === null || c.quantity > best.quantity)) best = c;
  return best;
}

/** The cost that counts for a line: the newest word of each partner about this quantity, then the cheapest of those, the
 *  newer one when two are equal. An answer that names no usable quantity replaces nothing. */
export function lineCostOf(line: { line_no: number; part_id: string | null; qty: number }, all: readonly PartnerLineCost[]): LinePartnerCost | null {
  const newest = new Map<string, PartnerLineCost>();
  for (const a of all) {
    const same = a.part_id !== null && line.part_id !== null ? a.part_id === line.part_id : a.line_no === line.line_no;
    if (!same || (!a.cannot_make && !costForQuantity(a.costs, line.qty))) continue;
    // A deleted partner has no id any more: his requests cannot be told apart from another one's, so each stands alone.
    const who = a.partner_id ?? `request:${a.request_id}`;
    const known = newest.get(who);
    if (!known || a.submitted_at > known.submitted_at) newest.set(who, a);
  }
  let best: (LinePartnerCost & { at: string }) | null = null;
  for (const a of newest.values()) {
    const c = a.cannot_make ? null : costForQuantity(a.costs, line.qty);
    if (!c) continue;
    if (best && (c.unit_cost > best.unit_cost || (c.unit_cost === best.unit_cost && a.submitted_at <= best.at))) continue;
    best = { request_id: a.request_id, partner_id: a.partner_id, currency: 'EUR', quantity: c.quantity, unit_cost: c.unit_cost, lead_time_days: a.lead_time_days, note: a.note, at: a.submitted_at };
  }
  if (!best) return null;
  const { at: _at, ...cost } = best;
  return cost;
}

// ----- price from a cost (roadmap WP 4.2; rules in the header) -----

/** Key of the pricing_rules row with the margin (process 'global'). */
export const MARGIN_RULE = 'margin_on_partner_cost' as const;
export { PRICE_MAX };

/** What a line costs the customer because of the partner's cost (stored on the pricing line, staff only). */
export interface PartnerPrice {
  /** Fraction of the price, 0 to below 1. */
  margin: number;
  rule_id: string;
  unit_price: number;
}

/** True for a margin that can be applied: a fraction from 0 to below 1. */
export function isMargin(margin: number): boolean {
  return Number.isFinite(margin) && margin >= 0 && margin < 1;
}

/** Unit price for a unit cost, or null when a person must set it. */
export function priceFromCost(unitCost: number, margin: number): number | null {
  if (!Number.isFinite(unitCost) || unitCost <= 0 || !isMargin(margin)) return null;
  // 12 digits: 7 / (1 - 0.3) is 10.000000000000002 in binary and must stay 10.00.
  const price = Math.ceil(Number(((unitCost / (1 - margin)) * 100).toPrecision(12))) / 100;
  return price <= PRICE_MAX ? price : null;
}

/** The margin a price really leaves on a cost (negative below cost), or null without a price. */
export function marginOf(unitPrice: number, unitCost: number): number | null {
  return Number.isFinite(unitPrice) && unitPrice > 0 && Number.isFinite(unitCost) ? 1 - unitCost / unitPrice : null;
}

/** 0.125 as '12.5 %'. */
export function percentText(fraction: number): string {
  return `${Math.round(fraction * 1000) / 10} %`;
}

/** The two rules as the dashboard shows and saves them (ADMIN). */
export interface MarginRules {
  /** Percent of the price, or null: the partner's cost makes no price. */
  margin_percent: number | null;
  /** EUR per quote without shipping and VAT, or null: no minimum. */
  min_order_value: number | null;
  currency: 'EUR';
}

export interface MarginRulesState extends MarginRules {
  v: 1;
  ok: true;
  /** Active rows for single materials or quantities, or with other dates, that this form does not change. */
  special_rules: number;
}

/** Percent of a margin as typed or stored: 0 to below 100, at most two decimals. */
export function isMarginPercent(x: unknown): x is number {
  return typeof x === 'number' && x >= 0 && x <= 99.99 && atMostCents(x);
}

/** An amount of money above 0 with at most two decimals. */
export function isMinimum(x: unknown): x is number {
  return typeof x === 'number' && x > 0 && x <= PRICE_MAX && atMostCents(x);
}

function atMostCents(n: number): boolean {
  return Number(n.toFixed(2)) === n;
}

// ----- staff API: POST /api/agent/partner-cost -----

export type PartnerCostBody =
  | { v: 1; op: 'margin' }
  | ({ v: 1; op: 'save_margin' } & MarginRules)
  | { v: 1; op: 'load'; rfq_id: string }
  | { v: 1; op: 'sample' }
  | { v: 1; op: 'cancel'; id: string }
  | PartnerAskBody;

export interface PartnerAskBody {
  v: 1;
  op: 'ask';
  /** Made by the page; the same id is never sent twice. */
  id: string;
  rfq_id: string;
  partner_id: string;
  language: string;
  remind: boolean;
  /** Staff looked at the ticked files: they show neither the customer's name nor a contact. */
  files_checked: boolean;
  lines: Array<PartnerLineTexts & { files: string[] }>;
  /** Ids of the ticked files that belong to no line. */
  files: string[];
  /** Quality documents the partner must supply; only with the flag quote.quality_docs. */
  documents?: QualityDoc[];
}

export interface OfferFile {
  id: string;
  /** The stored name, for staff only. */
  label: string;
  /** Where staff open it: the file_path of an rfq_files row, or a 'cad/…' key of a CAD output. */
  path: string;
  kind: PartnerFile['kind'];
}

export interface OfferLine extends PartnerLineTexts {
  process: PartnerProcess;
  files: OfferFile[];
  /** What the customer wrote about the part, for staff only. */
  customer_text: string;
}

export interface PartnerRequestView {
  id: string;
  partner: string | null;
  status: PartnerCostStatus | 'expired';
  language: string;
  sent_at: string | null;
  reminded_at: string | null;
  /** The reminder was tried and could not be sent; reminded_at is then the time of the try. */
  reminder_failed: boolean;
  submitted_at: string | null;
  expires_at: string;
  lines: Array<{ line_no: number; name: string }>;
  answers: PartnerAnswer[];
}

export interface PartnerCostState {
  v: 1;
  ok: true;
  enabled: boolean;
  /** has_address: the partner has a usable e-mail address. */
  partners: Array<{ id: string; name: string; language: string; has_address: boolean }>;
  suggested_partner_id: string | null;
  lines: OfferLine[];
  files: OfferFile[];
  /** The quality documents staff can ask for, and those the customer asked for; absent while quote.quality_docs is off. */
  documents?: { available: QualityDoc[]; requested: QualityDoc[] };
  requests: PartnerRequestView[];
  /** Per language the texts of the mail and of its reminder; the link is filled in when the mail is sent. */
  mails: Record<string, { subject: string; text: string; reminder_subject: string; reminder_text: string }>;
}

export interface PartnerSampleResult {
  v: 1;
  ok: true;
  url: string;
}

export interface PartnerCostDone {
  v: 1;
  ok: true;
  id: string;
  /** failed: the request is stored, the mail did not go out. */
  status: 'sent' | 'failed' | 'cancelled';
}

export type PartnerCostResult = PartnerCostState | PartnerSampleResult | PartnerCostDone | MarginRulesState;

/** Operations of an ADMIN only; the others are open to staff. */
export const PARTNER_COST_ADMIN_OPS: readonly PartnerCostBody['op'][] = ['sample', 'margin', 'save_margin'];

type Obj = Record<string, unknown>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const isId = (x: unknown): x is string => typeof x === 'string' && UUID_RE.test(x);
const isInt = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const isText = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;
const keysAre = (x: Obj, keys: readonly string[]): boolean => Object.keys(x).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(x, k));
const isFileIds = (x: unknown): x is string[] => Array.isArray(x) && x.length <= LIMITS.files && x.every((f) => isText(f, 120)) && new Set(x).size === x.length;

/** 1 to 5 different quantities in ascending order. */
export function areQuantities(x: unknown): x is number[] {
  return Array.isArray(x) && x.length >= 1 && x.length <= LIMITS.quantities && x.every((q, i) => isInt(q, 1, LIMITS.quantity) && (i === 0 || q > x[i - 1]));
}

function isAskLine(x: unknown): boolean {
  return (
    isObj(x) &&
    keysAre(x, ['line_no', 'name', 'material', 'thickness', 'finish', 'tolerance', 'note', 'quantities', 'files']) &&
    isInt(x.line_no, 1, 10_000) &&
    isText(x.name, LIMITS.text) &&
    x.name.trim() !== '' &&
    [x.material, x.thickness, x.finish, x.tolerance].every((t) => isText(t, LIMITS.text)) &&
    isText(x.note, LIMITS.lineNote) &&
    areQuantities(x.quantities) &&
    isFileIds(x.files)
  );
}

export function isPartnerCostBody(x: unknown): x is PartnerCostBody {
  if (!isObj(x) || x.v !== 1) return false;
  switch (x.op) {
    case 'load':
      return keysAre(x, ['v', 'op', 'rfq_id']) && isId(x.rfq_id);
    case 'sample':
    case 'margin':
      return keysAre(x, ['v', 'op']);
    case 'save_margin':
      return (
        keysAre(x, ['v', 'op', 'margin_percent', 'min_order_value', 'currency']) &&
        (x.margin_percent === null || isMarginPercent(x.margin_percent)) &&
        (x.min_order_value === null || isMinimum(x.min_order_value)) &&
        x.currency === 'EUR'
      );
    case 'cancel':
      return keysAre(x, ['v', 'op', 'id']) && isId(x.id);
    case 'ask':
      return (
        keysAre(x, ['v', 'op', 'id', 'rfq_id', 'partner_id', 'language', 'remind', 'files_checked', 'lines', 'files', ...('documents' in x ? ['documents'] : [])]) &&
        (!('documents' in x) || (Array.isArray(x.documents) && qualityDocsOf(x.documents).length === x.documents.length)) &&
        [x.id, x.rfq_id, x.partner_id].every(isId) &&
        PARTNER_LANGUAGES.includes(x.language as string) &&
        typeof x.remind === 'boolean' &&
        typeof x.files_checked === 'boolean' &&
        Array.isArray(x.lines) &&
        x.lines.length >= 1 &&
        x.lines.length <= LIMITS.lines &&
        x.lines.every(isAskLine) &&
        new Set((x.lines as Array<{ line_no: number }>).map((l) => l.line_no)).size === x.lines.length &&
        isFileIds(x.files)
      );
    default:
      return false;
  }
}

/** Shape of an answer the dashboard accepts (the page renders every text as text). */
export function isPartnerCostState(x: unknown): x is PartnerCostState {
  return isObj(x) && x.v === 1 && x.ok === true && typeof x.enabled === 'boolean' && isObj(x.mails) && [x.partners, x.lines, x.files, x.requests].every(Array.isArray);
}

export function isPartnerSampleResult(x: unknown): x is PartnerSampleResult {
  return isObj(x) && x.v === 1 && x.ok === true && typeof x.url === 'string' && /^https?:\/\//.test(x.url);
}

export function isMarginRulesState(x: unknown): x is MarginRulesState {
  return (
    isObj(x) &&
    x.v === 1 &&
    x.ok === true &&
    [x.margin_percent, x.min_order_value].every((n) => n === null || typeof n === 'number') &&
    x.currency === 'EUR' &&
    typeof x.special_rules === 'number'
  );
}

export function isPartnerCostDone(x: unknown): x is PartnerCostDone {
  return isObj(x) && x.v === 1 && x.ok === true && isId(x.id) && (x.status === 'sent' || x.status === 'failed' || x.status === 'cancelled');
}

const LEGAL_FORM_RE = /[\s,]+(?:gmbh(?:\s*&\s*co\.?\s*kg)?|ag|kg|ug|bv|b\.v\.|nv|n\.v\.|sarl|s\.a\.r\.l\.|sas|srl|s\.r\.l\.|spa|s\.p\.a\.|sl|s\.l\.|sa|s\.a\.|ltd\.?|limited|llc|inc\.?|ab|as|a\/s|aps|oy|oyj|kft|zrt|s\.r\.o\.|a\.s\.|sp\.\s*z\s*o\.?\s*o\.?|lda|ike|epe|ae)$/i;

function words(text: string): string {
  return ` ${text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
}

/** Last names that are ordinary words of a part text ("RAL 9005 schwarz"); alone they are not taken for a person. */
const PART_WORDS = new Set('stahl eisen kupfer silber gold blech metall schwarz weiss weiß grau grün gruen blau braun roth steel iron copper silver metal black white grey gray green blue brown sharp short long round flat cross'.split(' '));

/** The names of a customer that a partner text must not hold: the company, also without its legal form, the full name of
 *  the contact, and his last name alone from 4 letters on. A short company name without its legal form and a last name out
 *  of PART_WORDS are left out: they may be ordinary words. */
export function customerNames(c: { company?: string | null; first_name?: string | null; last_name?: string | null }): string[] {
  const company = (c.company ?? '').trim();
  const core = company.replace(LEGAL_FORM_RE, '').trim();
  const contact = c.first_name?.trim() && c.last_name?.trim() ? `${c.first_name.trim()} ${c.last_name.trim()}` : '';
  const last = (c.last_name ?? '').trim();
  const alone = last.replace(/[^\p{L}]/gu, '').length >= 4 && !PART_WORDS.has(last.toLowerCase()) ? last : '';
  return [...new Set([company, core.length >= 6 ? core : '', contact, alone])].filter((n) => words(n).trim().length >= 3);
}

const DATE_RE = /(?<![\d./-])\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}(?![\d./-]*\d)/g;
// A national phone number: a 0 before another digit, not inside a number or after a decimal point.
const NATIONAL_RE = /(?<![\p{L}\d.,]|\d[/-])0[1-9][\d ()/.-]{5,}\d/gu;

/** 8 digits or more in groups, or 10 in one piece: a shorter single piece is more likely a drawing number. */
function hasNationalNumber(text: string): boolean {
  for (const m of text.replace(DATE_RE, ' ').matchAll(NATIONAL_RE)) {
    const digits = m[0].replace(/\D/g, '').length;
    if (digits >= (digits === m[0].length ? 10 : 8)) return true;
  }
  return false;
}

/** Why a text may not go to a partner, or null: an e-mail address, a web address, a phone number or the customer's name.
 *  A help for staff, not a proof: a national number without a leading 0, or a name spelled another way, is not found. */
export function customerDataIn(text: string, names: readonly string[]): 'contact' | 'name' | null {
  const t = text.normalize('NFKC');
  if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(t) || /\bhttps?:\/\/|\bwww\.\S/i.test(t) || DOMAIN.test(t)) return 'contact';
  // An international phone number: + or 00, a country code (never 0, so '+0.1/-0.05' stays a tolerance), 9 digits or more.
  for (const m of t.matchAll(/(?:\+|\b00)\s*[1-9][\d\s()/.-]{7,}/g)) if (m[0].replace(/\D/g, '').length >= 9) return 'contact';
  if (hasNationalNumber(t)) return 'contact';
  const plain = words(t);
  return names.some((n) => plain.includes(words(n))) ? 'name' : null;
}

/** A prefilled text without what customerDataIn() refuses; staff see the result and may add to it. */
export function withoutCustomerData(text: string, names: readonly string[]): string {
  return text
    .split('\n')
    .filter((line) => customerDataIn(line, names) === null)
    .join('\n')
    .trim();
}
