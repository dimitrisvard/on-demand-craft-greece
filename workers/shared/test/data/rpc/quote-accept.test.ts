// quote_accept and order_create_from_rfq (src/data/rpc/quote-accept.ts). Every value is synthetic.

import { describe, expect, it } from 'vitest';
import { addUser, attempt, makeWorld, user, type World } from './harness';
import { addWorkingDays } from '../../../src/business/working-days';

const CUST_UID = '20000000-0000-4000-8000-000000000001';
const OTHER_UID = '20000000-0000-4000-8000-000000000002';
const STAFF_UID = '20000000-0000-4000-8000-000000000003';
const CUST = 'c2000000-0000-4000-8000-000000000001';
const RFQ = 'a2000000-0000-4000-8000-000000000001';

const priced = JSON.stringify([{ product_name: 'Part 1', quantity: 2, unit_price: 50, total_price: 100 }]);
const unpriced = JSON.stringify([{ product_name: 'Part 1', quantity: 2, unit_price: 0, total_price: 0 }]);

async function world(status: string, parts: string, speed: string | null = null): Promise<World> {
  const w = makeWorld();
  addUser(w, CUST_UID, 'cust@example.test', ['customer']);
  addUser(w, OTHER_UID, 'other@example.test', ['customer']);
  addUser(w, STAFF_UID, 'staff@example.test', ['sales_rep']);
  await w.insert('customers', [{ id: CUST, email: 'cust@example.test', company_name: 'Cust', user_id: CUST_UID, status: 'active' }]);
  w.exec(`INSERT INTO "rfqs" ("id", "company_name", "rfq_number", "status", "customer_id", "parts_details", "delivery_speed", "shipping_cost", "currency")
    VALUES ('${RFQ}', 'Cust', 'RFQ-06122026-5', '${status}', '${CUST}', '${parts}', ${speed ? `'${speed}'` : 'NULL'}, 0, 'EUR')`);
  return w;
}

const asCustomer = (w: World) => w.ctx(user(CUST_UID, 'cust@example.test'), { customerIds: [CUST] });
const asOther = (w: World) => w.ctx(user(OTHER_UID, 'other@example.test'), { customerIds: [] });
const asStaff = (w: World) => w.ctx(user(STAFF_UID, 'staff@example.test'), { staff: true, roles: ['sales_rep'] });

describe('quote_accept', () => {
  it('refuses an unpriced quote and a request without a quote', async () => {
    const w = await world('sent', unpriced);
    expect(await attempt(() => w.rpc('quote_accept', { p_rfq_id: RFQ }, asCustomer(w), 'rest')))
      .toEqual({ error: { code: 'P0001', message: 'This quote has no price yet.' } });
    const draft = await world('draft', priced);
    expect(await attempt(() => draft.rpc('quote_accept', { p_rfq_id: RFQ }, asCustomer(draft), 'rest')))
      .toEqual({ error: { code: 'P0001', message: 'This request has no quote to accept yet.' } });
    expect(w.rows('orders')).toHaveLength(0);
  });

  it('refuses a customer who does not own the request', async () => {
    const w = await world('sent', priced);
    expect(await attempt(() => w.rpc('quote_accept', { p_rfq_id: RFQ }, asOther(w), 'rest')))
      .toEqual({ error: { code: '42501', message: 'permission denied' } });
  });

  it('creates exactly one order when accepted twice, with the delivery date of the lead-time choice', async () => {
    const w = await world('sent', priced, 'urgent');
    const first = (await w.rpc('quote_accept', { p_rfq_id: RFQ }, asCustomer(w), 'rest')) as Array<Record<string, unknown>>;
    expect(first[0]).toMatchObject({ created: true });
    const second = (await w.rpc('quote_accept', { p_rfq_id: RFQ }, asCustomer(w), 'rest')) as Array<Record<string, unknown>>;
    expect(second[0]).toMatchObject({ order_id: first[0].order_id, created: false });
    const orders = w.rows('orders');
    expect(orders).toHaveLength(1);
    expect(w.rows('order_items')).toHaveLength(1);
    expect(w.rows('rfqs', '"id" = ?', RFQ)[0].status).toBe('approved');
    expect(String(orders[0].delivery_date).slice(0, 10)).toBe(addWorkingDays(w.now, 7));
  });
});

describe('quote_accept with quote.no_account on: the details', () => {
  const billing = { address: 'Street 1', city: 'Town', zip_code: '12345', country: 'Germany' };
  const details = { company_name: ' Cust  GmbH ', vat_id: 'DE 123 456 789', billing };
  const MISSING = { error: { code: 'P0001', message: 'Company, VAT number and addresses are required to accept.' } };
  const on = (w: World): World => {
    w.exec(`UPDATE "feature_flags" SET "enabled" = 1 WHERE "key" = 'quote.no_account'`);
    return w;
  };

  it('refuses without one of them and creates nothing', async () => {
    const w = on(await world('sent', priced));
    const bad = [undefined, null, {}, 'x', { ...details, company_name: ' ' }, { ...details, vat_id: '-' }, { ...details, vat_id: undefined },
      { ...details, billing: { ...billing, city: '' } }, { ...details, delivery: { address: 'Street 2' } }, { ...details, delivery: 'x' }, { ...details, company_name: 'x'.repeat(201) }];
    for (const p_details of bad) {
      expect(await attempt(() => w.rpc('quote_accept', { p_rfq_id: RFQ, ...(p_details === undefined ? {} : { p_details }) }, asCustomer(w), 'rest')), JSON.stringify(p_details)).toEqual(MISSING);
    }
    expect([w.rows('orders').length, w.rows('rfqs')[0].status, w.rows('customers')[0].company_name]).toEqual([0, 'sent', 'Cust']);
  });

  it('stores the billing address on the customer and the delivery address on the request, then creates the order', async () => {
    const w = on(await world('sent', priced));
    const delivery = { address: 'Dock 2', city: 'Port', zip_code: '99999', country: 'Austria' };
    const [r] = (await w.rpc('quote_accept', { p_rfq_id: RFQ, p_details: { ...details, delivery } }, asCustomer(w), 'rest')) as Array<Record<string, unknown>>;
    expect(r).toMatchObject({ created: true });
    expect(w.rows('customers')[0]).toMatchObject({ company_name: 'Cust GmbH', vat_tax_id: 'DE 123 456 789', street_address: 'Street 1', ...billing });
    expect(w.rows('rfqs')[0]).toMatchObject({ company_name: 'Cust GmbH', vat_id: 'DE 123 456 789', status: 'approved', ...delivery });
    // Accepted before: the same order again, without details.
    expect(await w.rpc('quote_accept', { p_rfq_id: RFQ }, asCustomer(w), 'rest')).toMatchObject([{ order_id: r.order_id, created: false }]);
  });

  it('another customer stores nothing; staff accept without details; with the flag off nothing is asked or stored', async () => {
    const w = on(await world('sent', priced));
    expect(await attempt(() => w.rpc('quote_accept', { p_rfq_id: RFQ, p_details: details }, asOther(w), 'rest'))).toEqual({ error: { code: '42501', message: 'permission denied' } });
    expect(w.rows('customers')[0]).toMatchObject({ company_name: 'Cust', vat_tax_id: '' });
    expect(await w.rpc('quote_accept', { p_rfq_id: RFQ }, asStaff(w), 'rest')).toMatchObject([{ created: true }]);
    const off = await world('sent', priced);
    expect(await off.rpc('quote_accept', { p_rfq_id: RFQ, p_details: details }, asCustomer(off), 'rest')).toMatchObject([{ created: true }]);
    expect(off.rows('customers')[0]).toMatchObject({ company_name: 'Cust', vat_tax_id: '' });
  });
});

describe('order_create_from_rfq', () => {
  it('is staff only', async () => {
    const w = await world('draft', priced);
    expect(await attempt(() => w.rpc('order_create_from_rfq', { p_rfq_id: RFQ }, asCustomer(w), 'rest')))
      .toEqual({ error: { code: '42501', message: 'permission denied' } });
  });

  it('creates one order per request unless an additional one is asked for, and approves the request', async () => {
    const w = await world('draft', priced);
    await w.rpc('order_create_from_rfq', { p_rfq_id: RFQ }, asStaff(w), 'rest');
    await w.rpc('order_create_from_rfq', { p_rfq_id: RFQ }, asStaff(w), 'rest');
    expect(w.rows('orders')).toHaveLength(1);
    expect(w.rows('rfqs', '"id" = ?', RFQ)[0].status).toBe('approved');
    w.tick(1000);
    const extra = (await w.rpc('order_create_from_rfq', { p_rfq_id: RFQ, p_allow_additional: true }, asStaff(w), 'rest')) as Array<Record<string, unknown>>;
    expect(extra[0]).toMatchObject({ created: true });
    expect(w.rows('orders')).toHaveLength(2);
  });

  it('refuses a declined request', async () => {
    const w = await world('rejected', priced);
    expect(await attempt(() => w.rpc('order_create_from_rfq', { p_rfq_id: RFQ }, asStaff(w), 'rest')))
      .toEqual({ error: { code: 'P0001', message: 'A declined request cannot become an order.' } });
  });
});
