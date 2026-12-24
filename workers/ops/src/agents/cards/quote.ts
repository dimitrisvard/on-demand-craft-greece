// Cards of the quote Workflow: the approval card of a quote draft (verbs approve, reject; edits are made on the
// dashboard and travel with 'approve'), its reminder and later rounds, the reply-confirmation card (kind 'reply',
// verbs won, lost, counter, ignore) and the notices without buttons (shadow draft, reply notice, quote sent).
//
// Rules
//   - Business fields only: RFQ number and version, company and country, number of lines and manual lines, totals,
//     margin range, similar-quote counts, the number of model notes (never their text), page count, the masked
//     sender of a reply, the classified outcome with its confidence and the reply's thread and sender checks.
//     Never an e-mail text, a full address, the model's notes or summary, or a token.
//   - "Open" goes to the approvals page of the run (/dashboard/approvals?run=<run_id>).

import type { PricingV1 } from '../../pricing/types';
import { cardOpenUrl, type CardFlag, type CardV1 } from './index';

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
  /** What goes out after the quote when the customer does not answer: days after the send, the closing question. */
  follow_ups?: { days: number[]; closing: boolean; confirm: boolean };
  /** 'reminder' after the first wait, 'incomplete' when an approval left lines without a price. */
  variant?: 'first' | 'reminder' | 'incomplete';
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

const GEOMETRY_REASONS = new Set(['geometry_missing', 'cad_failed', 'cad_pending', 'inline_too_large', 'flat_size_missing', 'bbox_or_volume_missing']);

/** Approval card of a quote draft. */
export function quoteCard(i: QuoteCardInput): CardV1 {
  const p = i.pricing;
  const manual = p.manual_lines.length;
  const geometryMissing = p.lines.filter((l) => l.unit_price === null && l.manual_reasons.some((r) => GEOMETRY_REASONS.has(r))).length;
  const margins = percentRange(p.lines.map((l) => l.margin_pct).filter((m): m is number => typeof m === 'number'));
  const prefix = i.variant === 'reminder' ? 'Reminder: quote draft' : i.variant === 'incomplete' ? 'Quote incomplete' : 'Quote draft';
  const lines: CardV1['lines'] = [
    { label: 'Offer', value: `${i.rfq_number} v${i.version}` },
    { label: 'Lines', value: `${p.lines.length}${manual ? ` (${manual} without price)` : ''}` },
    { label: 'Subtotal', value: money(p.subtotal) },
    { label: 'Shipping', value: money(p.shipping) },
  ];
  if (p.min_order_surcharge) lines.push({ label: 'Minimum order surcharge', value: money(p.min_order_surcharge) });
  lines.push({ label: 'Total net', value: p.complete ? money(p.total_net) : 'open (prices missing)' });
  if (margins) lines.push({ label: 'Margin', value: margins });
  lines.push({ label: 'Similar quote lines', value: `${i.similar.lines} (won ${i.similar.won}, lost ${i.similar.lost})` });
  if (i.notes) lines.push({ label: 'Model notes', value: `${i.notes.assumptions} assumptions, ${i.notes.risks} risks, ${i.notes.suggestions} suggestions` });
  if (geometryMissing) lines.push({ label: 'Geometry', value: `${geometryMissing} line(s) without CAD result` });
  if (p.vat.mode === 'to_be_confirmed') lines.push({ label: 'VAT', value: 'to be confirmed (customer in Greece)' });
  if (i.variant === 'incomplete') lines.push({ label: 'Action', value: 'Set the missing prices and shipping on the dashboard, then approve' });
  lines.push({ label: 'PDF', value: `${i.pdf_pages} page(s)` });
  if (i.follow_ups?.days.length) lines.splice(2, 0, { label: 'Follow-ups', value: followUpLine(i.follow_ups) });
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
