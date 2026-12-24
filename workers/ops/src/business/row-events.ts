// Business events of direct table writes on /rest/v1 (roadmap WP 1.1). Staff quote and order by hand in the dashboard:
// the browser sets rfqs.status, inserts an order or moves an order's status without an RPC.
//
//   PATCH rfqs?id=eq.<id>    status 'sent'      quote_sent (once per request and offer version)
//                            status 'approved'  quote_won
//                            status 'rejected'  quote_lost, only when a quote_sent is on record (a request declined
//                                               before any offer is not a lost quote)
//   PATCH orders?id=eq.<id>  status <s>         order_status_changed (once per order and status)
//   POST orders              order_created for each returned row
//
// Rules
//   - rowWriteOf() is pure and answers null for everything else, so other requests cost nothing.
//   - The answer 2xx is no proof: a write that row rules filtered out answers 2xx as well. The row is read again and
//     must hold the status and have been updated since the request started.
//   - Runs after the answer (ctx.waitUntil) and never throws.

import { eventKey, orderCreatedEvent, quoteLostEvent, quoteWonEvent } from '../../../shared/src/business/events';
import type { Db } from '../db/postgrest';
import { emitEvent, quoteWon, type EmitEnv } from './events';
import { logWriteFailure } from './records';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RFQ_STATUSES = ['sent', 'approved', 'rejected'];

export type RowWrite =
  | { kind: 'rfq_status'; id: string }
  | { kind: 'order_status'; id: string }
  | { kind: 'order_insert' };

/** The write a request makes, by method, path after /rest/v1/ and query (never its body). */
export function rowWriteOf(method: string, rest: string, search: URLSearchParams): RowWrite | null {
  if (method === 'POST' && rest === 'orders') return { kind: 'order_insert' };
  if (method !== 'PATCH' || (rest !== 'rfqs' && rest !== 'orders')) return null;
  const id = /^eq\.(.+)$/.exec(search.get('id') ?? '')?.[1] ?? '';
  if (!UUID_RE.test(id)) return null;
  return { kind: rest === 'rfqs' ? 'rfq_status' : 'order_status', id: id.toLowerCase() };
}

async function statusEvents(env: EmitEnv, db: Db, w: { kind: 'rfq_status' | 'order_status'; id: string }, status: string, startedMs: number): Promise<void> {
  const table = w.kind === 'rfq_status' ? 'rfqs' : 'orders';
  if (table === 'rfqs' && !RFQ_STATUSES.includes(status)) return;
  const row = (await db.select(table, { columns: table === 'rfqs' ? 'status,updated_at,version' : 'status,updated_at', filters: [['id', 'eq', w.id]], limit: 1 }))[0];
  if (!row || row.status !== status || !(Date.parse(String(row.updated_at)) >= startedMs)) return;
  if (table === 'orders') {
    await emitEvent(env, db, { type: 'order_status_changed', subject_type: 'order', subject_id: w.id, payload: { status }, key: eventKey('order_status_changed', w.id, status) });
  } else if (status === 'sent') {
    const version = Number(row.version) || 1;
    await emitEvent(env, db, { type: 'quote_sent', subject_type: 'rfq', subject_id: w.id, payload: { version, via: 'staff' }, key: eventKey('quote_sent', w.id, 'staff', version) });
  } else if (status === 'approved') {
    await quoteWon(env, db, quoteWonEvent(w.id, { via: 'staff' }));
  } else {
    const sent = await db.select('business_events', { columns: 'id', filters: [['subject_type', 'eq', 'rfq'], ['subject_id', 'eq', w.id], ['type', 'eq', 'quote_sent']], limit: 1 });
    if (sent.length > 0) await emitEvent(env, db, quoteLostEvent(w.id, { via: 'staff' }));
  }
}

/** `request` and `response` are copies whose bodies nobody else reads; `startedMs` is the time before the write. */
export async function emitRowEvents(env: EmitEnv, db: Db, w: RowWrite, request: Request, response: Response, startedMs: number): Promise<void> {
  try {
    if (w.kind !== 'order_insert') {
      const patch = (await request.json()) as { status?: unknown } | null;
      if (typeof patch?.status === 'string') await statusEvents(env, db, w, patch.status, startedMs);
      return;
    }
    // Only an insert that asks for the rows (the dashboard does) names the new orders.
    const text = await response.text();
    if (!text) return;
    const body = JSON.parse(text) as unknown;
    for (const row of Array.isArray(body) ? body : [body]) {
      const o = row as { id?: unknown; rfq_id?: unknown } | null;
      if (typeof o?.id === 'string' && UUID_RE.test(o.id)) await emitEvent(env, db, orderCreatedEvent(o.id, typeof o.rfq_id === 'string' ? o.rfq_id : null));
    }
  } catch (error) {
    logWriteFailure('row events', w.kind, error);
  }
}
