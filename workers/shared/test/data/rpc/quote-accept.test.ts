// quote_accept and order_create_from_rfq (src/data/rpc/quote-accept.ts). Every value is synthetic.

import { describe, expect, it } from 'vitest';
import { addUser, attempt, makeWorld, user, type World } from './harness';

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
    const days = (Date.parse(String(orders[0].delivery_date)) - w.now.getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(7);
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
