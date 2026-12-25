// quote_accept and order_create_from_rfq (docs/rebuild/PLAN.md Phase 1, item 5): accepting a quote and turning a
// request into an order are decided here, never by browser-side inserts into orders and order_items.
//
// quote_accept(p_rfq_id, p_details, p_choice, p_terms)   signed-in customer of the RFQ, or staff
//   - the RFQ must be quoted (status 'sent') with a price above zero; an RFQ that is already accepted and has its
//     order answers that order again (idempotent); anything else is refused with P0001 and a plain message
//   - writes the order through writeOrderFromRfq (RFQ approved, order + items, PO number), delivery date from the
//     request's lead-time choice
//   - while quote.no_account is on (roadmap WP 2.1) the customer must send p_details: {company_name, vat_id, billing,
//     delivery} with {address, city, zip_code, country} each; they are stored on the customer and the request. Staff
//     accept without them. The choice and the validity are checked first: a refused acceptance
//     changes no customer data
//   - p_choice (roadmap WP 2.4): {quote_version, lines: [{line_no, qty, speed}]} for a quote with choices, every line once.
//     The prices are the stored, approved ones (quote-choice.ts); a choice that is not on offer, that names a price, or
//     that belongs to another version of the quote is refused. Without it the requested quantities are ordered with
//     standard delivery. An accepted quote answers the same choice with its order again and refuses another one
//   - p_terms (roadmap WP 8.2, flag portal.po_terms): {po_number, payment_days, file_id} for payment by invoice against a
//     purchase order. Decided here (purchase-terms.ts) and stored in the batch of the order; without it, or with the flag
//     off, the customer pays as usual. An accepted quote refuses another purchase order
//   - the customer can accept a quote with choices to the end of its last valid day
// order_create_from_rfq(p_rfq_id, p_allow_additional, p_choice)   staff only
//   - any RFQ except a declined one; one order per RFQ unless p_allow_additional is true; the RFQ becomes approved
//   - p_choice as above, for what a customer answered by e-mail or phone; a further order copies the request as it stands
// Both answer rows [{order_id, po_number, created}].

import type { RpcContext, RpcSpec } from './registry';
import { partsTotal } from '../../business/quoted';
import { offerDay, validUntilDay } from '../../business/quote-options';
import { writeOrderFromRfq } from './order-from-quote';
import { checkTerms, sameTermsOrRaise } from './purchase-terms';
import { choiceArg, loadOffer, sameChoiceOrRaise, storedChoice } from './quote-choice';
import { DEFAULT_TENANT_ID } from '../constants';
import type { SqlStatement } from '../types';
import { boolArg, isObject, nowText, raise, RpcError, runBatch, runOne, uuidArg } from './util';

/** Working days of each lead-time choice, as calendar days to the delivery date (until lead_time_options exists). */
export const DELIVERY_DAYS: Readonly<Record<string, number>> = { urgent: 7, express: 14, standard: 21 };

function deliveryDaysOf(speed: unknown): number {
  return typeof speed === 'string' && DELIVERY_DAYS[speed] !== undefined ? DELIVERY_DAYS[speed] : 14;
}

async function loadRfq(rc: RpcContext, id: string | null) {
  if (!id) raise('rfq id is required');
  const row = (await runOne(rc.driver, {
    sql: 'SELECT "id", "status", "customer_id", "tenant_id", "parts_details", "delivery_speed", "rfq_number", "shipping_cost" FROM "rfqs" WHERE "id" = ?',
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

const offerOf = (rc: RpcContext, rfq: Awaited<ReturnType<typeof loadRfq>>) => loadOffer(rc, String(rfq.id), rfq.parts_details, rfq.shipping_cost);

const forbidden = (): never => {
  throw new RpcError('42501', 'permission denied', 403);
};

// ----- details at acceptance (roadmap WP 2.1) -----

export interface AcceptAddress { address: string; city: string; zip_code: string; country: string }
export interface AcceptDetails { company_name: string; vat_id: string; billing: AcceptAddress; delivery: AcceptAddress }

/** The portal matches this text (src/components/customer-portal/portalQuote.ts portalErrorText). */
export const DETAILS_MISSING = 'Company, VAT number and addresses are required to accept.';

const line = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  return s !== '' && s.length <= max ? s : null;
};

function addressOf(v: unknown): AcceptAddress | null {
  if (!isObject(v)) return null;
  const [address, city, zip, country] = [line(v.address, 300), line(v.city, 120), line(v.zip_code, 20), line(v.country, 80)];
  return address && city && zip && country ? { address, city, zip_code: zip, country } : null;
}

/** The checked details, or null when one is missing. No delivery address = the billing address. */
export function acceptDetails(v: unknown): AcceptDetails | null {
  if (!isObject(v)) return null;
  const company = line(v.company_name, 200);
  const vat = line(v.vat_id, 40);
  const billing = addressOf(v.billing);
  const delivery = v.delivery === undefined || v.delivery === null ? billing : addressOf(v.delivery);
  // Whether the number exists is asked elsewhere and never refuses an order (WP 8.2, src/vat in microns-ops); here it must have
  // at least four digits or letters.
  if (!company || !vat || vat.replace(/[^A-Za-z0-9]/g, '').length < 4 || !billing || !delivery) return null;
  return { company_name: company, vat_id: vat, billing, delivery };
}

async function detailsNeeded(rc: RpcContext): Promise<boolean> {
  const row = (await runOne(rc.driver, { sql: 'SELECT "enabled" FROM "feature_flags" WHERE "key" = \'quote.no_account\' AND "tenant_id" = ?', params: [DEFAULT_TENANT_ID] })).rows[0];
  return Number(row?.enabled ?? 0) === 1;
}

/** Billing address on the customer (orders and invoices read it there), delivery address on the request. */
function detailStatements(d: AcceptDetails, rfqId: string, customerId: string, now: string): SqlStatement[] {
  const b = d.billing;
  const s = d.delivery;
  return [
    {
      sql: 'UPDATE "customers" SET "company_name" = ?, "vat_tax_id" = ?, "address" = ?, "street_address" = ?, "city" = ?, "zip_code" = ?, "country" = ?, "updated_at" = ? WHERE "id" = ?',
      params: [d.company_name, d.vat_id, b.address, b.address, b.city, b.zip_code, b.country, now, customerId],
    },
    {
      sql: 'UPDATE "rfqs" SET "company_name" = ?, "vat_id" = ?, "address" = ?, "city" = ?, "zip_code" = ?, "country" = ?, "updated_at" = ? WHERE "id" = ? AND "status" = \'sent\'',
      params: [d.company_name, d.vat_id, s.address, s.city, s.zip_code, s.country, now, rfqId],
    },
  ];
}

export const quoteAccept: RpcSpec = {
  name: 'quote_accept',
  args: { p_rfq_id: { kind: 'uuid', required: true }, p_details: { kind: 'json_object', required: false }, p_choice: { kind: 'json_object', required: false }, p_terms: { kind: 'json_object', required: false } },
  result: 'rows',
  callers: ['signed_in'],
  async run(args, rc) {
    const rfq = await loadRfq(rc, uuidArg(args.p_rfq_id));
    const owns = typeof rfq.customer_id === 'string' && rc.ctx.customerIds.includes(rfq.customer_id);
    if (!rc.ctx.staff && !owns) forbidden();
    const choice = choiceArg(args.p_choice);
    if (rfq.status === 'approved') {
      const order = await existingOrder(rc, String(rfq.id));
      if (order) sameChoiceOrRaise(await offerOf(rc, rfq), choice);
      if (order) await sameTermsOrRaise(rc, order.id, args.p_terms);
      if (order) return [{ order_id: order.id, po_number: order.po_number ?? null, created: false }];
    }
    if (rfq.status !== 'sent') raise('This request has no quote to accept yet.');
    if (!(partsTotal(rfq.parts_details) > 0)) raise('This quote has no price yet.');
    const offer = await offerOf(rc, rfq);
    const day = offer?.options ? offerDay(offer.row) : null;
    if (!rc.ctx.staff && day && validUntilDay(day) < rc.now.toISOString().slice(0, 10)) raise('This quote has expired.');
    const by = rc.ctx.staff && !owns ? 'staff' : 'customer';
    storedChoice(offer, choice, by, rc.now); // refuses a choice that is not on offer, before the details are stored
    const terms = await checkTerms(rc, { id: rfq.id, customer_id: rfq.customer_id }, args.p_terms);
    if (owns && !rc.ctx.staff && await detailsNeeded(rc)) {
      const details = acceptDetails(args.p_details);
      if (!details) raise(DETAILS_MISSING);
      await runBatch(rc.driver, detailStatements(details, String(rfq.id), String(rfq.customer_id), nowText(rc.now)));
    }
    const rows = await writeOrderFromRfq(rc, String(rfq.id), rfq.tenant_id ?? null, { deliveryDays: deliveryDaysOf(rfq.delivery_speed), offer, choice, by, terms });
    // Two calls at once: the order of the other one stands, with its terms.
    if (terms && rows[0]?.created === false) await sameTermsOrRaise(rc, rows[0].order_id as string, args.p_terms);
    return rows;
  },
};

export const orderCreateFromRfq: RpcSpec = {
  name: 'order_create_from_rfq',
  args: { p_rfq_id: { kind: 'uuid', required: true }, p_allow_additional: { kind: 'bool', required: false }, p_choice: { kind: 'json_object', required: false } },
  result: 'rows',
  callers: ['signed_in'],
  async run(args, rc) {
    if (!rc.ctx.staff) forbidden();
    const rfq = await loadRfq(rc, uuidArg(args.p_rfq_id));
    if (rfq.status === 'rejected') raise('A declined request cannot become an order.');
    const allowAdditional = boolArg(args.p_allow_additional) === true;
    const choice = choiceArg(args.p_choice);
    if (choice && allowAdditional) raise('A further order cannot have a choice.');
    const rows = await writeOrderFromRfq(rc, String(rfq.id), rfq.tenant_id ?? null, {
      deliveryDays: deliveryDaysOf(rfq.delivery_speed),
      allowAdditional,
      ...(allowAdditional ? {} : { offer: await offerOf(rc, rfq), choice, by: 'staff' as const }),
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
