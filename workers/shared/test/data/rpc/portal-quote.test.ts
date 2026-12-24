// Customer-portal quote rules (rebuild Phase 5): the rfqs column guards on status and prices (policy/guards.ts), and
// the RPCs quote_decline and my_quote_offer (src/data/rpc/portal-quote.ts). Every value is synthetic.

import { describe, expect, it } from 'vitest';
import { partsWithoutPrices, UNKNOWN_CURRENT } from '../../../src/data/policy/guards';
import { addUser, attempt, makeWorld, user, type World } from './harness';

const CUST_UID = '30000000-0000-4000-8000-000000000001';
const OTHER_UID = '30000000-0000-4000-8000-000000000002';
const STAFF_UID = '30000000-0000-4000-8000-000000000003';
const CUST = 'c3000000-0000-4000-8000-000000000001';
const RFQ = 'a3000000-0000-4000-8000-000000000001';

const pricedParts = [{ id: 'p1', product_name: 'Part 1', description: 'Material: 6061', quantity: 2, unit_price: 50, total_price: 100 }];
const unpricedParts = [{ id: 'p1', product_name: 'Part 1', description: 'Material: 6061', quantity: 2, unit_price: 0, total_price: 0 }];

async function world(status: string, parts: unknown[]): Promise<World> {
  const w = makeWorld();
  addUser(w, CUST_UID, 'cust@example.test', ['customer']);
  addUser(w, OTHER_UID, 'other@example.test', ['customer']);
  addUser(w, STAFF_UID, 'staff@example.test', ['sales_rep']);
  await w.insert('customers', [{ id: CUST, email: 'cust@example.test', company_name: 'Cust', user_id: CUST_UID, status: 'active' }]);
  w.exec(`INSERT INTO "rfqs" ("id", "company_name", "rfq_number", "status", "customer_id", "parts_details", "shipping_cost", "currency", "total_amount")
    VALUES ('${RFQ}', 'Cust', 'RFQ-06122026-7', '${status}', '${CUST}', '${JSON.stringify(parts)}', 0, 'EUR', 0)`);
  return w;
}

const asCustomer = (w: World) => w.ctx(user(CUST_UID, 'cust@example.test'), { customerIds: [CUST] });
const asOther = (w: World) => w.ctx(user(OTHER_UID, 'other@example.test'), { customerIds: [] });
const asStaff = (w: World) => w.ctx(user(STAFF_UID, 'staff@example.test'), { staff: true, roles: ['sales_rep'] });
const denied = (column: string) => ({ error: { code: '42501', message: `permission denied for column ${column}` } });

describe('partsWithoutPrices', () => {
  it('accepts no prices and refuses any price or unreadable value', () => {
    expect(partsWithoutPrices(undefined)).toBe(true);
    expect(partsWithoutPrices(null)).toBe(true);
    expect(partsWithoutPrices([])).toBe(true);
    expect(partsWithoutPrices(unpricedParts)).toBe(true);
    expect(partsWithoutPrices(JSON.stringify(unpricedParts))).toBe(true);
    expect(partsWithoutPrices([{ quantity: 3, unit_price: null, total_price: '' }])).toBe(true);
    expect(partsWithoutPrices([{ quantity: 3, total_price: '0' }])).toBe(true);
    expect(partsWithoutPrices(pricedParts)).toBe(false);
    expect(partsWithoutPrices([{ unitPrice: 1 }])).toBe(false);
    expect(partsWithoutPrices([{ price: '12.5' }])).toBe(false);
    expect(partsWithoutPrices([{ total_price: 'abc' }])).toBe(false);
    expect(partsWithoutPrices('{not json')).toBe(false);
    expect(partsWithoutPrices({ unit_price: 0 })).toBe(false);
    expect(partsWithoutPrices([1])).toBe(false);
    expect(UNKNOWN_CURRENT).toBeTypeOf('symbol');
  });
});

describe('rfqs column guards for customers (Edit Specs)', () => {
  it('lets a customer change the specs of an unpriced request', async () => {
    const w = await world('draft', unpricedParts);
    const edited = [{ ...unpricedParts[0], quantity: 5, description: 'Material: 7075' }];
    await w.update('rfqs', { parts_details: edited }, { id: RFQ }, asCustomer(w));
    expect(w.rows('rfqs', '"id" = ?', RFQ)[0].parts_details).toEqual(edited);
  });

  it('refuses a customer who writes prices into the parts, and one who changes the parts of a priced quote', async () => {
    const w = await world('received', unpricedParts);
    expect(await attempt(() => w.update('rfqs', { parts_details: pricedParts }, { id: RFQ }, asCustomer(w)))).toEqual(denied('parts_details'));
    const priced = await world('sent', pricedParts);
    const cheaper = [{ ...pricedParts[0], unit_price: 1, total_price: 2 }];
    expect(await attempt(() => priced.update('rfqs', { parts_details: cheaper }, { id: RFQ }, asCustomer(priced)))).toEqual(denied('parts_details'));
    const moreParts = [{ ...pricedParts[0], quantity: 20 }];
    expect(await attempt(() => priced.update('rfqs', { parts_details: moreParts }, { id: RFQ }, asCustomer(priced)))).toEqual(denied('parts_details'));
    expect(priced.rows('rfqs', '"id" = ?', RFQ)[0].parts_details).toEqual(pricedParts);
  });

  it('accepts a write-back of the priced parts as read', async () => {
    const w = await world('sent', pricedParts);
    const rows = await w.update('rfqs', { parts_details: pricedParts, title: 'Renamed' }, { id: RFQ }, asCustomer(w));
    expect(rows).toHaveLength(1);
    expect(w.rows('rfqs', '"id" = ?', RFQ)[0].title).toBe('Renamed');
  });

  it('refuses a customer who changes status, totals, shipping or currency', async () => {
    const w = await world('sent', pricedParts);
    const c = asCustomer(w);
    expect(await attempt(() => w.update('rfqs', { status: 'approved' }, { id: RFQ }, c))).toEqual(denied('status'));
    expect(await attempt(() => w.update('rfqs', { status: 'rejected' }, { id: RFQ }, c))).toEqual(denied('status'));
    expect(await attempt(() => w.update('rfqs', { total_amount: 1 }, { id: RFQ }, c))).toEqual(denied('total_amount'));
    expect(await attempt(() => w.update('rfqs', { shipping_cost: 99 }, { id: RFQ }, c))).toEqual(denied('shipping_cost'));
    expect(await attempt(() => w.update('rfqs', { currency: 'HUF' }, { id: RFQ }, c))).toEqual(denied('currency'));
    expect(w.rows('rfqs', '"id" = ?', RFQ)[0].status).toBe('sent');
  });

  it('lets a customer insert an unpriced draft only', async () => {
    const w = await world('draft', unpricedParts);
    const c = asCustomer(w);
    const base = { company_name: 'Cust', customer_id: CUST, title: 'Copy' };
    const rows = await w.insert('rfqs', [{ ...base, status: 'draft', parts_details: unpricedParts, total_amount: 0 }], c);
    expect(rows).toHaveLength(1);
    expect(await attempt(() => w.insert('rfqs', [{ ...base, status: 'sent' }], c))).toEqual(denied('status'));
    expect(await attempt(() => w.insert('rfqs', [{ ...base, parts_details: pricedParts }], c))).toEqual(denied('parts_details'));
    expect(await attempt(() => w.insert('rfqs', [{ ...base, total_amount: 412 }], c))).toEqual(denied('total_amount'));
  });

  it('does not bind staff', async () => {
    const w = await world('received', unpricedParts);
    await w.update('rfqs', { parts_details: pricedParts, status: 'sent', total_amount: 100, shipping_cost: 10 }, { id: RFQ }, asStaff(w));
    expect(w.rows('rfqs', '"id" = ?', RFQ)[0]).toMatchObject({ status: 'sent', total_amount: 100, shipping_cost: 10 });
  });
});

describe('quote_decline', () => {
  it('declines a quoted request of the caller, once', async () => {
    const w = await world('sent', pricedParts);
    expect(await w.rpc('quote_decline', { p_rfq_id: RFQ }, asCustomer(w), 'rest')).toEqual([{ rfq_id: RFQ, status: 'rejected' }]);
    expect(w.rows('rfqs', '"id" = ?', RFQ)[0].status).toBe('rejected');
    expect(await w.rpc('quote_decline', { p_rfq_id: RFQ }, asCustomer(w), 'rest')).toEqual([{ rfq_id: RFQ, status: 'rejected' }]);
  });

  it('refuses a request without a quote, an accepted one and another customer', async () => {
    const w = await world('received', unpricedParts);
    expect(await attempt(() => w.rpc('quote_decline', { p_rfq_id: RFQ }, asCustomer(w), 'rest')))
      .toEqual({ error: { code: 'P0001', message: 'This request has no quote to decline.' } });
    const accepted = await world('approved', pricedParts);
    expect(await attempt(() => accepted.rpc('quote_decline', { p_rfq_id: RFQ }, asCustomer(accepted), 'rest')))
      .toEqual({ error: { code: 'P0001', message: 'This request has no quote to decline.' } });
    const other = await world('sent', pricedParts);
    expect(await attempt(() => other.rpc('quote_decline', { p_rfq_id: RFQ }, asOther(other), 'rest')))
      .toEqual({ error: { code: '42501', message: 'permission denied' } });
    expect(other.rows('rfqs', '"id" = ?', RFQ)[0].status).toBe('sent');
  });
});

describe('my_quote_offer', () => {
  function addQuote(w: World, version: number, createdAt: string, sentAt: string | null, pdf: string | null, status = sentAt ? 'sent' : 'pricing') {
    w.exec(`INSERT INTO "quote_workflows" ("id", "rfq_id", "quote_version", "workflow_instance_id", "status", "created_at", "sent_at", "quote_pdf_r2_key")
      VALUES ('b300000${version}-0000-4000-8000-000000000001', '${RFQ}', ${version}, 'quote-${RFQ}-v${version}', '${status}',
      '${createdAt}', ${sentAt ? `'${sentAt}'` : 'NULL'}, ${pdf ? `'${pdf}'` : 'NULL'})`);
  }

  it('answers nothing when no quote was e-mailed', async () => {
    const w = await world('sent', pricedParts);
    expect(await w.rpc('my_quote_offer', { p_rfq_id: RFQ }, asCustomer(w), 'rest')).toEqual([]);
    addQuote(w, 1, '2026-12-01T09:00:00+00:00', null, null);
    expect(await w.rpc('my_quote_offer', { p_rfq_id: RFQ }, asCustomer(w), 'rest')).toEqual([]);
  });

  it('answers the latest e-mailed quote with the validity printed on the offer', async () => {
    const w = await world('sent', pricedParts);
    addQuote(w, 1, '2026-11-20T09:00:00+00:00', '2026-11-20T10:00:00+00:00', `quotes/${RFQ}/v1/quote.pdf`, 'cancelled');
    addQuote(w, 2, '2026-12-01T09:00:00+00:00', '2026-12-01T11:00:00+00:00', `quotes/${RFQ}/v2/quote.pdf`, 'follow_up');
    addQuote(w, 3, '2026-12-05T09:00:00+00:00', '2026-12-05T10:00:00+00:00', `quotes/${RFQ}/v3/quote.pdf`, 'cancelled');
    expect(await w.rpc('my_quote_offer', { p_rfq_id: RFQ }, asCustomer(w), 'rest')).toEqual([{
      quote_version: 2, offer_date: '2026-12-01', valid_until: '2026-12-15', sent_at: '2026-12-01T11:00:00+00:00', pdf_emailed: true,
    }]);
  });

  it('skips a superseded (cancelled) quote', async () => {
    const w = await world('sent', pricedParts);
    addQuote(w, 1, '2026-11-20T09:00:00+00:00', '2026-11-20T10:00:00+00:00', `quotes/${RFQ}/v1/quote.pdf`, 'cancelled');
    expect(await w.rpc('my_quote_offer', { p_rfq_id: RFQ }, asCustomer(w), 'rest')).toEqual([]);
  });

  it('is refused to another customer', async () => {
    const w = await world('sent', pricedParts);
    expect(await attempt(() => w.rpc('my_quote_offer', { p_rfq_id: RFQ }, asOther(w), 'rest')))
      .toEqual({ error: { code: '42501', message: 'permission denied' } });
  });

  it('never gives the customer the cost, the margin or the pricing of the offer (roadmap WP 4.2)', async () => {
    const w = await world('sent', pricedParts);
    addQuote(w, 1, '2026-12-01T09:00:00+00:00', '2026-12-02T09:00:00+00:00', `quotes/${RFQ}/v1/quote.pdf`);
    w.exec(`UPDATE "quote_workflows" SET "pricing" = '{"lines":[{"partner_cost":{"unit_cost":7.77},"partner_price":{"margin":0.37}}]}'`);
    const offer = await w.rpc('my_quote_offer', { p_rfq_id: RFQ }, asCustomer(w), 'rest') as Array<Record<string, unknown>>;
    expect(Object.keys(offer[0]).sort()).toEqual(['offer_date', 'pdf_emailed', 'quote_version', 'sent_at', 'valid_until']);
    // The tables themselves are staff only: test/data/policy/policy-matrix.expected.json.
  });
});
