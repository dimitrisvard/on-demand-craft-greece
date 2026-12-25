// Mails to the customer about an order, and what comes after the delivery (roadmap WP 4.4 and 7.5). Everything here
// needs the flag agent.order_updates.
//
//   handleOrderEvent()  the consumer of the business events (queues/agent-events.ts)
//     order_created                      -> order_confirmed
//     production_status in_production    -> order_in_production
//     production_status ready            -> a card "Mark as shipped" (status-card.ts)
//     shipping_status shipped, delivered -> order_shipped, order_delivered; a card "Mark as delivered" after 'shipped'
//   sweepOrders()       dispatcher job: events the queue lost, the request for a rating and the reorder reminder when
//                       they are due, buttons nobody used, low ratings the owner has not heard of (ratings.ts)
//   takeUp()            one mail: a card on the drafts mechanism (value.confirm, the default) or at once
//
// Rules
//   - Once: order_mails has one row per order and kind for ever. A status that is set again finds the row and nothing
//     happens; so does a repeated queue message or a sweep.
//   - One exception: the card of the mail was rejected or ran out, so nothing was sent, and the status changes to the
//     same value again after that. A slip of the hand must not cost the customer the mail about the real change. The
//     row then starts over with a new card. The time of the event decides, so a repeated message brings nothing back.
//   - A mail is taken up only while it is true (stillTrue).
//   - When carrier or tracking number change while the card of order_shipped waits, its text is written again
//     (refreshShippedCard, called by the order page and by the sweep).
//   - Orders from before the flag: nothing is recorded while the flag is off and the sweep looks at no event from
//     before the last edit of the flag, so such an order gets a mail only for a new change. The rating and the
//     reminder follow the row of order_delivered, so they never reach back either.
//   - Without approval (confirm = false) a confirmation still waits as a card when no quote was accepted: the public
//     form can create an order, and a machine must not agree to one.
//   - The request for a rating goes before the question about a case study (roadmap WP 7.4). Should that question have
//     gone out first, the rating waits a day, so nobody gets both on the same day. The reorder reminder waits a day after
//     any of them, and they after it (case-studies/eligible.ts, mailedRecently).
//   - Rating and reminder are not sent to somebody who withdrew the consent to such mail (consents, marketing_email).
//   - reorderLink() (customer-area/link.ts, roadmap WP 8.1) answers null while the customer area is off or the customer
//     cannot sign in: the reminder is recorded as 'prepared' and nothing is drafted or sent. When it answers an address,
//     the sweep takes the prepared ones up.
//   - Nothing here logs a name, an address or a text.

import type { OrderMailKind } from '../../../shared/src/business/order-mails';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { mailedRecently } from '../case-studies/eligible';
import { DEFAULT_TENANT_ID, readFlag, type AgentFlag } from '../agents/flags';
import { maskEmail } from '../agents/cards/index';
import { reorderLink } from '../customer-area/link';
import type { Db } from '../db/postgrest';
import { readAll } from '../digest/collect';
import { createDraft, reviseDraft } from '../drafts/index';
import { getDraft } from '../drafts/store';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { notifyVia } from '../notify/index';
import type { Ports } from '../ports/index';
import type { BusinessEventMessageV1 } from '../queues/messages';
import { mailPhoto, ORDER_FLAG, orderFacts, orderSettings, stillTrue, type OrderFacts, type OrderSettings } from './facts';
import { withdrawn } from './consent';
import { orderPage, sweepRatings } from './ratings';
import { reviewUrl } from './review-link';
import { claimOrderMail, orderMail, patchOrderMail, type OrderMailRow } from './rows';
import { isAsk, sendOrderMail, wayOf } from './sender';
import { closeStatusCard, expireStatusCards, sendStatusCard } from './status-card';
import { orderMailText } from './text';

const DAY_MS = 86_400_000;
/** A mail that is due is still sent this long after its day (the flag was off, the site was down). */
export const LATE_MS = 30 * DAY_MS;
/** Events the sweep looks at: older than a normal queue delay, younger than a day. */
export const MISSED_AFTER_MS = 15 * 60_000;
export const MISSED_WINDOW_MS = DAY_MS;
/** Mails taken up per sweep and kind. */
export const SWEEP_MAX = 25;

export interface OrderDeps {
  /** The reorder page of an order; null: there is none the customer could open. */
  reorderLink?: (env: OpsEnv, orderId: string, order: Pick<OrderFacts, 'has_account'>) => Promise<string | null> | string | null;
}

export type TakenUp = 'not_now' | 'already' | 'skipped' | 'prepared' | 'waiting' | 'sent' | 'failed';

/** The mail an event asks for. */
export function kindOfEvent(m: Pick<BusinessEventMessageV1, 'event' | 'payload'>): OrderMailKind | null {
  if (m.event === 'order_created') return 'order_confirmed';
  if (m.event !== 'order_status_changed') return null;
  if (m.payload.production_status === 'in_production') return 'order_in_production';
  if (m.payload.shipping_status === 'shipped') return 'order_shipped';
  if (m.payload.shipping_status === 'delivered') return 'order_delivered';
  return null;
}

async function skip(db: Db, row: OrderMailRow, reason: string): Promise<TakenUp> {
  await patchOrderMail(db, row.id, { status: 'skipped', error: reason });
  return 'skipped';
}

/** The owner hears of a mail that did not go out by itself; nobody else would notice. */
async function gaveUp(env: OpsEnv, ports: Ports, o: OrderFacts, row: OrderMailRow, code: string): Promise<TakenUp> {
  await patchOrderMail(ports.db, row.id, { status: 'failed', error: code });
  await notifyVia(env, ports, {
    type: 'run_failed',
    content: { text: `A mail about order ${o.number} was not sent (${row.kind.replace(/_/g, ' ')}, ${code}). Please write to the customer yourself.\n${orderPage(env, o.id)}` },
    subject: { type: 'order', id: o.id },
    key: `order-mail-failed:${row.id}`,
  });
  return 'failed';
}

/** When the status changed; null for a mail that no event asks for. */
type ChangedAt = () => Promise<string | null>;

/** The time of the change that starts this mail over (see the rules), or null: its card waits, or was answered later. */
async function startsOver(db: Db, row: OrderMailRow, changedAt: ChangedAt): Promise<string | null> {
  if (row.status !== 'waiting') return null;
  const draft = row.draft_id ? await getDraft(db, row.draft_id) : null;
  if (draft && draft.status !== 'rejected' && draft.status !== 'expired') return null;
  const at = await changedAt();
  // Without a draft (its request was erased) the row itself says since when.
  return at !== null && Date.parse(at) > Date.parse(draft?.finished_at ?? row.created_at) ? at : null;
}

/** One mail of one order. `again`: the caller comes back after an error, so a passing failure is thrown. */
export async function takeUp(env: OpsEnv, ports: Ports, settings: OrderSettings, orderId: string, kind: OrderMailKind, again: boolean, deps: OrderDeps = {}, changedAt: ChangedAt = async () => null): Promise<TakenUp> {
  const db = ports.db;
  const before = await orderMail(db, orderId, kind);
  const over = before ? await startsOver(db, before, changedAt) : null;
  if (before && !over && before.status !== 'new' && before.status !== 'prepared') return 'already';
  const order = await orderFacts(db, orderId);
  if (!order || !stillTrue(kind, order)) return 'not_now';
  if (kind === 'review_request' && (await mailedRecently(db, kind, order.email, ports.clock.now()))) return 'not_now';
  const reorder_url = kind === 'reorder_reminder' ? await (deps.reorderLink ?? reorderLink)(env, orderId, order) : null;
  if (before?.status === 'prepared' && !reorder_url) return 'already';
  if (kind === 'reorder_reminder' && reorder_url && (await mailedRecently(db, kind, order.email, ports.clock.now()))) return 'not_now';
  const row = before ?? (await claimOrderMail(db, orderId, kind, ports.clock.now()));
  if (!before && row.status !== 'new') return 'already';
  if (!order.email) return skip(db, row, 'no_recipient');
  if (isAsk(kind) && (await withdrawn(db, order.email))) return skip(db, row, 'no_consent');
  if (kind === 'reorder_reminder' && !reorder_url) {
    await patchOrderMail(db, row.id, { status: 'prepared', language: order.language });
    return 'prepared';
  }
  const photo = kind === 'order_in_production' ? await mailPhoto(db, orderId) : null;
  const text = orderMailText(kind, order, {
    site_origin: env.SITE_ORIGIN,
    photo: photo !== null,
    settings,
    ...(kind === 'review_request' ? { review_url: await reviewUrl(env, orderId) } : {}),
    ...(reorder_url ? { reorder_url } : {}),
  });

  if (settings.confirm || (kind === 'order_confirmed' && !order.quoted)) {
    const draft = await createDraft(env, ports, {
      channel: kind === 'review_request' ? 'review_request' : 'order_update',
      source: 'order_updates',
      dedupe_key: `${orderId}:${kind}${over ? `:${over}` : ''}`,
      title: [order.number, order.company].filter(Boolean).join(' \u00b7 '),
      ...text,
      target: maskEmail(order.email),
      language: order.language,
      details: [
        { label: 'Mail', value: kind.replace(/_/g, ' ') },
        { label: 'Language', value: order.language },
        ...(kind === 'order_in_production' ? [{ label: 'Photo', value: photo ? 'attached' : 'none' }] : []),
        ...(kind === 'order_confirmed' && !order.quoted ? [{ label: 'Check', value: 'no accepted quote for this order' }] : []),
      ],
      ...(order.rfq_id ? { subject_type: 'rfq', subject_id: order.rfq_id } : { subject_type: 'order', subject_id: orderId }),
      meta: { order_id: orderId, kind, ...(kind === 'order_shipped' ? { way: wayOf(order) } : {}) },
      trigger: 'queue',
    });
    // Started over: the days until the request for a rating count from now.
    await patchOrderMail(db, row.id, { status: 'waiting', draft_id: draft.draft_id, language: order.language, ...(over ? { created_at: ports.clock.now().toISOString() } : {}) });
    return 'waiting';
  }

  let code = 'error';
  try {
    const sent = await sendOrderMail(env, ports, { order_id: orderId, kind, ...text, idempotency_key: `order-mail:${orderId}:${kind}` });
    if (sent.ok) {
      if (over) await patchOrderMail(db, row.id, { created_at: ports.clock.now().toISOString() });
      return 'sent';
    }
    code = sent.code;
    if (sent.retryable && again) throw new Error(`order mail not sent: ${code}`);
  } catch (error) {
    if (again) throw error;
    console.error(formatLogLine(LOG_PREFIX, 'order mail failed', { order_id: orderId, kind }), describeError(error));
  }
  return gaveUp(env, ports, order, row, code);
}

const DETAILS_NOTE = 'Carrier or tracking number changed. This is the new text';

/** Writes the waiting card of order_shipped again when the order names another carrier or number by now. */
export async function refreshShippedCard(env: OpsEnv, ports: Ports, orderId: string): Promise<boolean> {
  const db = ports.db;
  const row = await orderMail(db, orderId, 'order_shipped');
  if (row?.status !== 'waiting' || !row.draft_id) return false;
  const draft = await getDraft(db, row.draft_id);
  const flag = await readFlag(env, ORDER_FLAG);
  const order = draft?.status === 'pending' && flag.enabled ? await orderFacts(db, orderId) : null;
  if (!draft || !order || draft.meta.way === wayOf(order) || !stillTrue('order_shipped', order)) return false;
  const text = orderMailText('order_shipped', order, { site_origin: env.SITE_ORIGIN, settings: orderSettings(flag) });
  return reviseDraft(env, ports, draft, { ...text, meta: { ...draft.meta, way: wayOf(order) }, by: 'order_updates', note: DETAILS_NOTE });
}

/** Cards of order_shipped whose order was changed without the page getting to them. */
async function outdated(db: Db): Promise<string[]> {
  const drafts = await db.select<{ meta: Record<string, unknown> }>('drafts', { columns: 'meta', filters: [['channel', 'eq', 'order_update'], ['status', 'eq', 'pending']], limit: 200 });
  const ways = new Map(drafts.filter((d) => d.meta?.kind === 'order_shipped').map((d) => [String(d.meta.order_id), d.meta.way]));
  if (ways.size === 0) return [];
  const orders = await db.select<{ id: string; carrier: string | null; tracking_number: string | null }>('orders', { columns: 'id,carrier,tracking_number', filters: [['id', 'in', [...ways.keys()].slice(0, 50)]], limit: 50 });
  return orders.filter((o) => ways.get(o.id) !== wayOf(o)).map((o) => o.id);
}

async function eventTime(db: Db, eventId: string): Promise<string | null> {
  return (await db.select<{ created_at: string }>('business_events', { columns: 'created_at', filters: [['id', 'eq', eventId]], limit: 1 }))[0]?.created_at ?? null;
}

/** null: not an event of this package, or the flag is off. */
export async function handleOrderEvent(env: OpsEnv, ports: Ports, m: BusinessEventMessageV1, again: boolean, deps: OrderDeps = {}): Promise<string | null> {
  if (m.subject_type !== 'order' || (m.event !== 'order_created' && m.event !== 'order_status_changed')) return null;
  const flag = await readFlag(env, ORDER_FLAG);
  if (!flag.enabled) return null;
  const id = m.subject_id;
  if (m.payload.shipping_status === 'shipped' || m.payload.shipping_status === 'delivered') await closeStatusCard(ports, id, 'shipped');
  if (m.payload.shipping_status === 'delivered') await closeStatusCard(ports, id, 'delivered');
  const kind = kindOfEvent(m);
  const outcome = kind ? await takeUp(env, ports, orderSettings(flag), id, kind, again, deps, () => eventTime(ports.db, m.event_id)) : 'no_mail';
  if (m.payload.production_status === 'ready') await sendStatusCard(env, ports, id, 'shipped');
  if (m.payload.shipping_status === 'shipped') await sendStatusCard(env, ports, id, 'delivered');
  return outcome;
}

/** 'YYYY-MM-DD...' so many calendar months before `at` (the last day of a shorter month). */
function monthsBefore(at: Date, months: number): Date {
  const d = new Date(at);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
}

/** Orders whose delivery was recorded before `until`, without a row of `kind` (or with one that is only prepared). */
async function due(db: Db, kind: OrderMailKind, until: Date, prepared: boolean): Promise<string[]> {
  const rows = await readAll<{ id: string; order_id: string } & Record<string, unknown>>(db, 'order_mails', 'id,order_id', [
    ['kind', 'eq', 'order_delivered'], ['created_at', 'gte', new Date(until.getTime() - LATE_MS).toISOString()], ['created_at', 'lt', until.toISOString()],
  ]);
  const ids = rows.map((r) => r.order_id);
  const out: string[] = [];
  for (let i = 0; i < ids.length && out.length < SWEEP_MAX; i += 50) {
    const part = ids.slice(i, i + 50);
    const has = await db.select<{ order_id: string; status: string }>('order_mails', { columns: 'order_id,status', filters: [['kind', 'eq', kind], ['order_id', 'in', part]], limit: 50 });
    const done = new Set(has.filter((r) => r.status !== 'new' && !(prepared && r.status === 'prepared')).map((r) => r.order_id));
    // A delivery that was corrected counts from its last date.
    const orders = await db.select<{ id: string; delivered_at: string | null }>('orders', { columns: 'id,delivered_at', filters: [['id', 'in', part], ['shipping_status', 'eq', 'delivered']], limit: 50 });
    const ripe = new Set(orders.filter((o) => Date.parse(String(o.delivered_at)) < until.getTime()).map((o) => o.id));
    out.push(...part.filter((id) => ripe.has(id) && !done.has(id)));
  }
  return out.slice(0, SWEEP_MAX);
}

interface Job { order_id: string; kind: OrderMailKind; at?: string }

/** Events of the last day whose queue message never arrived. */
async function missed(db: Db, now: Date): Promise<Job[]> {
  const [flag] = await db.select<{ updated_at: string }>('feature_flags', { columns: 'updated_at', filters: [['key', 'eq', ORDER_FLAG], ['tenant_id', 'eq', DEFAULT_TENANT_ID]], limit: 1 });
  if (!flag) return [];
  const since = new Date(Math.max(now.getTime() - MISSED_WINDOW_MS, Date.parse(flag.updated_at)));
  const events = await db.select<{ type: BusinessEventMessageV1['event']; subject_id: string; payload: BusinessEventMessageV1['payload']; created_at: string }>('business_events', {
    columns: 'type,subject_id,payload,created_at',
    filters: [['type', 'in', ['order_created', 'order_status_changed']], ['created_at', 'gte', since.toISOString()], ['created_at', 'lt', new Date(now.getTime() - MISSED_AFTER_MS).toISOString()]],
    order: [{ column: 'created_at', ascending: true }],
    limit: 500,
  });
  const wanted = new Map<string, Job>();
  for (const e of events) {
    const kind = kindOfEvent({ event: e.type, payload: e.payload ?? {} });
    if (kind) wanted.set(`${e.subject_id}:${kind}`, { order_id: e.subject_id, kind, at: e.created_at });
  }
  return [...wanted.values()];
}

/** How many mails were taken up. */
export async function sweepOrders(env: OpsEnv, ports: Ports, now: Date, deps: OrderDeps = {}): Promise<number> {
  await expireStatusCards(ports, now);
  const flag: AgentFlag = await readFlag(env, ORDER_FLAG);
  if (!flag.enabled) return 0;
  const db = ports.db;
  const settings = orderSettings(flag);
  const jobs = await missed(db, now);
  if (settings.review_after_days !== null) {
    for (const order_id of await due(db, 'review_request', new Date(now.getTime() - settings.review_after_days * DAY_MS), false)) jobs.push({ order_id, kind: 'review_request' });
  }
  if (settings.reorder_after_months !== null) {
    const until = monthsBefore(now, Math.round(settings.reorder_after_months));
    for (const order_id of await due(db, 'reorder_reminder', until, true)) jobs.push({ order_id, kind: 'reorder_reminder' });
  }
  let n = 0;
  let failure: unknown = null;
  for (const [what, job] of [['ratings', () => sweepRatings(env, ports, now)], ['shipped cards', async () => { for (const id of await outdated(db)) await refreshShippedCard(env, ports, id); }]] as const) {
    try {
      await job();
    } catch (error) {
      failure = error;
      console.error(formatLogLine(LOG_PREFIX, 'order mail sweep', { what }), describeError(error));
    }
  }
  for (const job of jobs) {
    try {
      const outcome = await takeUp(env, ports, settings, job.order_id, job.kind, true, deps, async () => job.at ?? null);
      if (outcome !== 'already' && outcome !== 'not_now') n++;
    } catch (error) {
      failure = error;
      console.error(formatLogLine(LOG_PREFIX, 'order mail sweep', { order_id: job.order_id, kind: job.kind }), describeError(error));
    }
  }
  // The next tick tries again; the dispatcher names the job.
  if (failure) throw failure;
  return n;
}
