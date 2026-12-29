// create_order_from_quote (PHASE7_SPEC.md §4.7.2): the order and its items from an accepted quote, the rows the
// portal's Accept Quote writes; idempotent per RFQ (agent layer, service only).
//
// One batch with the order id generated here: the RFQ is approved, the order is inserted with its PO number computed
// inside the INSERT, and the items follow; each statement requires that no order exists yet for (rfq_id,
// from_rfq_number) (the items: that the new order exists). D1 runs the batch as one writer, so two calls for one RFQ
// write one order; the second answers the first one's order with created = false. No unique key is added to orders:
// staff and customers may still create further orders for an RFQ (§4.3.6).
//
// Quotes with choices (roadmap WP 2.4): the order carries the chosen quantities, prices and delivery date. In the same
// batch the request gets the chosen quantities and prices and quote_workflows.choice records them. The order comes first and
// is written only while the request is as it was read, and everything else only when that order exists: of two calls with two
// choices one writes, and the other one is refused.
//
// Delivery date: the working days of the choice, else those of the speed the request asked for, else the standard time of the
// offer, counted from today (business/working-days.ts). Until 29 Dec 2026 orders without a choice counted calendar days, so
// "21 working days" of the quote became three weeks; orders written before keep their date.
//
// VAT: orders.total_amount is net plus VAT, and sale_net, sale_vat_rule, sale_vat_rate and sale_vat_amount say how it came
// about (business/vat.ts, from the country and VAT number of the request). Until 28 Dec 2026 every order got 24%.
//
// Business events (roadmap WP 1.1): a call that wrote an order reports order_created, and quote_won when the RFQ was
// quoted and not approved yet (an approval in the dashboard has reported it) or the call came from a quote. Reported
// after the batch, so they can never fail the order.

import { roundNumeric } from '../codec';
import type { RpcContext, RpcSpec } from './registry';
import { poNumberSql } from './po-number';
import { orderCreatedEvent, quoteWonEvent } from '../../business/events';
import { quotedByStatus } from '../../business/quoted';
import { vatAmountOf, vatTreatment } from '../../business/vat';
import { partsWithChoice, surchargePartOf, workingDaysOfSpeed, type QuoteChoice, type StoredChoice } from '../../business/quote-options';
import { addWorkingDays } from '../../business/working-days';
import { termsStatement, type AcceptedTerms } from './purchase-terms';
import { loadOffer, OFFER_CHANGED, sameChoiceOrRaise, storedChoice, type SentOffer } from './quote-choice';
import {
  columnMeta,
  dec,
  DEC_ZERO,
  decAdd,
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
    const rfq = (await runOne(rc.driver, { sql: 'SELECT "parts_details", "shipping_cost" FROM "rfqs" WHERE "id" = ?', params: [qw.rfq_id] })).rows[0];
    // An answer by e-mail names no row of the options table: the requested quantities, which staff can change on the request.
    const offer = await loadOffer(rc, qw.rfq_id as string, rfq?.parts_details, rfq?.shipping_cost);
    return writeOrderFromRfq(rc, qw.rfq_id as string, qw.tenant_id ?? null, { quoteWorkflowId: qwId as string, offer, choice: null, by: 'staff' });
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
  /** Staff only: write a further order even when the RFQ already has one. */
  allowAdditional?: boolean;
  /** The quote that was won, when the order comes from one (event payload only). */
  quoteWorkflowId?: string;
  /** The quote that was sent, and the choice from it (null = as requested). */
  offer?: SentOffer | null;
  choice?: QuoteChoice | null;
  by?: StoredChoice['by'];
  /** Payment against a purchase order (roadmap WP 8.2), checked by the caller. */
  terms?: AcceptedTerms | null;
}

const DATE_TIME_OF_DAY = 'T12:00:00.000Z';

/** Item text of a line with express delivery, so that whoever makes the parts sees it. */
function withSpeed(description: unknown, days: number): string {
  return [String(description ?? '').trimEnd(), `Delivery: express, ${days} working days`].filter(Boolean).join('\n');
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
    if (before) sameChoiceOrRaise(o.offer ?? null, o.choice ?? null);
    if (before) return [{ order_id: before.id, po_number: before.po_number ?? null, created: false }];

    const chosen = storedChoice(o.offer ?? null, o.choice ?? null, o.by ?? 'staff', rc.now);
    const now = nowText(rc.now);
    const requested = Array.isArray(rfq.parts_details) ? (rfq.parts_details as unknown[]) : [];
    const parts = chosen
      ? partsWithChoice(requested.filter(isObject), chosen.lines, chosen.min_order_surcharge, (price, known) => ({ id: known?.id ?? rc.uuid(), rfq_id: rfqId, created_at: now, updated_at: now, ...surchargePartOf(price) }))
      : requested;
    const express = new Map((chosen?.lines ?? []).filter((l) => l.speed === 'express').map((l) => [l.part_id, l.days]));
    const subtotal = parts.reduce<Dec>((sum, p) => decAdd(sum, numericOrZero(p, 'total_price')), DEC_ZERO);
    const shipping = rfq.shipping_cost === null || rfq.shipping_cost === undefined ? DEC_ZERO : dec(rfq.shipping_cost);
    // Net, VAT and their sum apart (QA report of 28 Dec 2026, P1-4), by the rule the customer saw in the portal.
    const net = fromCodec(() => roundNumeric(columnMeta(schema, 'orders', 'sale_net'), decToNumber(decAdd(subtotal, shipping))));
    const vat = vatTreatment(rfq.country as string | null | undefined, rfq.vat_id as string | null | undefined);
    const vatAmount = vatAmountOf(Number(net), vat);
    const total = fromCodec(() => roundNumeric(columnMeta(schema, 'orders', 'total_amount'), Number(net) + (vatAmount ?? 0)));
    const currency = typeof rfq.currency === 'string' && rfq.currency !== '' ? rfq.currency : 'EUR';
    const tenant = rfq.tenant_id ?? qw.tenant_id;
    const unitCol = columnMeta(schema, 'order_items', 'unit_price');
    const totalCol = columnMeta(schema, 'order_items', 'total_price');
    const items = parts.map((p) => ({
      id: rc.uuid(),
      product_name: txt(p, 'product_name') ?? '',
      description: isObject(p) && express.has(p.id as string) ? withSpeed(txt(p, 'description'), express.get(p.id as string) as number) : (txt(p, 'description') ?? ''),
      quantity: intText(nonEmpty(isObject(p) ? txt(p, 'quantity') : null)) ?? 0,
      unit_price: fromCodec(() => roundNumeric(unitCol, decToNumber(numericOrZero(p, 'unit_price')))),
      total_price: fromCodec(() => roundNumeric(totalCol, decToNumber(numericOrZero(p, 'total_price')))),
    }));

    const orderId = rc.uuid();
    // With allowAdditional the guard is a tautology that still binds its two parameters.
    const noOrder = o.allowAdditional
      ? '(? IS NOT NULL OR ? IS NOT NULL OR 1)'
      : 'NOT EXISTS (SELECT 1 FROM "orders" o WHERE o."rfq_id" = ? AND o."from_rfq_number" = ?)';
    const po = poNumberSql(rc.now);
    const approve = chosen
      ? [
          {
            sql: 'UPDATE "rfqs" SET "status" = \'approved\', "parts_details" = ?, "total_amount" = ?, "updated_at" = ? WHERE "id" = ? AND EXISTS (SELECT 1 FROM "orders" o WHERE o."id" = ?)',
            params: [JSON.stringify(parts), decToNumber(subtotal), now, rfqId, orderId],
          },
          {
            sql: 'UPDATE "quote_workflows" SET "choice" = ?, "total_amount" = ?, "updated_at" = ? WHERE "id" = ? AND EXISTS (SELECT 1 FROM "orders" o WHERE o."id" = ?)',
            params: [JSON.stringify(chosen), chosen.total_net, now, o.offer?.row.id as string, orderId],
          },
        ]
      : [];
    // The offer that was read is still the one on the request and on the latest sent quote.
    const unchanged = chosen
      ? { sql: ' AND EXISTS (SELECT 1 FROM "rfqs" r WHERE r."id" = ? AND r."status" IS ? AND r."parts_details" IS ? AND r."shipping_cost" IS ?)'
          + ' AND EXISTS (SELECT 1 FROM "quote_workflows" q WHERE q."id" = ? AND q."status" <> \'cancelled\' AND q."pricing" IS ?)',
          params: [rfqId, rfqRow?.status ?? null, rfqRow?.parts_details ?? null, rfqRow?.shipping_cost ?? null, o.offer?.row.id as string, o.offer?.row.pricing as string] }
      : { sql: '', params: [] };
    const deliveryDay = chosen ? chosen.delivery_date : addWorkingDays(rc.now, workingDaysOfSpeed(rfq.delivery_speed));
    const deliveryDate = new Date(`${deliveryDay}${DATE_TIME_OF_DAY}`);
    const statements = [
      ...(chosen ? [] : [{
        sql: `UPDATE "rfqs" SET "status" = 'approved', "updated_at" = ? WHERE "id" = ? AND ${noOrder}`,
        params: [now, rfqId, rfqId, rfqNo],
      }]),
      {
        sql: `WITH num AS (SELECT ${po.sql} AS n) INSERT INTO "orders" ("id", "customer_id", "rfq_id", "status", "total_amount", "currency", `
          + '"title", "po_number", "from_rfq_number", "start_date", "delivery_date", "tenant_id", "created_at", "updated_at", "sale_net", "sale_vat_rule", "sale_vat_rate", "sale_vat_amount") '
          + `SELECT ?, ?, ?, 'new', ?, ?, num.n, num.n, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM num WHERE ${noOrder}${unchanged.sql} RETURNING "id", "po_number"`,
        params: [...po.params, orderId, (rfq.customer_id as SqlValue) ?? null, rfqId, total, currency, rfqNo, now,
          nowText(deliveryDate), (tenant as SqlValue) ?? null, now, now, net, vat.kind, vat.kind === 'greek' ? vat.rate : vat.kind === 'reverse_charge' ? 0 : null, vatAmount, rfqId, rfqNo, ...unchanged.params],
      },
      ...approve,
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
    if (o.terms) statements.push(termsStatement(o.terms, orderId, rfqId, rc.ctx.uid, now));
    const results = await runBatch(rc.driver, statements);
    const inserted = results[chosen ? 0 : 1].rows[0];
    if (inserted) {
      rc.effect?.({ kind: 'event', event: orderCreatedEvent(String(inserted.id), rfqId) });
      if (o.quoteWorkflowId || (await winsQuote(rc, rfqId, rfq))) {
        rc.effect?.({ kind: 'event', event: quoteWonEvent(rfqId, { order_id: String(inserted.id), ...(o.quoteWorkflowId ? { quote_workflow_id: o.quoteWorkflowId } : {}) }) });
      }
      return [{ order_id: inserted.id, po_number: inserted.po_number, created: true }];
    }
    if (o.allowAdditional) return [];
    const after = await existingOrder();
    if (chosen && !after) raise(OFFER_CHANGED);
    // The other call won: its choice stands.
    if (after && o.choice) sameChoiceOrRaise(await loadOffer(rc, rfqId, rfqRow?.parts_details, rfqRow?.shipping_cost), o.choice);
    return after ? [{ order_id: after.id, po_number: after.po_number ?? null, created: false }] : [];
}
