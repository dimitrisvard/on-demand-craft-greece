// Business events of direct table writes on /rest/v1 (roadmap WP 1.1). Staff quote and order by hand in the dashboard:
// the browser sets rfqs.status, inserts an order or moves an order's status without an RPC.
//
//   PATCH rfqs?id=eq.<id>    status -> 'sent'        quote_sent (once per request and offer version)
//                            status -> 'approved'    quote_won
//                            status -> 'rejected'    quote_lost, only when the request was quoted (wasQuoted below)
//   PATCH orders?id=eq.<id>  status changed          order_status_changed {status, previous}
//                            production_status       order_status_changed {production_status, previous}
//   POST orders              order_created for each new order; quote_won when its request was quoted and is not
//                            approved yet (the approval reports it otherwise)
//
// Rules
//   - rowWriteOf() is pure and answers null for everything else, so other requests cost nothing.
//   - Only a change counts: forms send the unchanged status along with other fields. prepareRowWrite() reads the row
//     before the write (one read, only when the body names a status) and never throws; without that read there is no
//     event, because a missing line in the log is better than a false one (customer mails hang on these events).
//   - The answer 2xx is no proof: a write that row rules filtered out answers 2xx as well. The row is read again and
//     must hold the new value and have been updated since the request started.
//   - With quote_sent the prices of the request are kept as they were sent (quote_sent_prices, roadmap WP 8.1), whatever
//     becomes of the request later. Sent again, the row is replaced, also when the event is already there.
//   - Each change of an order is one event, also a return to an earlier status. "Mail each status once" is the rule of
//     the consumer that sends the mail.
//   - emitRowEvents() runs after the answer (ctx.waitUntil) and never throws.

import { eventKey, orderCreatedEvent, quoteLostEvent, quoteWonEvent } from '../../../shared/src/business/events';
import { sentPrices } from '../../../shared/src/business/customer-area';
import { quotedByStatus } from '../../../shared/src/business/quoted';
import type { Db } from '../db/postgrest';
import { bounded, emitEvent, quoteWon, type EmitEnv } from './events';
import { logWriteFailure } from './records';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RFQ_STATUSES = ['sent', 'approved', 'rejected'];
const ORDER_FIELDS = ['status', 'production_status'] as const;
/** The write waits at most this long for the read before it. */
export const READ_BEFORE_MS = 1_000;

export type RowWrite =
  | { kind: 'rfq_status'; id: string }
  | { kind: 'order_status'; id: string }
  | { kind: 'order_insert' };

type Row = Record<string, unknown>;

/** What is known before the write: the row and the values that would change it, or the requests of new orders. */
export type PreparedWrite =
  | { kind: 'rfq_status' | 'order_status'; id: string; before: Row; changes: Record<string, string> }
  | { kind: 'order_insert'; rfqIds: string[] };

/** The write a request makes, by method, path after /rest/v1/ and query (never its body). */
export function rowWriteOf(method: string, rest: string, search: URLSearchParams): RowWrite | null {
  if (method === 'POST' && rest === 'orders') return { kind: 'order_insert' };
  if (method !== 'PATCH' || (rest !== 'rfqs' && rest !== 'orders')) return null;
  const id = /^eq\.(.+)$/.exec(search.get('id') ?? '')?.[1] ?? '';
  if (!UUID_RE.test(id)) return null;
  return { kind: rest === 'rfqs' ? 'rfq_status' : 'order_status', id: id.toLowerCase() };
}

const uuidOf = (v: unknown): string | null => (typeof v === 'string' && UUID_RE.test(v) ? v.toLowerCase() : null);

async function prepare(db: Db, w: RowWrite, request: Request): Promise<PreparedWrite | null> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return null; // the write itself answers for a bad body
  }
  if (w.kind === 'order_insert') {
    const ids = (Array.isArray(body) ? body : [body]).map((o) => uuidOf((o as Row | null)?.rfq_id));
    return { kind: w.kind, rfqIds: [...new Set(ids.filter((id): id is string => id !== null))] };
  }
  const rfq = w.kind === 'rfq_status';
  const asked: Record<string, string> = {};
  for (const field of rfq ? ['status'] : ORDER_FIELDS) {
    const v = (body as Row | null)?.[field];
    if (typeof v === 'string' && (!rfq || RFQ_STATUSES.includes(v))) asked[field] = v;
  }
  if (Object.keys(asked).length === 0) return null;
  const [before] = await db.select<Row>(rfq ? 'rfqs' : 'orders', { columns: rfq ? 'status,parts_details' : ORDER_FIELDS.join(','), filters: [['id', 'eq', w.id]], limit: 1 });
  const changes = Object.fromEntries(Object.entries(asked).filter(([field, v]) => before && before[field] !== v));
  return Object.keys(changes).length > 0 ? { kind: w.kind, id: w.id, before, changes } : null;
}

/** Call before the write; `request` is a copy whose body nobody else reads. null: no event can follow. */
export async function prepareRowWrite(db: Db, w: RowWrite, request: Request, timeoutMs = READ_BEFORE_MS): Promise<PreparedWrite | null> {
  try {
    return await bounded(prepare(db, w, request), null, timeoutMs);
  } catch (error) {
    logWriteFailure('row events', w.kind, error);
    return null;
  }
}

/** The status and prices tell it, else an e-mailed quote, else a quote_sent event. */
export async function wasQuoted(db: Db, rfqId: string, row: Row): Promise<boolean> {
  if (quotedByStatus(row.status, row.parts_details)) return true;
  const mailed = await db.select('quote_workflows', { columns: 'id', filters: [['rfq_id', 'eq', rfqId], ['sent_at', 'gte', '1970-01-01T00:00:00Z']], limit: 1 });
  if (mailed.length > 0) return true;
  return (await db.select('business_events', { columns: 'id', filters: [['subject_type', 'eq', 'rfq'], ['subject_id', 'eq', rfqId], ['type', 'eq', 'quote_sent']], limit: 1 })).length > 0;
}

/** The event goes on without it: the library then shows no price rather than a wrong one. */
async function keepSentPrices(db: Db, id: string, row: Row): Promise<void> {
  try {
    await db.insert('quote_sent_prices', { rfq_id: id, sent_at: row.updated_at, currency: row.currency ?? null, prices: sentPrices(row.parts_details) }, { onConflict: ['rfq_id'], ignoreDuplicates: false });
  } catch (error) {
    logWriteFailure('sent prices', 'rfq', error);
  }
}

async function rfqEvents(env: EmitEnv, db: Db, id: string, before: Row, status: string, row: Row): Promise<void> {
  if (status === 'sent') {
    const version = Number(row.version) || 1;
    await keepSentPrices(db, id, row);
    await emitEvent(env, db, { type: 'quote_sent', subject_type: 'rfq', subject_id: id, payload: { version, via: 'staff' }, key: eventKey('quote_sent', id, 'staff', version) });
  } else if (status === 'approved') {
    await quoteWon(env, db, quoteWonEvent(id, { via: 'staff' }));
  } else if (await wasQuoted(db, id, before)) {
    await emitEvent(env, db, quoteLostEvent(id, { via: 'staff' }));
  }
}

async function statusEvents(env: EmitEnv, db: Db, p: Exclude<PreparedWrite, { kind: 'order_insert' }>, startedMs: number): Promise<void> {
  const rfq = p.kind === 'rfq_status';
  const [row] = await db.select<Row>(rfq ? 'rfqs' : 'orders', { columns: rfq ? 'status,updated_at,version,currency,parts_details' : `${ORDER_FIELDS.join(',')},updated_at`, filters: [['id', 'eq', p.id]], limit: 1 });
  if (!row || !(Date.parse(String(row.updated_at)) >= startedMs)) return;
  for (const [field, value] of Object.entries(p.changes)) {
    if (row[field] !== value) continue;
    if (rfq) await rfqEvents(env, db, p.id, p.before, value, row);
    else {
      await emitEvent(env, db, {
        type: 'order_status_changed', subject_type: 'order', subject_id: p.id, payload: { [field]: value, previous: p.before[field] },
        key: eventKey('order_status_changed', p.id, field, value, String(row.updated_at)),
      });
    }
  }
}

async function orderEvents(env: EmitEnv, db: Db, rfqIds: readonly string[], text: string, startedMs: number): Promise<void> {
  // The dashboard asks for the rows; the public form does not, so its order is looked up by its request.
  const body = text ? (JSON.parse(text) as unknown) : null;
  let orders = (Array.isArray(body) ? body : [body]) as Array<Row | null>;
  if (!text && rfqIds.length > 0) {
    orders = await db.select<Row>('orders', { columns: 'id,rfq_id', filters: [['rfq_id', 'in', rfqIds], ['created_at', 'gte', new Date(startedMs).toISOString()]], limit: 20 });
  }
  for (const o of orders) {
    const id = uuidOf(o?.id);
    if (!id) continue;
    const rfqId = uuidOf(o?.rfq_id);
    await emitEvent(env, db, orderCreatedEvent(id, rfqId));
    if (!rfqId) continue;
    const [rfq] = await db.select<Row>('rfqs', { columns: 'status,parts_details', filters: [['id', 'eq', rfqId]], limit: 1 });
    if (rfq && rfq.status !== 'approved' && (await wasQuoted(db, rfqId, rfq))) await quoteWon(env, db, quoteWonEvent(rfqId, { order_id: id }));
  }
}

/** After a 2xx answer. `response` is a copy whose body nobody else reads; `startedMs` is the time before the write. */
export async function emitRowEvents(env: EmitEnv, db: Db, p: PreparedWrite, response: Response, startedMs: number): Promise<void> {
  try {
    if (p.kind === 'order_insert') await orderEvents(env, db, p.rfqIds, await response.text(), startedMs);
    else await statusEvents(env, db, p, startedMs);
  } catch (error) {
    logWriteFailure('row events', p.kind, error);
  }
}
