// create_order_from_quote (PHASE7_SPEC.md §4.7.2): the order and its items from an accepted quote, the rows the
// portal's Accept Quote writes; idempotent per RFQ (agent layer, service only).
//
// One batch with the order id generated here: the RFQ is approved, the order is inserted with its PO number computed
// inside the INSERT, and the items follow; each statement requires that no order exists yet for (rfq_id,
// from_rfq_number) (the items: that the new order exists). D1 runs the batch as one writer, so two calls for one RFQ
// write one order; the second answers the first one's order with created = false. No unique key is added to orders:
// staff and customers may still create further orders for an RFQ (§4.3.6).
//
// Business events (roadmap WP 1.1): a call that wrote an order reports order_created, and quote_won when the RFQ was
// quoted and not approved yet (an approval in the dashboard has reported it) or the call came from a quote. Reported
// after the batch, so they can never fail the order.

import { roundNumeric } from '../codec';
import type { RpcContext, RpcSpec } from './registry';
import { poNumberSql } from './po-number';
import { orderCreatedEvent, quoteWonEvent } from '../../business/events';
import { quotedByStatus } from '../../business/quoted';
import {
  columnMeta,
  DAY_MS,
  dec,
  DEC_ZERO,
  decAdd,
  decMul,
  decToNumber,
  decodeRow,
  fromCodec,
  intText,
  isObject,
  nonEmpty,
  nowText,
  raise,
  runBatch,
  runOne,
  txt,
  uuidArg,
  type Dec,
} from './util';
import type { SqlValue } from '../types';

/** VAT factor of the portal's total: (parts + shipping) × 1.24. */
const VAT_FACTOR: Dec = { n: 124n, s: 2 };

/** `COALESCE(NULLIF(part->>key, '')::numeric, 0)`. */
function numericOrZero(part: unknown, key: string): Dec {
  const t = nonEmpty(txt(part, key));
  return t === null ? DEC_ZERO : dec(t);
}

export const createOrderFromQuote: RpcSpec = {
  name: 'create_order_from_quote',
  args: { p_quote_workflow_id: { kind: 'uuid', required: true } },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const qwId = uuidArg(args.p_quote_workflow_id);
    const qw = (await runOne(rc.driver, { sql: 'SELECT "rfq_id", "tenant_id" FROM "quote_workflows" WHERE "id" = ?', params: [qwId] })).rows[0];
    if (!qw) raise(`create_order_from_quote: quote workflow ${qwId ?? ''} not found`);
    return writeOrderFromRfq(rc, qw.rfq_id as string, qw.tenant_id ?? null, { quoteWorkflowId: qwId as string });
  },
};

/** Was the request quoted before this order (its row as read before the order)? Never throws. */
async function winsQuote(rc: RpcContext, rfqId: string, rfq: Record<string, unknown>): Promise<boolean> {
  if (rfq.status === 'approved') return false;
  if (quotedByStatus(rfq.status, rfq.parts_details)) return true;
  try {
    const r = await runOne(rc.driver, {
      sql: 'SELECT EXISTS (SELECT 1 FROM "quote_workflows" q WHERE q."rfq_id" = ? AND q."sent_at" IS NOT NULL) '
        + 'OR EXISTS (SELECT 1 FROM "business_events" e WHERE e."subject_type" = \'rfq\' AND e."subject_id" = ? AND e."type" = \'quote_sent\') AS "quoted"',
      params: [rfqId, rfqId],
    });
    return Number(r.rows[0]?.quoted) === 1;
  } catch {
    return false; // the order is written; its events are only a record
  }
}

export interface OrderWriteOptions {
  /** Days from now to the order's delivery date (default 14, as the portal's Accept Quote). */
  deliveryDays?: number;
  /** Staff only: write a further order even when the RFQ already has one. */
  allowAdditional?: boolean;
  /** The quote that was won, when the order comes from one (event payload only). */
  quoteWorkflowId?: string;
}

/**
 * The order and its items for one RFQ, in one batch: the RFQ is approved, the order is inserted with its PO number
 * computed inside the INSERT, and the items follow. Idempotent per (rfq_id, from_rfq_number) unless allowAdditional.
 */
export async function writeOrderFromRfq(rc: RpcContext, rfqId: string, tenantFallback: SqlValue, o: OrderWriteOptions = {}): Promise<Array<Record<string, unknown>>> {
    const schema = rc.engine.schema;
    const qw = { tenant_id: tenantFallback };
    const rfqRow = (await runOne(rc.driver, { sql: 'SELECT * FROM "rfqs" WHERE "id" = ?', params: [rfqId] })).rows[0];
    const rfq = rfqRow ? decodeRow(schema, 'rfqs', rfqRow) : {};
    const rfqNo = typeof rfq.rfq_number === 'string' ? rfq.rfq_number : '';

    const existingOrder = async (): Promise<Record<string, SqlValue> | undefined> => (await runOne(rc.driver, {
      sql: 'SELECT "id", "po_number" FROM "orders" WHERE "rfq_id" = ? AND "from_rfq_number" = ? '
        + 'ORDER BY ("created_at" IS NULL), "created_at", "id" LIMIT 1',
      params: [rfqId, rfqNo],
    })).rows[0];
    const before = o.allowAdditional ? undefined : await existingOrder();
    if (before) return [{ order_id: before.id, po_number: before.po_number ?? null, created: false }];

    const parts = Array.isArray(rfq.parts_details) ? (rfq.parts_details as unknown[]) : [];
    const subtotal = parts.reduce<Dec>((sum, p) => decAdd(sum, numericOrZero(p, 'total_price')), DEC_ZERO);
    const shipping = rfq.shipping_cost === null || rfq.shipping_cost === undefined ? DEC_ZERO : dec(rfq.shipping_cost);
    const total = fromCodec(() => roundNumeric(columnMeta(schema, 'orders', 'total_amount'), decToNumber(decMul(decAdd(subtotal, shipping), VAT_FACTOR))));
    const currency = typeof rfq.currency === 'string' && rfq.currency !== '' ? rfq.currency : 'EUR';
    const tenant = rfq.tenant_id ?? qw.tenant_id;
    const unitCol = columnMeta(schema, 'order_items', 'unit_price');
    const totalCol = columnMeta(schema, 'order_items', 'total_price');
    const items = parts.map((p) => ({
      id: rc.uuid(),
      product_name: txt(p, 'product_name') ?? '',
      description: txt(p, 'description') ?? '',
      quantity: intText(nonEmpty(isObject(p) ? txt(p, 'quantity') : null)) ?? 0,
      unit_price: fromCodec(() => roundNumeric(unitCol, decToNumber(numericOrZero(p, 'unit_price')))),
      total_price: fromCodec(() => roundNumeric(totalCol, decToNumber(numericOrZero(p, 'total_price')))),
    }));

    const now = nowText(rc.now);
    const orderId = rc.uuid();
    // With allowAdditional the guard is a tautology that still binds its two parameters.
    const noOrder = o.allowAdditional
      ? '(? IS NOT NULL OR ? IS NOT NULL OR 1)'
      : 'NOT EXISTS (SELECT 1 FROM "orders" o WHERE o."rfq_id" = ? AND o."from_rfq_number" = ?)';
    const po = poNumberSql(rc.now);
    const statements = [
      {
        sql: `UPDATE "rfqs" SET "status" = 'approved', "updated_at" = ? WHERE "id" = ? AND ${noOrder}`,
        params: [now, rfqId, rfqId, rfqNo],
      },
      {
        sql: `WITH num AS (SELECT ${po.sql} AS n) INSERT INTO "orders" ("id", "customer_id", "rfq_id", "status", "total_amount", "currency", `
          + '"title", "po_number", "from_rfq_number", "start_date", "delivery_date", "tenant_id", "created_at", "updated_at") '
          + `SELECT ?, ?, ?, 'new', ?, ?, num.n, num.n, ?, ?, ?, ?, ?, ? FROM num WHERE ${noOrder} RETURNING "id", "po_number"`,
        params: [...po.params, orderId, (rfq.customer_id as SqlValue) ?? null, rfqId, total, currency, rfqNo, now,
          nowText(new Date(rc.now.getTime() + (o.deliveryDays ?? 14) * DAY_MS)), (tenant as SqlValue) ?? null, now, now, rfqId, rfqNo],
      },
    ];
    if (items.length > 0) {
      statements.push({
        sql: 'INSERT INTO "order_items" ("id", "order_id", "product_name", "description", "quantity", "unit_price", "total_price", '
          + '"tenant_id", "created_at") SELECT json_extract(i."value", \'$.id\'), ?, json_extract(i."value", \'$.product_name\'), '
          + 'json_extract(i."value", \'$.description\'), json_extract(i."value", \'$.quantity\'), json_extract(i."value", \'$.unit_price\'), '
          + 'json_extract(i."value", \'$.total_price\'), ?, ? FROM json_each(?) i '
          + 'WHERE EXISTS (SELECT 1 FROM "orders" o WHERE o."id" = ?) ORDER BY i."key"',
        params: [orderId, (tenant as SqlValue) ?? null, now, JSON.stringify(items), orderId],
      });
    }
    const results = await runBatch(rc.driver, statements);
    const inserted = results[1].rows[0];
    if (inserted) {
      rc.effect?.({ kind: 'event', event: orderCreatedEvent(String(inserted.id), rfqId) });
      if (o.quoteWorkflowId || (await winsQuote(rc, rfqId, rfq))) {
        rc.effect?.({ kind: 'event', event: quoteWonEvent(rfqId, { order_id: String(inserted.id), ...(o.quoteWorkflowId ? { quote_workflow_id: o.quoteWorkflowId } : {}) }) });
      }
      return [{ order_id: inserted.id, po_number: inserted.po_number, created: true }];
    }
    if (o.allowAdditional) return [];
    const after = await existingOrder();
    return after ? [{ order_id: after.id, po_number: after.po_number ?? null, created: false }] : [];
}
