// May this customer be asked about this order (roadmap WP 7.4)? Read twice: before the card and again when the approved
// mail goes out.
//
// The request for a rating (WP 7.5) goes first, always. The question about a case study comes only when that request is
// settled (sent at least a day ago, skipped, failed, its card rejected or run out) or cannot come any more. The other way
// round, a rating is not asked for within a day of this question (orders/index.ts, askedRecently). So one customer never
// gets both on the same day, also when they are about two orders.
//
// The question after a lost or expired quote (WP 2.3) counts as well: within a day of it neither of the two is asked
// (quoteQuestionRecently), and within a day of one of them it does not go out by itself but waits as a card for the owner
// (workflows/quote.ts, drafts/quote-follow-up.ts, questionRecently).
//
// The reorder reminder (WP 4.4, sent since WP 8.1) asks for something too. It gives way to all of them and to a reminder about
// another order: it waits a day (orders/index.ts, mailedRecently), and none of them follows it within a day.
//
// never   the order is not asked about at all; the reason is stored
//   order_missing, cancelled, no_recipient, nda (an accepted non-disclosure agreement belongs to the request), no_facts
//   (material and process are both unknown), low_rating (three stars or fewer), mail_trouble (a mail about the order
//   bounced or was reported as spam), no_consent (objection to mails that ask for something), unsubscribed,
//   asked_before (this address said no, took a consent back, or never answered)
// wait    looked at again by a later sweep
//   not_delivered, review_first, customer_mail (a mail of the customer since the delivery that nobody has dealt with),
//   other_question (a card about another order of this address waits, or a quote of this address ended within a day)
// notes   what the owner should look at before he approves: there is no table of complaints, so mails and a comment
//   since the delivery are named

import { consentEmail } from '../../../shared/src/business/consent';
import { readFlag } from '../agents/flags';
import type { Db, Filter } from '../db/postgrest';
import { getDraft } from '../drafts/store';
import type { OpsEnv } from '../env';
import { withdrawn } from '../orders/consent';
import { ORDER_FLAG, orderSettings, type OrderFacts } from '../orders/facts';
import { orderMail } from '../orders/rows';
import { studyFacts } from './facts';
import type { CaseStudyRow } from './rows';

export const DAY_MS = 86_400_000;
/** As LATE_MS of orders/index.ts: a rating is asked for this long after its day. */
const REVIEW_LATE_MS = 30 * DAY_MS;

export type Never = 'order_missing' | 'cancelled' | 'no_recipient' | 'nda' | 'no_facts' | 'low_rating' | 'mail_trouble' | 'no_consent' | 'unsubscribed' | 'asked_before';
export type Wait = 'not_delivered' | 'review_first' | 'customer_mail' | 'other_question';
export type Verdict = { ok: true; notes: string[] } | { ok: false; never: Never } | { ok: false; wait: Wait };

const never = (reason: Never): Verdict => ({ ok: false, never: reason });
const wait = (reason: Wait): Verdict => ({ ok: false, wait: reason });

export async function hasNda(db: Db, rfqId: string | null): Promise<boolean> {
  return rfqId !== null && (await db.select('nda_requests', { columns: 'rfq_id', filters: [['rfq_id', 'eq', rfqId]], limit: 1 })).length > 0;
}

/** The mails about an order that ask for something. */
const ASKS = ['review_request', 'reorder_reminder'] as const;

/** True when the request for a rating is settled, or this customer can no longer get one (rules in the header). */
async function reviewSettled(env: OpsEnv, db: Db, order: OrderFacts, now: Date): Promise<boolean> {
  const row = await orderMail(db, order.id, 'review_request');
  if (row?.status === 'skipped' || row?.status === 'failed') return true;
  if (row?.status === 'sent') return !(await sentSince(db, [order.id], ['review_request'], new Date(now.getTime() - DAY_MS)));
  if (row?.status === 'waiting') {
    const draft = row.draft_id ? await getDraft(db, row.draft_id) : null;
    return !draft || draft.status === 'rejected' || draft.status === 'expired';
  }
  const flag = await readFlag(env, ORDER_FLAG);
  const days = orderSettings(flag).review_after_days;
  if (!flag.enabled || days === null) return true;
  // The rating follows the mail about the delivery (orders/index.ts, due()).
  const delivered = await orderMail(db, order.id, 'order_delivered');
  if (!delivered) return true;
  const from = Math.max(Date.parse(delivered.created_at), Date.parse(order.delivered_at ?? '') || 0);
  return now.getTime() > from + days * DAY_MS + REVIEW_LATE_MS;
}

async function sentSince(db: Db, orderIds: readonly string[], kinds: readonly (typeof ASKS)[number][], since: Date): Promise<boolean> {
  if (orderIds.length === 0) return false;
  return (await db.select('order_mails', { columns: 'id', filters: [['kind', 'in', [...kinds]], ['status', 'eq', 'sent'], ['order_id', 'in', [...orderIds]], ['sent_at', 'gte', since.toISOString()]], limit: 1 })).length > 0;
}

/** Other orders whose mails go to the same address: those of the same customer and those of his requests. */
async function ordersOf(db: Db, email: string): Promise<string[]> {
  const ids = async (table: string, column: string): Promise<string[]> => (await db.select<{ id: string }>(table, { columns: 'id', filters: [[column, 'ilike', email]], limit: 100 })).map((r) => r.id);
  const [rfqs, customers] = [await ids('rfqs', 'contact_email'), await ids('customers', 'email')];
  const out = new Set<string>();
  for (const [column, list] of [['rfq_id', rfqs], ['customer_id', customers]] as const) {
    if (list.length === 0) continue;
    for (const o of await db.select<{ id: string }>('orders', { columns: 'id', filters: [[column, 'in', list]], limit: 200 })) out.add(o.id);
  }
  return [...out];
}

/** A question about a case study went to this address within a day before `now`. */
export async function askedRecently(db: Db, email: string | null, now: Date): Promise<boolean> {
  const address = consentEmail(email ?? '');
  if (!address) return false;
  return (await db.select('case_studies', { columns: 'id', filters: [['email', 'eq', address], ['asked_at', 'gte', new Date(now.getTime() - DAY_MS).toISOString()]], limit: 1 })).length > 0;
}

/** A reorder reminder went to this address within a day before `now`. */
export async function remindedRecently(db: Db, email: string | null, now: Date): Promise<boolean> {
  const address = consentEmail(email ?? '');
  return address !== null && sentSince(db, await ordersOf(db, address), ['reorder_reminder'], new Date(now.getTime() - DAY_MS));
}

/** One of the questions about an order, or a reorder reminder, went to this address within a day before `now`. */
export async function questionRecently(db: Db, email: string | null, now: Date): Promise<boolean> {
  const address = consentEmail(email ?? '');
  if (!address) return false;
  return (await askedRecently(db, address, now)) || sentSince(db, await ordersOf(db, address), ASKS, new Date(now.getTime() - DAY_MS));
}

/** A quote of this address was lost or expired within a day before `now`, so the question about the reason goes out about
 *  now, or the owner sent it from its card within that day. */
export async function quoteQuestionRecently(db: Db, email: string | null, now: Date): Promise<boolean> {
  const address = consentEmail(email ?? '');
  if (!address) return false;
  const customers = (await db.select<{ id: string }>('customers', { columns: 'id', filters: [['email', 'ilike', address]], limit: 20 })).map((r) => r.id);
  const newest = async (filter: Filter): Promise<string[]> => (await db.select<{ id: string }>('rfqs', { columns: 'id', filters: [filter], order: [{ column: 'created_at', ascending: false }], limit: 40 })).map((r) => r.id);
  const rfqs = [...new Set([...(await newest(['contact_email', 'ilike', address])), ...(customers.length > 0 ? await newest(['customer_id', 'in', customers]) : [])])];
  if (rfqs.length === 0) return false;
  const since = new Date(now.getTime() - DAY_MS).toISOString();
  if ((await db.select('quote_workflows', { columns: 'id', filters: [['rfq_id', 'in', rfqs], ['status', 'in', ['lost', 'expired']], ['last_event_at', 'gte', since]], limit: 1 })).length > 0) return true;
  return (await db.select('drafts', { columns: 'id', filters: [['channel', 'eq', 'quote_follow_up'], ['status', 'eq', 'sent'], ['subject_id', 'in', rfqs], ['finished_at', 'gte', since]], limit: 1 })).length > 0;
}

/** Whether a mail about an order that asks for something must wait, because another one went to this address within a day. */
export async function mailedRecently(db: Db, kind: (typeof ASKS)[number], email: string | null, now: Date): Promise<'case_study_asked_today' | 'quote_question_today' | 'reorder_reminder_today' | 'other_question_today' | null> {
  if (kind === 'reorder_reminder' && (await questionRecently(db, email, now))) return 'other_question_today';
  if (kind === 'review_request' && (await askedRecently(db, email, now))) return 'case_study_asked_today';
  if (kind === 'review_request' && (await remindedRecently(db, email, now))) return 'reorder_reminder_today';
  return (await quoteQuestionRecently(db, email, now)) ? 'quote_question_today' : null;
}

async function mailTrouble(db: Db, orderId: string): Promise<boolean> {
  const refs = (await db.select<{ provider_ref: string | null }>('order_mails', { columns: 'provider_ref', filters: [['order_id', 'eq', orderId]], limit: 20 })).flatMap((m) => (m.provider_ref ? [m.provider_ref] : []));
  if (refs.length === 0) return false;
  return (await db.select('business_events', { columns: 'id', filters: [['type', 'in', ['mail_bounced', 'mail_complained']], ['subject_type', 'eq', 'mail'], ['subject_id', 'in', refs]], limit: 1 })).length > 0;
}

/** A mail nobody has dealt with; a new request (rfq_created, attached) is no problem with this order. */
const OPEN_MAIL: readonly string[] = ['received', 'parsed', 'needs_review', 'failed'];
const NO_MATTER: readonly string[] = ['auto_reply', 'spam'];

export async function eligible(env: OpsEnv, db: Db, order: OrderFacts | null, now: Date, own: CaseStudyRow | null = null): Promise<Verdict> {
  if (!order) return never('order_missing');
  if (order.status === 'cancelled') return never('cancelled');
  if (order.shipping_status !== 'delivered' || !order.delivered_at) return wait('not_delivered');
  const address = consentEmail(order.email ?? '');
  if (!order.email || !address) return never('no_recipient');
  if (await hasNda(db, order.rfq_id)) return never('nda');
  const facts = await studyFacts(db, order);
  if (facts.materials.length === 0 && facts.processes.length === 0) return never('no_facts');

  const [review] = await db.select<{ rating: number; comment: string | null }>('order_reviews', { columns: 'rating,comment', filters: [['order_id', 'eq', order.id]], limit: 1 });
  if (review && review.rating <= 3) return never('low_rating');
  if (await mailTrouble(db, order.id)) return never('mail_trouble');
  if (await withdrawn(db, address)) return never('no_consent');
  if ((await db.select('marketing_subscribers', { columns: 'id', filters: [['email', 'ilike', address], ['status', 'eq', 'unsubscribed']], limit: 1 })).length > 0) return never('unsubscribed');
  const before = (await db.select<CaseStudyRow>('case_studies', { filters: [['email', 'eq', address], ['status', 'in', ['proposed', 'asked', 'declined', 'withdrawn']]], limit: 50 })).filter((s) => s.id !== own?.id);
  if (before.some((s) => s.status !== 'proposed')) return never('asked_before');

  if (!(await reviewSettled(env, db, order, now)) || (await sentSince(db, await ordersOf(db, address), ASKS, new Date(now.getTime() - DAY_MS)))) return wait('review_first');
  const mails = (await db.select<{ status: string; kind: string | null }>('inbound_emails', { columns: 'status,kind', filters: [['from_email', 'ilike', address], ['received_at', 'gte', order.delivered_at]], limit: 50 }))
    .filter((m) => !NO_MATTER.includes(m.kind ?? '') && m.status !== 'spam' && m.status !== 'duplicate');
  if (mails.some((m) => OPEN_MAIL.includes(m.status))) return wait('customer_mail');
  for (const s of before) {
    const draft = s.request_draft_id ? await getDraft(db, s.request_draft_id) : null;
    if (draft?.status === 'pending' || draft?.status === 'approved') return wait('other_question');
  }
  if (await quoteQuestionRecently(db, address, now)) return wait('other_question');
  const notes = [
    ...(mails.length > 0 ? [`the customer wrote ${mails.length === 1 ? 'a mail' : `${mails.length} mails`} since the delivery; no question if it was a complaint or a return`] : []),
    ...(review?.comment ? ['the customer left a comment with the rating'] : []),
  ];
  return { ok: true, notes };
}
