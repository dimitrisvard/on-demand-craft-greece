// create_order_from_quote on D1 (PHASE7_SPEC.md §4.7.2, §4.3.6, §5.7 "RPC and hooks"): one guarded batch makes the
// call idempotent per RFQ without a unique key on orders, so a second call (also a concurrent one) answers the first
// order with created = false and writes nothing, while staff can still add a second order for the same RFQ. Totals
// are rounded as numeric(10,2) does. Every value is synthetic (G7-6).

import { describe, expect, it } from 'vitest';
import { addUser, attempt, makeWorld, user, T1, type World } from './harness';

const CUSTOMER = 'c3000000-0000-4000-8000-000000000001';
const RFQ = 'a3000000-0000-4000-8000-000000000001';
const QW = 'd3000000-0000-4000-8000-000000000001';
const STAFF = '13000000-0000-4000-8000-000000000001';

type Created = Array<{ order_id: string; po_number: string; created: boolean }>;

async function quoteWorld(): Promise<World> {
  const w = makeWorld();
  addUser(w, STAFF, 'staff@example.test', ['sales_rep']);
  await w.insert('customers', { id: CUSTOMER, email: 'buyer@example.test', company_name: 'Buyer Ltd', status: 'active' });
  await w.insert('rfqs', {
    id: RFQ, company_name: 'Buyer Ltd', customer_id: CUSTOMER, rfq_number: 'RFQ-06122026-4', status: 'quoted', currency: 'EUR',
    shipping_cost: 5, country: 'Greece',
    parts_details: [
      { product_name: 'Bracket', description: 'Laser cut', quantity: '3', unit_price: '10.005', total_price: '30.015' },
      { product_name: 'Cover', quantity: 2, total_price: 20 },
      { quantity: '' },
    ],
  });
  await w.insert('quote_workflows', { id: QW, rfq_id: RFQ, workflow_instance_id: `quote-${RFQ}-v1` });
  w.tick();
  return w;
}

const create = (w: World) => w.rpc('create_order_from_quote', { p_quote_workflow_id: QW }) as Promise<Created>;

describe('create_order_from_quote', () => {
  it('writes the order, its items and the approved RFQ as the portal does', async () => {
    const w = await quoteWorld();
    const [r] = await create(w);
    expect(r).toEqual({ order_id: expect.any(String), po_number: 'PO-06122026-1', created: true });
    expect(w.rows('orders')).toEqual([expect.objectContaining({
      id: r.order_id, customer_id: CUSTOMER, rfq_id: RFQ, status: 'new', currency: 'EUR', title: 'PO-06122026-1', po_number: 'PO-06122026-1',
      from_rfq_number: 'RFQ-06122026-4', tenant_id: T1,
      // 30.015 + 20 + 0 + 5 = 55.015 → numeric(10,2); a customer in Greece pays 24% on it
      sale_net: 55.02, sale_vat_rule: 'greek', sale_vat_rate: 0.24, sale_vat_amount: 13.2, total_amount: 68.22,
      start_date: '2026-12-06T10:00:01+00:00', delivery_date: '2027-01-07T12:00:00+00:00', created_at: '2026-12-06T10:00:01+00:00',
    })]);
    expect(w.rows('order_items').map((i) => [i.order_id, i.product_name, i.description, i.quantity, i.unit_price, i.total_price, i.tenant_id])).toEqual([
      [r.order_id, 'Bracket', 'Laser cut', 3, 10.01, 30.02, T1],
      [r.order_id, 'Cover', '', 2, 0, 20, T1],
      [r.order_id, '', '', 0, 0, 0, T1],
    ]);
    expect(w.rows('rfqs', '"id" = ?', RFQ)[0]).toMatchObject({ status: 'approved', updated_at: '2026-12-06T10:00:01+00:00' });
  });

  it.each([
    [null, '2027-01-07'], // the 21 working days of the offer, without 25 December, 1 and 6 January
    ['standard', '2027-01-07'],
    ['express', '2026-12-24'],
    ['urgent', '2026-12-15'],
  ])('the delivery date counts working days: speed %s', async (delivery_speed, day) => {
    const w = await quoteWorld();
    await w.update('rfqs', { delivery_speed }, { id: RFQ });
    await create(w);
    expect(String(w.rows('orders')[0].delivery_date).slice(0, 10)).toBe(day);
  });

  it.each([
    ['Italy', 'IT12345678901', 'reverse_charge', 0, 0],
    ['Italy', null, 'on_invoice', null, null],
    ['Italy', 'N/A', 'on_invoice', null, null],
    ['Italy', 'EL123456789', 'on_invoice', null, null],
    ['Norway', 'NO123456789', 'on_invoice', null, null],
    [null, null, 'on_invoice', null, null],
  ])('%s, VAT number %s: %s, and the order shows the net amount of the quote', async (country, vat_id, rule, rate, amount) => {
    const w = await quoteWorld();
    await w.update('rfqs', { country, vat_id }, { id: RFQ });
    await create(w);
    expect(w.rows('orders')[0]).toMatchObject({ sale_net: 55.02, sale_vat_rule: rule, sale_vat_rate: rate, sale_vat_amount: amount, total_amount: 55.02 });
  });

  it('a second call answers the first order with created = false and writes nothing', async () => {
    const w = await quoteWorld();
    const [first] = await create(w);
    w.tick();
    const snapshot = [w.rows('orders'), w.rows('order_items'), w.rows('rfqs')];
    expect(await create(w)).toEqual([{ order_id: first.order_id, po_number: first.po_number, created: false }]);
    expect([w.rows('orders'), w.rows('order_items'), w.rows('rfqs')]).toEqual(snapshot);
  });

  it('staff can still add a second order for the same RFQ and RFQ number; the function keeps answering the first one', async () => {
    const w = await quoteWorld();
    const [first] = await create(w);
    w.tick();
    const staff = w.ctx(user(STAFF, 'staff@example.test'), { roles: ['sales_rep'], staff: true });
    const [second] = await w.insert('orders', { title: 'Repeat order', rfq_id: RFQ, customer_id: CUSTOMER, from_rfq_number: 'RFQ-06122026-4', po_number: 'PO-06122026-2' }, staff);
    expect(second).toMatchObject({ rfq_id: RFQ, from_rfq_number: 'RFQ-06122026-4' });
    expect(w.rows('orders')).toHaveLength(2);
    w.tick();
    expect(await create(w)).toEqual([{ order_id: first.order_id, po_number: first.po_number, created: false }]);
    expect(w.rows('orders')).toHaveLength(2);
    expect(w.rows('order_items')).toHaveLength(3);
  });

  it('two concurrent calls write one order and one set of items', async () => {
    const w = await quoteWorld();
    const results = (await Promise.all([create(w), create(w)])).map((r) => r[0]);
    expect(results.map((r) => r.created).sort()).toEqual([false, true]);
    expect(results[0].order_id).toBe(results[1].order_id);
    expect(results[0].po_number).toBe(results[1].po_number);
    expect(w.rows('orders')).toHaveLength(1);
    expect(w.rows('order_items')).toHaveLength(3);
  });

  it("numbers the order after the day's largest PO number, inside the insert", async () => {
    const w = await quoteWorld();
    await w.insert('orders', [{ title: 'o', po_number: 'PO-06122026-7' }, { title: 'o', po_number: 'PO-05122026-30' }]);
    const [r] = await create(w);
    expect(r.po_number).toBe('PO-06122026-8');
    expect(await w.rpc('next_po_number')).toBe('PO-06122026-9');
  });

  it('an unknown quote workflow answers P0001 and writes nothing', async () => {
    const w = await quoteWorld();
    expect(await attempt(() => w.rpc('create_order_from_quote', { p_quote_workflow_id: 'd3000000-0000-4000-8000-0000000000ff' })))
      .toEqual({ error: { code: 'P0001', message: 'create_order_from_quote: quote workflow d3000000-0000-4000-8000-0000000000ff not found' } });
    expect(w.rows('orders')).toEqual([]);
  });
});
