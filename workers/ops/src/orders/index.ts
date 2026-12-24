// Mails to the customer about an order, and what comes after the delivery (roadmap WP 4.4 and 7.5). Everything here
// needs the flag agent.order_updates.
//
//   handleOrderEvent()  the consumer of the business events (queues/agent-events.ts)
//     order_created                      -> order_confirmed
//     production_status in_production    -> order_in_production
//     production_status ready            -> a card "Mark as shipped" (status-card.ts)
//     shipping_status shipped, delivered -> order_shipped, order_delivered; a card "Mark as delivered" after 'shipped'
//   sweepOrders()       dispatcher job: events the queue lost, the request for a rating and the reorder reminder when
//                       they are due, buttons nobody used
//   takeUp()            one mail: a card on the drafts mechanism (value.confirm, the default) or at once
//
// Rules
//   - Once: order_mails has one row per order and kind for ever. A status that is set again finds the row and nothing
//     happens; so does a repeated queue message or a sweep.
//   - A mail is taken up only while it is true (stillTrue): a status that was a slip of the hand leaves no row, and the
//     real change later still gets its mail.
//   - Orders from before the flag: nothing is recorded while the flag is off and the sweep looks at no event from
//     before the last edit of the flag, so such an order gets a mail only for a new change. The rating and the
//     reminder follow the row of order_delivered, so they never reach back either.
//   - Without approval (confirm = false) a confirmation still waits as a card when no quote was accepted: the public
//     form can create an order, and a machine must not agree to one.
//   - Rating and reminder are not sent to somebody who withdrew the consent to such mail (consents, marketing_email).
//   - reorderLink() answers null until the page of roadmap WP 8.1 exists: the reminder is recorded as 'prepared' and
//     nothing is drafted or sent. When it answers an address, the sweep takes the prepared ones up.
//   - Nothing here logs a name, an address or a text.

import type { OrderMailKind } from '../../../shared/src/business/order-mails';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { DEFAULT_TENANT_ID, readFlag, type AgentFlag } from '../agents/flags';
import { maskEmail } from '../agents/cards/index';
import { hasConsent } from '../business/records';
import type { Db } from '../db/postgrest';
import { readAll } from '../digest/collect';
import { createDraft } from '../drafts/index';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { notifyVia } from '../notify/index';
import type { Ports } from '../ports/index';
import type { BusinessEventMessageV1 } from '../queues/messages';
import { mailPhoto, ORDER_FLAG, orderFacts, orderSettings, stillTrue, type OrderFacts, type OrderSettings } from './facts';
import { reviewUrl } from './review-link';
import { claimOrderMail, orderMail, patchOrderMail, type OrderMailRow } from './rows';
import { sendOrderMail } from './sender';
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
  /** The reorder page of an order; null: there is none yet. */
  reorderLink?: (env: OpsEnv, orderId: string) => string | null;
}

/** Roadmap WP 8.1 puts the address of its page here. */
export function reorderLink(_env: OpsEnv, _orderId: string): string | null {
  return null;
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

async function withdrawn(db: Db, email: string): Promise<boolean> {
  const any = await db.select('consents', { columns: 'id', filters: [['email', 'eq', email.toLowerCase()], ['purpose', 'eq', 'marketing_email']], limit: 1 });
  return any.length > 0 && !(await hasConsent(db, email, 'marketing_email'));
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

export const orderPage = (env: Pick<OpsEnv, 'SITE_ORIGIN'>, id: string): string => `${env.SITE_ORIGIN.replace(/\/+$/, '')}/dashboard/orders/${id}`;

/** One mail of one order. `again`: the caller comes back after an error, so a passing failure is thrown. */
export async function takeUp(env: OpsEnv, ports: Ports, settings: OrderSettings, orderId: string, kind: OrderMailKind, again: boolean, deps: OrderDeps = {}): Promise<TakenUp> {
  const db = ports.db;
  const before = await orderMail(db, orderId, kind);
  if (before && before.status !== 'new' && before.status !== 'prepared') return 'already';
  const order = await orderFacts(db, orderId);
  if (!order || !stillTrue(kind, order)) return 'not_now';
  const reorder_url = kind === 'reorder_reminder' ? (deps.reorderLink ?? reorderLink)(env, orderId) : null;
  if (before?.status === 'prepared' && !reorder_url) return 'already';
  const row = before ?? (await claimOrderMail(db, orderId, kind, ports.clock.now()));
  if (!before && row.status !== 'new') return 'already';
  if (!order.email) return skip(db, row, 'no_recipient');
  const asks = kind === 'review_request' || kind === 'reorder_reminder';
  if (asks && (await withdrawn(db, order.email))) return skip(db, row, 'no_consent');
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
      dedupe_key: `${orderId}:${kind}`,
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
      meta: { order_id: orderId, kind },
      trigger: 'queue',
    });
    await patchOrderMail(db, row.id, { status: 'waiting', draft_id: draft.draft_id, language: order.language });
    return 'waiting';
  }

  let code = 'error';
  try {
    const sent = await sendOrderMail(env, ports, { order_id: orderId, kind, ...text, idempotency_key: `order-mail:${orderId}:${kind}` });
    if (sent.ok) return 'sent';
    code = sent.code;
    if (sent.retryable && again) throw new Error(`order mail not sent: ${code}`);
  } catch (error) {
    if (again) throw error;
    console.error(formatLogLine(LOG_PREFIX, 'order mail failed', { order_id: orderId, kind }), describeError(error));
  }
  return gaveUp(env, ports, order, row, code);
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
  const outcome = kind ? await takeUp(env, ports, orderSettings(flag), id, kind, again, deps) : 'no_mail';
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

/** Events of the last day whose queue message never arrived. */
async function missed(db: Db, now: Date): Promise<Array<{ order_id: string; kind: OrderMailKind }>> {
  const [flag] = await db.select<{ updated_at: string }>('feature_flags', { columns: 'updated_at', filters: [['key', 'eq', ORDER_FLAG], ['tenant_id', 'eq', DEFAULT_TENANT_ID]], limit: 1 });
  if (!flag) return [];
  const since = new Date(Math.max(now.getTime() - MISSED_WINDOW_MS, Date.parse(flag.updated_at)));
  const events = await db.select<{ type: BusinessEventMessageV1['event']; subject_id: string; payload: BusinessEventMessageV1['payload'] }>('business_events', {
    columns: 'type,subject_id,payload',
    filters: [['type', 'in', ['order_created', 'order_status_changed']], ['created_at', 'gte', since.toISOString()], ['created_at', 'lt', new Date(now.getTime() - MISSED_AFTER_MS).toISOString()]],
    order: [{ column: 'created_at', ascending: true }],
    limit: 500,
  });
  const wanted = new Map<string, { order_id: string; kind: OrderMailKind }>();
  for (const e of events) {
    const kind = kindOfEvent({ event: e.type, payload: e.payload ?? {} });
    if (kind) wanted.set(`${e.subject_id}:${kind}`, { order_id: e.subject_id, kind });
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
  for (const job of jobs) {
    try {
      const outcome = await takeUp(env, ports, settings, job.order_id, job.kind, true, deps);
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
