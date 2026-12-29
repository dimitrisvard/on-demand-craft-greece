// Cards of the quote Workflow: the approval card of a quote draft (verbs approve, reject; edits are made on the
// dashboard and travel with 'approve'), its reminder and later rounds, the reply-confirmation card (kind 'reply',
// verbs won, lost, counter, ignore) and the notices without buttons (shadow draft, reply notice, quote sent).
//
// Rules
//   - Business fields only: RFQ number and version, company and country, number of lines and manual lines, totals,
//     margin range, partner cost with margin and price per line (staff only: the card goes to the owner's chat and the
//     Approvals page, never to a customer or partner), similar-quote counts with the three quotes most alike,
//     the number of model notes (never their text), page count, the masked
//     sender of a reply, the classified outcome with its confidence and the reply's thread and sender checks.
//     Never an e-mail text, a full address, the model's notes or summary, or a token.
//   - "Open" goes to the approvals page of the run (/dashboard/approvals?run=<run_id>).

import { marginOf, percentText } from '../../../../shared/src/business/partner-cost';
import { QUALITY_DOC_NAMES } from '../../../../shared/src/business/quality-docs';
import { lineOffer, optionProblem, STANDARD_WORKING_DAYS, type StoredChoice } from '../../../../shared/src/business/quote-options';
import type { PricingV1 } from '../../pricing/types';
import { CARD_LINES_MAX, CARD_VALUE_MAX, cardOpenUrl, type CardFlag, type CardV1 } from './index';

export const QUOTE_VERBS = ['approve', 'reject'] as const;
export const REPLY_VERBS = ['won', 'lost', 'counter', 'ignore'] as const;

/** Outcome of a reply verb ('ignore' keeps the quote waiting). */
export const REPLY_VERB_OUTCOME: Readonly<Record<string, 'won' | 'lost' | 'counter_offer' | 'ignore'>> = Object.freeze({
  won: 'won',
  lost: 'lost',
  counter: 'counter_offer',
  ignore: 'ignore',
});

export interface QuoteCardInput {
  run_id: string;
  site_origin: string;
  rfq_number: string;
  version: number;
  company: string | null;
  country: string | null;
  pricing: PricingV1;
  notes: { assumptions: number; risks: number; suggestions: number; injection_suspected: boolean } | null;
  similar: { lines: number; won: number; lost: number };
  pdf_pages: number;
  /** Last valid day of the offer (YYYY-MM-DD). */
  valid_until?: string;
  /** What goes out after the quote when the customer does not answer: days after the send, the closing question. */
  follow_ups?: { days: number[]; closing: boolean; confirm: boolean };
  /** 'reminder' after the first wait, 'incomplete' when an approval left lines without a price, 'repriced' when a partner's
   *  cost changed the prices before the approval came, 'outdated' when the offer ran out before it was sent. */
  variant?: 'first' | 'reminder' | 'incomplete' | 'repriced' | 'outdated';
}

function money(n: number | null): string {
  return n === null ? 'open' : `EUR ${n.toFixed(2)}`;
}

function percentRange(values: number[]): string | null {
  if (!values.length) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const f = (x: number) => `${Math.round(x * 1000) / 10}`;
  return lo === hi ? `${f(lo)} %` : `${f(lo)}-${f(hi)} %`;
}

function companyTitle(company: string | null, country: string | null): string {
  const name = (company ?? '').trim() || 'unknown company';
  const c = (country ?? '').trim();
  return c ? `${name} (${c})` : name;
}

/** e.g. 'day 2, 5 and 10 without an answer, then one closing question; sent with this approval'. */
function followUpLine(f: NonNullable<QuoteCardInput['follow_ups']>): string {
  const days = f.days.map(String);
  const list = days.length > 1 ? `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]}` : days[0];
  return `day ${list} without an answer${f.closing ? ', then one closing question' : ''}; ${f.confirm ? 'each waits for your tap' : 'covered by this approval'}`;
}

/** ': EUR 11.00 at 10 pcs, won; ...': the three past quotes most like a line of this one, each quote once. */
function mostAlike(p: PricingV1): string {
  const seen = new Set<string>();
  const top = (p.similar ?? [])
    .flatMap((s) => s.hits)
    .sort((a, b) => b.score - a.score)
    .filter((h) => !seen.has(h.quote_workflow_id) && seen.add(h.quote_workflow_id))
    .slice(0, 3);
  return top.length ? `: ${top.map((h) => `${money(h.unit_price_eur)}${h.qty ? ` at ${h.qty} pcs` : ''}, ${h.outcome.replace('_', ' ')}`).join('; ')}` : '';
}

const COST_ROWS_MAX = 5;
/** Leaves room for the words about the lines that did not fit. */
const COST_ROW_CHARS = CARD_VALUE_MAX - 30;

/** Cost, margin and price per line, once the margin rule priced one of them; the margin is that of the price on the quote. */
function costLines(p: PricingV1, room: number): CardV1['lines'] {
  if (!p.lines.some((l) => l.partner_price)) return [];
  const entries = p.lines.filter((l) => !l.document).map((l) => {
    const cost = l.partner_cost?.unit_cost;
    const margin = cost !== undefined && l.unit_price !== null ? marginOf(l.unit_price, cost) : null;
    return { no: l.line_no, value: [`cost ${cost === undefined ? 'not known' : `EUR ${cost}`}`, ...(margin === null ? [] : [`margin ${percentText(margin)}`]), `price ${money(l.unit_price)}`].join(' · ') };
  });
  const max = Math.max(1, Math.min(COST_ROWS_MAX, room));
  if (entries.length <= max) return entries.map((e) => ({ label: `Line ${e.no}`, value: e.value }));
  // More lines than rows: several lines in one row, the rest on the dashboard.
  const rows: string[] = [];
  let used = 0;
  for (const e of entries) {
    const text = `${e.no}: ${e.value}`;
    const last = rows.length - 1;
    if (last >= 0 && rows[last].length + text.length + 2 <= COST_ROW_CHARS) rows[last] += `; ${text}`;
    else if (rows.length < max) rows.push(text);
    else break;
    used += 1;
  }
  if (used < entries.length) rows[rows.length - 1] += `; ${entries.length - used} more on the dashboard`;
  return rows.map((value) => ({ label: 'Cost per line', value }));
}

/** 'line 1: 40 pcs EUR 9.10, 100 pcs EUR 8.20, express 7 days from EUR 11.38': what the customer can choose. */
function choicesLine(p: PricingV1): string | null {
  const texts = p.lines.flatMap((l) => {
    if (!l.options?.offered) return [];
    const o = lineOffer(l);
    const other = o.options.filter((x) => x.speed === 'standard' && x.qty !== o.qty).map((x) => `${x.qty} pcs ${money(x.unit_price)}`);
    const fast = o.options.filter((x) => x.speed === 'express');
    if (fast.length) other.push(`express ${fast[0].days} days from ${money(Math.min(...fast.map((x) => x.unit_price)))}`);
    return other.length ? [`line ${l.line_no}: ${other.join(', ')}`] : [];
  });
  if (!texts.length) return null;
  const all = texts.join('; ');
  return all.length <= CARD_VALUE_MAX ? all : `${texts.length} lines with further quantities or express; see the dashboard`;
}

/** 'Dimensional report with photos EUR 40.00; First-part inspection report open': the documents on the quote. */
function documentsLine(p: PricingV1): string | null {
  const texts = p.lines.flatMap((l) => (l.document ? [`${QUALITY_DOC_NAMES[l.document]} ${l.unit_price === null ? 'open' : money(l.unit_price)}`] : []));
  const missing = (p.documents?.requested ?? []).filter((k) => !p.lines.some((l) => l.document === k));
  if (missing.length) texts.push(`asked for but not on this quote: ${missing.map((k) => QUALITY_DOC_NAMES[k]).join(', ')}`);
  return texts.length ? texts.join('; ').slice(0, CARD_VALUE_MAX) : null;
}

/** Notice rows of an accepted quote with choices. */
export function choiceLines(c: StoredChoice | null): CardV1['lines'] {
  if (!c) return [];
  const all = c.lines.map((l) => `line ${l.line_no}: ${l.qty} pcs ${l.speed} at ${money(l.unit_price)}`).join('; ');
  return [
    { label: c.picked ? 'Chosen' : 'Ordered as requested', value: all.length <= CARD_VALUE_MAX ? all : `${c.lines.length} lines; see the order` },
    { label: 'Total net', value: money(c.total_net) },
    { label: 'Delivery', value: c.delivery_date },
  ];
}

const GEOMETRY_REASONS = new Set(['geometry_missing', 'cad_failed', 'cad_pending', 'flat_unchecked', 'inline_too_large', 'flat_size_missing', 'bbox_or_volume_missing']);

/** Approval card of a quote draft. */
export function quoteCard(i: QuoteCardInput): CardV1 {
  const p = i.pricing;
  const manual = p.manual_lines.length;
  const geometryMissing = p.lines.filter((l) => l.unit_price === null && l.manual_reasons.some((r) => GEOMETRY_REASONS.has(r))).length;
  const margins = percentRange(p.lines.map((l) => (l.partner_price ? null : l.margin_pct)).filter((m): m is number => typeof m === 'number'));
  const prefix = i.variant === 'reminder' ? 'Reminder: quote draft' : i.variant === 'incomplete' ? 'Quote incomplete' : i.variant === 'repriced' ? 'New prices: quote draft' : i.variant === 'outdated' ? 'New date: quote draft' : 'Quote draft';
  const wrong = p.lines.flatMap((l) => (optionProblem(l) ? [`line ${l.line_no}: ${optionProblem(l)}`] : []));
  const lines: CardV1['lines'] = [
    { label: 'Offer', value: `${i.rfq_number} v${i.version}` },
    { label: 'Lines', value: `${p.lines.length}${manual ? ` (${manual} without price)` : ''}` },
    // What to do and what the approval covers stand near the top: a card keeps its first CARD_LINES_MAX rows only.
    ...(i.variant === 'incomplete' ? [{ label: 'Action', value: wrong.length ? `Correct the choices on the dashboard, then approve (${wrong.join('; ')})`.slice(0, CARD_VALUE_MAX) : 'Set the missing prices and shipping on the dashboard, then approve' }] : []),
    ...(i.variant === 'outdated' ? [{ label: 'Action', value: `The offer had run out before it was sent, so nothing went out. It is dated today now${i.valid_until ? ` and valid until ${i.valid_until}` : ''}. Check it, then approve` }] : []),
    ...(i.variant === 'repriced' ? [{ label: 'Action', value: "A partner's cost changed the prices after the last card, so nothing was sent. Check them, then approve" }] : []),
    ...(i.follow_ups?.days.length ? [{ label: 'Follow-ups', value: followUpLine(i.follow_ups) }] : []),
    { label: 'Subtotal', value: money(p.subtotal) },
    { label: 'Shipping', value: money(p.shipping) },
  ];
  if (p.min_order_surcharge) lines.push({ label: 'Minimum order surcharge', value: money(p.min_order_surcharge) });
  lines.push({ label: 'Total net', value: p.complete ? money(p.total_net) : 'open (prices missing)' });
  const costsAt = lines.length;
  const choices = choicesLine(p);
  if (choices) lines.push({ label: 'Choices', value: choices });
  const documents = documentsLine(p);
  if (documents) lines.push({ label: 'Documents', value: documents });
  if (margins) lines.push({ label: 'Margin', value: margins });
  lines.push({ label: 'Similar quote lines', value: `${i.similar.lines} (won ${i.similar.won}, lost ${i.similar.lost})${mostAlike(p)}` });
  if (i.notes) lines.push({ label: 'Model notes', value: `${i.notes.assumptions} assumptions, ${i.notes.risks} risks, ${i.notes.suggestions} suggestions` });
  if (geometryMissing) lines.push({ label: 'Geometry', value: `${geometryMissing} line(s) without CAD result` });
  if (p.vat.mode === 'to_be_confirmed') lines.push({ label: 'VAT', value: 'to be confirmed (customer in Greece)' });
  lines.push({ label: 'PDF', value: `${i.pdf_pages} page(s)${i.valid_until ? `, valid until ${i.valid_until}` : ''}` });
  lines.splice(costsAt, 0, ...costLines(p, CARD_LINES_MAX - lines.length));
  const flags: CardFlag[] = [];
  if (manual || !p.complete) flags.push('manual_lines');
  if (i.notes?.injection_suspected) flags.push('injection_suspected');
  return {
    v: 1,
    kind: 'quote',
    run_id: i.run_id,
    title: `${prefix} ${i.rfq_number} v${i.version} · ${companyTitle(i.company, i.country)}`,
    lines,
    flags,
    allowed_verbs: [...QUOTE_VERBS],
    open_url: cardOpenUrl(i.site_origin, i.run_id),
  };
}

export interface ReplyCardInput {
  run_id: string;
  site_origin: string;
  rfq_number: string;
  version: number;
  /** maskEmail() of the reply's From address (never the full address). */
  sender_masked: string | null;
  outcome: string;
  confidence: number;
  /** Thread and sender checks of the reply (quote Workflow step reply-check). */
  checks?: { in_thread: boolean; sender_authenticated: boolean; sender_is_contact: boolean };
  /** The reply text carries a delimiter of the model's data blocks. */
  injection_suspected?: boolean;
  reminder?: boolean;
  /** The model did not read this reply (monthly AI cost cap): outcome and confidence mean nothing. */
  unread?: boolean;
  /** The quote has choices: an order from this card takes none of them. */
  choices?: boolean;
}

function pct(n: number): string {
  return `${Math.round(Math.min(1, Math.max(0, n)) * 100)} %`;
}

const yesNo = (v: boolean): string => (v ? 'yes' : 'no');

/** Reply-confirmation card (kind 'reply'): a human decides what the customer's reply means. Flags: low_confidence
 *  below 0.8, dmarc_fail when the sender is not authenticated, injection_suspected; the checks are one line. */
export function quoteReplyCard(i: ReplyCardInput): CardV1 {
  const lines: CardV1['lines'] = [
    { label: 'Offer', value: `${i.rfq_number} v${i.version}` },
    { label: 'Sender', value: i.sender_masked ?? 'unknown' },
    { label: 'Classified', value: i.unread ? 'not read: the monthly AI cost cap is reached. Read the reply in the mailbox, then decide here' : `${i.outcome} (${pct(i.confidence)})` },
  ];
  if (i.checks) {
    lines.push({ label: 'Checks', value: `reply to our e-mail: ${yesNo(i.checks.in_thread)} · sender authenticated: ${yesNo(i.checks.sender_authenticated)} · RFQ contact: ${yesNo(i.checks.sender_is_contact)}` });
  }
  if (i.choices) lines.push({ label: 'Choices', value: `'Won' orders the requested quantities with standard delivery (${STANDARD_WORKING_DAYS} working days). If the customer names another quantity or express, create the order on the request page first` });
  const flags: CardFlag[] = [];
  if (!i.unread && i.confidence < 0.8) flags.push('low_confidence');
  if (i.checks && !i.checks.sender_authenticated) flags.push('dmarc_fail');
  if (i.injection_suspected) flags.push('injection_suspected');
  return {
    v: 1,
    kind: 'reply',
    run_id: i.run_id,
    title: `${i.reminder ? 'Reminder: ' : ''}${i.rfq_number} reply · ${i.unread ? 'not classified' : `classified ${i.outcome} (${pct(i.confidence)})`}`,
    lines,
    flags,
    allowed_verbs: [...REPLY_VERBS],
    open_url: cardOpenUrl(i.site_origin, i.run_id),
  };
}

export interface QuoteNoticeInput {
  run_id: string;
  site_origin: string;
  rfq_number: string;
  version: number;
  company: string | null;
  country: string | null;
  /** One business line, e.g. 'Draft ready (shadow mode): nothing was sent'. */
  text: string;
  /** Extra lines (label, value). */
  lines?: CardV1['lines'];
  kind?: 'quote' | 'reply';
}

/** A notice without buttons (no token is issued for it). */
export function quoteNotice(i: QuoteNoticeInput): CardV1 {
  return {
    v: 1,
    kind: i.kind ?? 'quote',
    run_id: i.run_id,
    title: `${i.rfq_number} v${i.version} · ${companyTitle(i.company, i.country)}`,
    lines: [{ label: 'Status', value: i.text }, ...(i.lines ?? [])],
    flags: [],
    allowed_verbs: [],
    open_url: cardOpenUrl(i.site_origin, i.run_id),
  };
}
