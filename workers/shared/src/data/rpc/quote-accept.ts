// quote_accept and order_create_from_rfq (docs/rebuild/PLAN.md Phase 1, item 5): accepting a quote and turning a
// request into an order are decided here, never by browser-side inserts into orders and order_items.
//
// quote_accept(p_rfq_id)                     signed-in customer of the RFQ, or staff
//   - the RFQ must be quoted (status 'sent') with a price above zero; an RFQ that is already accepted and has its
//     order answers that order again (idempotent); anything else is refused with P0001 and a plain message
//   - writes the order through writeOrderFromRfq (RFQ approved, order + items, PO number), delivery date from the
//     request's lead-time choice
// order_create_from_rfq(p_rfq_id, p_allow_additional)   staff only
//   - any RFQ except a declined one; one order per RFQ unless p_allow_additional is true; the RFQ becomes approved
// Both answer rows [{order_id, po_number, created}].

import type { RpcContext, RpcSpec } from './registry';
import { writeOrderFromRfq } from './order-from-quote';
import { boolArg, raise, RpcError, runOne, uuidArg } from './util';

/** Working days of each lead-time choice, as calendar days to the delivery date (until lead_time_options exists). */
export const DELIVERY_DAYS: Readonly<Record<string, number>> = { urgent: 7, express: 14, standard: 21 };

function deliveryDaysOf(speed: unknown): number {
  return typeof speed === 'string' && DELIVERY_DAYS[speed] !== undefined ? DELIVERY_DAYS[speed] : 14;
}

function priceOf(partsDetails: unknown): number {
  let parts: unknown = partsDetails;
  if (typeof parts === 'string') {
    try {
      parts = JSON.parse(parts);
    } catch {
      return 0;
    }
  }
  if (!Array.isArray(parts)) return 0;
  return parts.reduce((sum: number, p) => {
    const v = p && typeof p === 'object' ? Number((p as Record<string, unknown>).total_price) : 0;
    return sum + (Number.isFinite(v) ? v : 0);
  }, 0);
}

async function loadRfq(rc: RpcContext, id: string | null) {
  if (!id) raise('rfq id is required');
  const row = (await runOne(rc.driver, {
    sql: 'SELECT "id", "status", "customer_id", "tenant_id", "parts_details", "delivery_speed", "rfq_number" FROM "rfqs" WHERE "id" = ?',
    params: [id],
  })).rows[0];
  if (!row) raise('request not found');
  return row;
}

async function existingOrder(rc: RpcContext, rfqId: string) {
  return (await runOne(rc.driver, {
    sql: 'SELECT "id", "po_number" FROM "orders" WHERE "rfq_id" = ? ORDER BY ("created_at" IS NULL), "created_at", "id" LIMIT 1',
    params: [rfqId],
  })).rows[0];
}

const forbidden = (): never => {
  throw new RpcError('42501', 'permission denied', 403);
};

export const quoteAccept: RpcSpec = {
  name: 'quote_accept',
  args: { p_rfq_id: { kind: 'uuid', required: true } },
  result: 'rows',
  callers: ['signed_in'],
  async run(args, rc) {
    const rfq = await loadRfq(rc, uuidArg(args.p_rfq_id));
    const owns = typeof rfq.customer_id === 'string' && rc.ctx.customerIds.includes(rfq.customer_id);
    if (!rc.ctx.staff && !owns) forbidden();
    if (rfq.status === 'approved') {
      const order = await existingOrder(rc, String(rfq.id));
      if (order) return [{ order_id: order.id, po_number: order.po_number ?? null, created: false }];
    }
    if (rfq.status !== 'sent') raise('This request has no quote to accept yet.');
    if (!(priceOf(rfq.parts_details) > 0)) raise('This quote has no price yet.');
    return writeOrderFromRfq(rc, String(rfq.id), rfq.tenant_id ?? null, { deliveryDays: deliveryDaysOf(rfq.delivery_speed) });
  },
};

export const orderCreateFromRfq: RpcSpec = {
  name: 'order_create_from_rfq',
  args: { p_rfq_id: { kind: 'uuid', required: true }, p_allow_additional: { kind: 'bool', required: false } },
  result: 'rows',
  callers: ['signed_in'],
  async run(args, rc) {
    if (!rc.ctx.staff) forbidden();
    const rfq = await loadRfq(rc, uuidArg(args.p_rfq_id));
    if (rfq.status === 'rejected') raise('A declined request cannot become an order.');
    const allowAdditional = boolArg(args.p_allow_additional) === true;
    const rows = await writeOrderFromRfq(rc, String(rfq.id), rfq.tenant_id ?? null, {
      deliveryDays: deliveryDaysOf(rfq.delivery_speed),
      allowAdditional,
    });
    if (rows.length === 0 && allowAdditional) {
      const order = await runOne(rc.driver, {
        sql: 'SELECT "id", "po_number" FROM "orders" WHERE "rfq_id" = ? ORDER BY "created_at" DESC, "id" DESC LIMIT 1',
        params: [rfq.id],
      });
      const r = order.rows[0];
      return r ? [{ order_id: r.id, po_number: r.po_number ?? null, created: true }] : [];
    }
    return rows;
  },
};
