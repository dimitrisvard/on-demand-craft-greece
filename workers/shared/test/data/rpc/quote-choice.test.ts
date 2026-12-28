// Quotes with choices in the RPCs (roadmap WP 2.4): my_quote_offer, quote_accept, order_create_from_rfq and
// create_order_from_quote. The browser names quantities and speeds; every price comes from the approved pricing. The cost
// and margin figures (7.77, 0.37) appear nowhere else, so that a leak shows. Every value is synthetic.

import { describe, expect, it } from 'vitest';
import { addUser, attempt as attemptRaw, makeWorld, user, type World } from './harness';

const CUST_UID = '20000000-0000-4000-8000-000000000001';
const STAFF_UID = '20000000-0000-4000-8000-000000000003';
const CUST = 'c2000000-0000-4000-8000-000000000001';
const RFQ = 'a2000000-0000-4000-8000-000000000001';
const QW = 'b2000000-0000-4000-8000-000000000001';
const P1 = 'd2000000-0000-4000-8000-000000000001';
const P2 = 'd2000000-0000-4000-8000-000000000002';

const secret = { partner_cost: { unit_cost: 7.77, note: 'inside note' }, partner_price: { margin: 0.37, rule_id: 'rule-secret', unit_price: 9 } };
const express = { offered: true, factor: 1.25, rule_id: 'rule-secret', days: 7, typed: [] };
const lines = (options = true) => [
  { line_no: 1, part_id: P1, product_name: 'Bracket', qty: 10, unit_price: 10, line_total: 100, margin_pct: 0.37, ...secret,
    ...(options ? { options: { offered: true, edited: false, calculator: [], breaks: [{ qty: 20, unit_price: 9.01, typed: false, calculator: null, ...secret }, { qty: 50, unit_price: 8, typed: true, calculator: 8.5 }], express } } : {}) },
  { line_no: 2, part_id: P2, product_name: 'Plate', qty: 2, unit_price: 20, line_total: 40,
    ...(options ? { options: { offered: true, edited: false, calculator: [], breaks: [], express: { offered: false, factor: null, rule_id: null, days: null, typed: [] } } } : {}) },
];
const parts = [
  { id: P1, product_name: 'Bracket', description: 'Process: Sheet Metal', quantity: 10, unit_price: 10, total_price: 100 },
  { id: P2, product_name: 'Plate', description: 'Process: Laser', quantity: 2, unit_price: 20, total_price: 40 },
  { id: 'surcharge-1', product_name: 'Minimum order surcharge', description: 'Minimum order value', quantity: 1, unit_price: 60, total_price: 60, original_values: { source: 'quote_surcharge' } },
];
const pricing = (over: Record<string, unknown> = {}) => ({ v: 2, currency: 'EUR', lines: lines(), subtotal: 140, min_order_surcharge: 60, shipping: 35, total_net: 235, complete: true, basis: { min_order_value: 200, shipping_flat: 35 }, ...over });

async function world(o: { pricing?: unknown; parts?: unknown[]; offerDate?: string | null; shipping?: number } = {}): Promise<World> {
  const w = makeWorld();
  addUser(w, CUST_UID, 'cust@example.test', ['customer']);
  addUser(w, STAFF_UID, 'staff@example.test', ['sales_rep']);
  await w.insert('customers', [{ id: CUST, email: 'cust@example.test', company_name: 'Cust', user_id: CUST_UID, status: 'active' }]);
  const day = w.now.toISOString().slice(0, 10);
  await w.insert('rfqs', [{ id: RFQ, company_name: 'Cust', country: 'Greece', rfq_number: 'RFQ-06122026-5', status: 'sent', customer_id: CUST, parts_details: o.parts ?? parts, delivery_speed: 'urgent', shipping_cost: o.shipping ?? 35, currency: 'EUR', total_amount: 200 }]);
  await w.insert('quote_workflows', [{ id: QW, rfq_id: RFQ, quote_version: 1, workflow_instance_id: `quote-${RFQ}-v1`, status: 'sent', pricing: 'pricing' in o ? o.pricing : pricing(), total_amount: 235, currency: 'EUR', sent_at: w.now.toISOString(), offer_date: o.offerDate === undefined ? day : o.offerDate, quote_pdf_r2_key: `quotes/${RFQ}/v1/quote.pdf` }]);
  return w;
}
const asCustomer = (w: World) => w.ctx(user(CUST_UID, 'cust@example.test'), { customerIds: [CUST] });
const asStaff = (w: World) => w.ctx(user(STAFF_UID, 'staff@example.test'), { staff: true, roles: ['sales_rep'] });
type Row = Record<string, unknown>;
/** {result: rows} or {error}. */
const attempt = async (fn: () => Promise<unknown>) => {
  const r = await attemptRaw(fn);
  return Array.isArray(r) ? { result: r as Row[] } : (r as { error: Row });
};
const pick = (qty: number, speed: string, over: Row = {}) => ({ quote_version: 1, lines: [{ line_no: 1, qty, speed }, { line_no: 2, qty: 2, speed: 'standard' }], ...over });
const accept = (w: World, p_choice?: unknown, ctx = asCustomer(w)) => attempt(() => w.rpc('quote_accept', { p_rfq_id: RFQ, ...(p_choice === undefined ? {} : { p_choice }) }, ctx, 'rest'));
const offer = async (w: World) => ((await w.rpc('my_quote_offer', { p_rfq_id: RFQ }, asCustomer(w), 'rest')) as Row[])[0];
const value = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v) as Row;

describe('my_quote_offer with choices', () => {
  it('answers quantity, speed, prices and working days, and nothing about cost, margin or rules', async () => {
    const o = await offer(await world());
    expect(o.options).toEqual({
      min_order_value: 200,
      shipping: 35,
      lines: [
        { line_no: 1, part_id: P1, qty: 10, options: [
          { qty: 10, speed: 'standard', unit_price: 10, line_total: 100, days: 21 },
          { qty: 20, speed: 'standard', unit_price: 9.01, line_total: 180.2, days: 21 },
          { qty: 50, speed: 'standard', unit_price: 8, line_total: 400, days: 21 },
          { qty: 10, speed: 'express', unit_price: 12.5, line_total: 125, days: 7 },
          { qty: 20, speed: 'express', unit_price: 11.26, line_total: 225.2, days: 7 },
          { qty: 50, speed: 'express', unit_price: 10, line_total: 500, days: 7 },
        ] },
        { line_no: 2, part_id: P2, qty: 2, options: [{ qty: 2, speed: 'standard', unit_price: 20, line_total: 40, days: 21 }] },
      ],
    });
    expect(JSON.stringify(o)).not.toMatch(/7\.77|0\.37|cost|margin|rule|factor|typed|calculator|inside note/);
  });

  it('a minimum order value no choice can miss stays on the server', async () => {
    const o = await offer(await world({ parts: parts.slice(0, 2), pricing: pricing({ min_order_surcharge: 0, basis: { min_order_value: 100, shipping_flat: 35 } }) }));
    expect((o.options as Row).min_order_value).toBeNull();
  });

  it('old pricing, and a draft with options on no line, answer the keys of before', async () => {
    const day = '2026-10-05';
    for (const p of [pricing({ v: 1, lines: lines(false) }), pricing({ lines: lines(false) }), null]) {
      const o = await offer(await world({ pricing: p, offerDate: day }));
      expect(Object.keys(o).sort()).toEqual(['offer_date', 'pdf_emailed', 'quote_version', 'sent_at', 'valid_until']);
      expect(o).toMatchObject({ offer_date: day, valid_until: '2026-10-19' });
    }
  });

  it('prices that staff changed on the request after the quote went out end the choices', async () => {
    for (const change of [{ parts: [{ ...parts[0], unit_price: 9, total_price: 90 }, ...parts.slice(1)] }, { shipping: 40 }]) {
      const w = await world(change);
      expect(await offer(w)).not.toHaveProperty('options');
      expect(await accept(w, pick(20, 'standard'))).toEqual({ error: { code: 'P0001', message: 'This quote has changed. Please reload the page.' } });
      expect(await accept(w)).toMatchObject({ result: [{ created: true }] });
      expect(w.rows('quote_workflows')[0].choice).toBeNull();
    }
  });
});

describe('quote_accept with a choice', () => {
  it('orders the chosen quantity at the stored price, with one total everywhere', async () => {
    const w = await world();
    expect(await accept(w, pick(20, 'express'))).toMatchObject({ result: [{ created: true }] });
    const order = w.rows('orders')[0];
    const items = w.rows('order_items');
    const qw = w.rows('quote_workflows')[0];
    const choice = value(qw.choice);
    // 225.20 + 40 = 265.20, above the minimum; shipping 35
    expect(choice).toMatchObject({ v: 1, by: 'customer', picked: true, subtotal: 265.2, min_order_surcharge: 0, shipping: 35, total_net: 300.2 });
    expect(qw.total_amount).toBe(300.2);
    expect(order.total_amount).toBe(372.25); // 300.20 and the 24% of a customer in Greece
    expect(items.map((i) => [i.product_name, i.quantity, i.unit_price, i.total_price])).toEqual([['Bracket', 20, 11.26, 225.2], ['Plate', 2, 20, 40]]);
    expect(items[0].description).toBe('Process: Sheet Metal\nDelivery: express, 7 working days');
    // the slowest line decides, not the lead-time wish of the request
    expect(String(order.delivery_date).slice(0, 10)).toBe(choice.delivery_date);
    const rfq = w.rows('rfqs')[0];
    expect(rfq).toMatchObject({ status: 'approved', total_amount: 265.2, shipping_cost: 35 });
    expect((value(rfq.parts_details) as unknown as Row[]).map((p) => [p.quantity, p.unit_price, p.total_price])).toEqual([[20, 11.26, 225.2], [2, 20, 40]]);
    const after = await offer(w);
    expect(after).not.toHaveProperty('options');
    expect(after.choice).toMatchObject({ total_net: 300.2, delivery_date: choice.delivery_date });
  });

  it('the minimum order value is applied once, to the chosen total', async () => {
    const w = await world();
    await accept(w, pick(10, 'express')); // 125 + 40 = 165, so 35 up to 200
    expect(value(w.rows('quote_workflows')[0].choice)).toMatchObject({ subtotal: 165, min_order_surcharge: 35, total_net: 235 });
    expect(w.rows('order_items').map((i) => i.total_price)).toEqual([125, 40, 35]);
    expect(w.rows('orders')[0].total_amount).toBe(291.4);
  });

  it('without a choice the requested quantities are ordered with standard delivery', async () => {
    const w = await world();
    await accept(w);
    const choice = value(w.rows('quote_workflows')[0].choice);
    expect(choice).toMatchObject({ picked: false, total_net: 235 });
    expect(w.rows('order_items').map((i) => [i.quantity, i.total_price])).toEqual([[10, 100], [2, 40], [1, 60]]);
  });

  it.each([
    ['a price', pick(20, 'standard', { lines: [{ line_no: 1, qty: 20, speed: 'standard', unit_price: 1 }, { line_no: 2, qty: 2, speed: 'standard' }] }), 'This choice is not valid.'],
    ['a total', pick(20, 'standard', { total_net: 1 }), 'This choice is not valid.'],
    ['an unknown speed', pick(20, 'overnight'), 'This choice is not valid.'],
    ['text that is no JSON', 'not json', 'This choice is not valid.'],
    ['an empty text', '', 'This choice is not valid.'],
    ['the text null', 'null', 'This choice is not valid.'],
    ['a quantity that is not on offer', pick(21, 'standard'), 'This choice is not part of the quote.'],
    ['a missing line', { quote_version: 1, lines: [{ line_no: 1, qty: 20, speed: 'standard' }] }, 'This choice is not part of the quote.'],
    ['a line twice', { quote_version: 1, lines: [{ line_no: 1, qty: 20, speed: 'standard' }, { line_no: 1, qty: 10, speed: 'standard' }] }, 'This choice is not part of the quote.'],
    ['express where there is none', { quote_version: 1, lines: [{ line_no: 1, qty: 10, speed: 'standard' }, { line_no: 2, qty: 2, speed: 'express' }] }, 'This choice is not part of the quote.'],
    ['another version', pick(20, 'standard', { quote_version: 2 }), 'This quote has changed. Please reload the page.'],
  ])('refuses %s and writes nothing', async (_n, choice, message) => {
    const w = await world();
    expect(await accept(w, choice)).toEqual({ error: { code: 'P0001', message } });
    expect(w.rows('orders')).toHaveLength(0);
    expect(w.rows('rfqs')[0].status).toBe('sent');
  });

  it('the same choice again answers its order; another one is refused', async () => {
    const w = await world();
    const first = (await accept(w, pick(20, 'standard'))) as { result: Row[] };
    expect(await accept(w, pick(20, 'standard'))).toMatchObject({ result: [{ order_id: first.result[0].order_id, created: false }] });
    expect(await accept(w, pick(50, 'standard'))).toEqual({ error: { code: 'P0001', message: 'This quote is already accepted with another choice.' } });
    expect(w.rows('orders')).toHaveLength(1);
    expect(w.rows('order_items')[0].quantity).toBe(20);
  });

  it('a choice sent as JSON text is the same choice', async () => {
    const w = await world();
    expect(await accept(w, JSON.stringify(pick(20, 'standard')))).toMatchObject({ result: [{ created: true }] });
    expect(w.rows('order_items')[0].quantity).toBe(20);
  });

  it('an order without a stored choice stands for the quote as requested', async () => {
    const w = await world();
    await w.insert('orders', [{ id: 'f2000000-0000-4000-8000-000000000001', customer_id: CUST, rfq_id: RFQ, from_rfq_number: 'RFQ-06122026-5', title: 'PO-1', po_number: 'PO-1', status: 'new', currency: 'EUR', total_amount: 200 }]);
    for (const status of ['sent', 'approved']) {
      w.exec(`UPDATE rfqs SET status = '${status}'`);
      expect(await accept(w, pick(10, 'standard'))).toMatchObject({ result: [{ po_number: 'PO-1', created: false }] });
      expect(await accept(w, pick(20, 'standard'))).toEqual({ error: { code: 'P0001', message: 'This quote is already accepted with another choice.' } });
    }
    expect(w.rows('orders')).toHaveLength(1);
  });

  it('two tabs at the same moment: one order, one choice', async () => {
    const w = await world();
    const both = await Promise.all([accept(w, pick(20, 'standard')), accept(w, pick(50, 'express'))]);
    expect(both.filter((r) => 'result' in r)).toHaveLength(1);
    expect(both.find((r) => 'error' in r)).toEqual({ error: { code: 'P0001', message: 'This quote is already accepted with another choice.' } });
    expect(w.rows('orders')).toHaveLength(1);
    const chosen = value(w.rows('quote_workflows')[0].choice) as unknown as { lines: Row[] };
    expect(w.rows('order_items').map((i) => i.quantity)).toEqual(chosen.lines.map((l) => l.qty));
  });

  it('is on offer to the end of the last valid day', async () => {
    const back = (w: World, days: number) => new Date(w.now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
    const w = await world({ offerDate: back(makeWorld(), 14) });
    expect(await accept(w, pick(20, 'standard'))).toMatchObject({ result: [{ created: true }] });
    const late = await world({ offerDate: back(makeWorld(), 15) });
    expect(await accept(late, pick(20, 'standard'))).toEqual({ error: { code: 'P0001', message: 'This quote has expired.' } });
    expect(await accept(late, pick(20, 'standard'), asStaff(late))).toMatchObject({ result: [{ created: true }] });
  });
});

describe('staff record a choice', () => {
  it('order_create_from_rfq takes the choice a customer gave by e-mail', async () => {
    const w = await world();
    const r = await attempt(() => w.rpc('order_create_from_rfq', { p_rfq_id: RFQ, p_choice: pick(50, 'standard') }, asStaff(w), 'rest'));
    expect(r).toMatchObject({ result: [{ created: true }] });
    expect(value(w.rows('quote_workflows')[0].choice)).toMatchObject({ by: 'staff', picked: true, total_net: 475 });
    expect(await attempt(() => w.rpc('order_create_from_rfq', { p_rfq_id: RFQ, p_allow_additional: true, p_choice: pick(50, 'standard') }, asStaff(w), 'rest'))).toMatchObject({ error: { code: 'P0001' } });
    // a further order copies what was ordered
    w.tick(1000);
    await w.rpc('order_create_from_rfq', { p_rfq_id: RFQ, p_allow_additional: true }, asStaff(w), 'rest');
    expect(w.rows('order_items').map((i) => i.quantity).sort()).toEqual([2, 2, 50, 50]);
  });

  it('create_order_from_quote (an accepting reply) stands for the quote as requested', async () => {
    const w = await world();
    await w.rpc('create_order_from_quote', { p_quote_workflow_id: QW });
    expect(value(w.rows('quote_workflows')[0].choice)).toMatchObject({ by: 'staff', picked: false, total_net: 235 });
  });
});

describe('a choice while quote.no_account asks for the details of the order', () => {
  const p_details = { company_name: 'Cust GmbH', vat_id: 'DE123456789', billing: { address: 'Street 1', city: 'Town', zip_code: '12345', country: 'Germany' } };
  const asking = async (o: Parameters<typeof world>[0] = {}): Promise<World> => {
    const w = await world(o);
    w.exec(`UPDATE "feature_flags" SET "enabled" = 1 WHERE "key" = 'quote.no_account'`);
    return w;
  };
  const acceptBoth = (w: World, p_choice: unknown, details: unknown = p_details) => attempt(() => w.rpc('quote_accept', { p_rfq_id: RFQ, p_choice, ...(details ? { p_details: details } : {}) }, asCustomer(w), 'rest'));
  const untouched = (w: World) => {
    expect(w.rows('customers')[0].company_name).toBe('Cust');
    expect(w.rows('rfqs')[0]).toMatchObject({ company_name: 'Cust', status: 'sent' });
    expect(w.rows('orders')).toHaveLength(0);
  };

  it('stores the details and orders the choice', async () => {
    const w = await asking();
    expect(await acceptBoth(w, pick(20, 'express'))).toMatchObject({ result: [{ created: true }] });
    expect(w.rows('customers')[0]).toMatchObject({ company_name: 'Cust GmbH', vat_tax_id: 'DE123456789', city: 'Town' });
    expect(w.rows('rfqs')[0]).toMatchObject({ company_name: 'Cust GmbH', status: 'approved' });
    expect(value(w.rows('quote_workflows')[0].choice)).toMatchObject({ by: 'customer', picked: true, total_net: 300.2 });
  });

  it('a choice that is not on offer, one of another version, an expired quote and missing details change nothing', async () => {
    const w = await asking();
    for (const c of [pick(21, 'standard'), pick(20, 'standard', { quote_version: 2 }), { lines: 'x' }]) {
      expect(await acceptBoth(w, c)).toMatchObject({ error: { code: 'P0001' } });
      untouched(w);
    }
    expect(await acceptBoth(w, pick(20, 'standard'), null)).toMatchObject({ error: { message: 'Company, VAT number and addresses are required to accept.' } });
    untouched(w);
    const late = await asking({ offerDate: '2020-01-01' });
    expect(await acceptBoth(late, pick(20, 'standard'))).toEqual({ error: { code: 'P0001', message: 'This quote has expired.' } });
    untouched(late);
  });
});
