// Rows of order_mails (roadmap WP 4.4): one per order and kind, so a mail that was taken up once is never taken up again.

import type { OrderMailKind, OrderMailStatus } from '../../../shared/src/business/order-mails';
import type { Db } from '../db/postgrest';

export interface OrderMailRow extends Record<string, unknown> {
  id: string;
  order_id: string;
  kind: OrderMailKind;
  status: OrderMailStatus;
  draft_id: string | null;
  provider_ref: string | null;
  created_at: string;
}

const COLUMNS = 'id,order_id,kind,status,draft_id,provider_ref,created_at';

export async function orderMail(db: Db, orderId: string, kind: OrderMailKind): Promise<OrderMailRow | null> {
  return (await db.select<OrderMailRow>('order_mails', { columns: COLUMNS, filters: [['order_id', 'eq', orderId], ['kind', 'eq', kind]], limit: 1 }))[0] ?? null;
}

/** The one row of this mail, made now when there is none. */
export async function claimOrderMail(db: Db, orderId: string, kind: OrderMailKind, now: Date): Promise<OrderMailRow> {
  await db.insert('order_mails', { order_id: orderId, kind, status: 'new', created_at: now.toISOString() }, { onConflict: ['order_id', 'kind'], ignoreDuplicates: true });
  const row = await orderMail(db, orderId, kind);
  if (!row) throw new Error('order mail not stored');
  return row;
}

export async function patchOrderMail(db: Db, id: string, patch: Record<string, unknown>): Promise<void> {
  await db.update('order_mails', patch, { filters: [['id', 'eq', id]] });
}
