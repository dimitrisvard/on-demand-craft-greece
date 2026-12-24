// setShipping(): the one way orders.shipping_status changes (roadmap WP 4.4), for staff, the partner portal and the
// Telegram buttons. Every real change leaves the event order_status_changed; the mails hang on that.

import type { ShippingStatus } from '../../../shared/src/business/order-mails';
import { eventKey } from '../../../shared/src/business/events';
import { emitEvent, type EmitEnv } from '../business/events';
import type { Db, Filter } from '../db/postgrest';

const RANK: Readonly<Record<string, number>> = { none: 0, shipped: 1, delivered: 2 };

export interface ShippingChange {
  /** null takes the status back. */
  status: ShippingStatus | null;
  /** Left out: as stored. */
  carrier?: string | null;
  tracking_number?: string | null;
  /** Partners and buttons only go forward; staff may correct. */
  forward_only: boolean;
}

export type ShippingResult = 'changed' | 'unchanged' | 'not_found' | 'cancelled' | 'not_forward' | 'conflict';

export async function setShipping(env: EmitEnv, db: Db, orderId: string, c: ShippingChange, now: Date): Promise<ShippingResult> {
  const [order] = await db.select('orders', { columns: 'status,shipping_status,shipped_at', filters: [['id', 'eq', orderId]], limit: 1 });
  if (!order) return 'not_found';
  if (order.status === 'cancelled') return 'cancelled';
  const before = typeof order.shipping_status === 'string' ? order.shipping_status : null;
  const moved = before !== c.status;
  if (moved && c.forward_only && RANK[c.status ?? 'none'] < (RANK[before ?? 'none'] ?? 0)) return 'not_forward';
  const at = now.toISOString();
  const patch: Record<string, unknown> = {
    ...(c.carrier === undefined ? {} : { carrier: c.carrier }),
    ...(c.tracking_number === undefined ? {} : { tracking_number: c.tracking_number }),
  };
  if (moved) {
    patch.shipping_status = c.status;
    patch.shipped_at = c.status === null ? null : (order.shipped_at ?? at);
    patch.delivered_at = c.status === 'delivered' ? at : null;
  }
  if (Object.keys(patch).length === 0) return 'unchanged';
  const same: Filter = before === null ? ['shipping_status', 'is', null] : ['shipping_status', 'eq', before];
  const written = await db.update('orders', patch, { filters: [['id', 'eq', orderId], same], returning: 'id' });
  if (written.length === 0) return 'conflict';
  if (!moved) return 'unchanged';
  await emitEvent(env, db, {
    type: 'order_status_changed', subject_type: 'order', subject_id: orderId,
    payload: { shipping_status: c.status ?? 'none', previous: before ?? 'none' },
    key: eventKey('order_status_changed', orderId, 'shipping_status', c.status ?? 'none', at),
  });
  return 'changed';
}
