// What became of a request outside the e-mails of its quote: accepted or declined on the portal or the dashboard.

import type { Db } from '../db/postgrest';

export interface RequestState {
  state: 'open' | 'accepted' | 'declined';
  /** The first order of the request; none when only the status of the request says 'approved'. */
  order_id: string | null;
  po_number: string | null;
}

export async function requestState(db: Db, rfqId: string): Promise<RequestState> {
  const order = (
    await db.select<{ id: string; po_number: string | null }>('orders', { columns: 'id,po_number', filters: [['rfq_id', 'eq', rfqId]], order: [{ column: 'created_at', ascending: true }], limit: 1 })
  )[0];
  if (order) return { state: 'accepted', order_id: order.id, po_number: order.po_number ?? null };
  const rfq = (await db.select<{ status: string | null }>('rfqs', { columns: 'status', filters: [['id', 'eq', rfqId]], limit: 1 }))[0];
  return { state: rfq?.status === 'approved' ? 'accepted' : rfq?.status === 'rejected' ? 'declined' : 'open', order_id: null, po_number: null };
}

/** True when the customer declined this quote on the portal. The team's "Reject" gives the request the same status, so the
 *  event log tells them apart (quote_lost, via 'portal'); without that line the answer is no. */
export async function declinedOnPortal(db: Db, rfqId: string, quoteSentAt: string | null): Promise<boolean> {
  const events = await db.select<{ payload: { via?: unknown } | null; created_at: string }>('business_events', {
    columns: 'payload,created_at',
    filters: [['subject_type', 'eq', 'rfq'], ['subject_id', 'eq', rfqId], ['type', 'eq', 'quote_lost']],
    limit: 20,
  });
  // an event from before this quote belongs to an earlier version
  return events.some((e) => e.payload?.via === 'portal' && Date.parse(e.created_at) >= Date.parse(quoteSentAt ?? ''));
}
