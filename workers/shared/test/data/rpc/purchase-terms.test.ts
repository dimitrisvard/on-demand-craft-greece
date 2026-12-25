// quote_accept with payment against a purchase order, and purchase_cleanup (roadmap WP 8.2). Every value is synthetic.

import { describe, expect, it } from 'vitest';
import { addUser, attempt, makeWorld, user, type World } from './harness';

const id = (n: number) => `d8000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [UID, STAFF, CUST, RFQ, FILE] = [1, 2, 3, 4, 5].map(id);
const EARLIER = id(30);
const TERMS = { po_number: '4500012345', payment_days: 30 };
const parts = JSON.stringify([{ product_name: 'Part 1', quantity: 2, unit_price: 50, total_price: 100 }]);

async function world(o: { on?: boolean; days?: unknown; allowed?: boolean | null; earlier?: string | null } = {}): Promise<World> {
  const w = makeWorld();
  addUser(w, UID, 'cust@example.test', ['customer']);
  addUser(w, STAFF, 'staff@example.test', ['sales_rep']);
  await w.insert('customers', [{ id: CUST, email: 'cust@example.test', company_name: 'Cust', user_id: UID, status: 'active' }]);
  w.exec(`INSERT INTO "rfqs" ("id", "company_name", "rfq_number", "status", "customer_id", "parts_details", "currency") VALUES ('${RFQ}', 'Cust', 'RFQ-06122026-7', 'sent', '${CUST}', '${parts}', 'EUR')`);
  w.exec(`UPDATE "feature_flags" SET "enabled" = ${o.on === false ? 0 : 1}, "value" = '${JSON.stringify({ payment_days: o.days === undefined ? 30 : o.days })}' WHERE "key" = 'portal.po_terms'`);
  if (o.allowed !== null) await w.insert('customer_po_terms', { customer_id: CUST, allowed: o.allowed ?? true, changed_by: STAFF, changed_at: w.now.toISOString() });
  if (o.earlier !== null) await w.insert('orders', { id: EARLIER, title: 'Earlier', customer_id: CUST, status: o.earlier ?? 'delivered' });
  return w;
}
/** Without the earlier order of the customer. */
const orders = (w: World) => w.rows('orders', `"id" <> '${EARLIER}'`);
const customer = (w: World) => w.ctx(user(UID, 'cust@example.test'), { customerIds: [CUST] });
const accept = (w: World, p_terms?: unknown) => attempt(() => w.rpc('quote_accept', { p_rfq_id: RFQ, ...(p_terms === undefined ? {} : { p_terms }) }, customer(w), 'rest')) as Promise<Array<Record<string, unknown>> & { error?: { message: string } }>;
const file = (w: World, days = 0, rfq_id = RFQ, n = FILE) => w.insert('po_files', { id: n, rfq_id, object_name: `po/${n}`, file_name: 'po.pdf', content_type: 'application/pdf', size: 1, sha256: 'x', created_at: new Date(w.now.getTime() - days * 86_400_000).toISOString() });
const nothingWritten = (w: World) => expect([orders(w).length, w.rows('order_po_terms').length, w.rows('rfqs')[0].status]).toEqual([0, 0, 'sent']);

describe('quote_accept with a purchase order', () => {
  it('the seed is off and has no term', () => {
    expect(makeWorld().rows('feature_flags', '"key" IN (\'portal.po_terms\', \'portal.vat_check\')').map((r) => [r.key, r.enabled, r.value])).toEqual([['portal.po_terms', false, {}], ['portal.vat_check', false, {}]]);
  });

  it('writes number, term and file with the order, once', async () => {
    const w = await world();
    await file(w);
    const [first] = await accept(w, { ...TERMS, po_number: ' 4500012345 ', file_id: FILE });
    expect(first).toMatchObject({ created: true });
    expect(w.rows('order_po_terms')).toEqual([expect.objectContaining({ order_id: first.order_id, rfq_id: RFQ, po_number: '4500012345', payment_days: 30, file_id: FILE, accepted_by: UID })]);
    // Again: the same order; another purchase order is refused, and nothing changes.
    expect(await accept(w, TERMS)).toMatchObject([{ order_id: first.order_id, created: false }]);
    expect(await accept(w)).toMatchObject([{ order_id: first.order_id, created: false }]);
    expect((await accept(w, { ...TERMS, po_number: '9' })).error?.message).toBe('This quote is already accepted with other payment terms.');
    expect([orders(w).length, w.rows('order_po_terms').length]).toEqual([1, 1]);
  });

  it('two calls at once write one order with one set of terms', async () => {
    const w = await world();
    const both = await Promise.all([accept(w, TERMS), accept(w, { ...TERMS, po_number: 'B-2' })]);
    expect([orders(w).length, w.rows('order_po_terms').length]).toEqual([1, 1]);
    expect(both.filter((r) => Array.isArray(r))).toHaveLength(1);
  });

  it('only for a customer staff allowed who has an order that stands, with the flag on and a term entered: decided by the server', async () => {
    for (const o of [{ on: false }, { days: null }, { days: 0 }, { allowed: false }, { allowed: null }, { earlier: null }, { earlier: 'cancelled' }] as const) {
      const w = await world(o);
      expect((await accept(w, TERMS)).error?.message, JSON.stringify(o)).toBe('Payment by purchase order is not available for this account.');
      nothingWritten(w);
      expect(await accept(w)).toMatchObject([{ created: true }]);
      expect(w.rows('order_po_terms')).toEqual([]);
    }
  });

  it('refuses a bad number, a term he did not see, and a file of another request or one that is about to go', async () => {
    const w = await world();
    await w.insert('rfqs', { id: id(9), company_name: 'Other', rfq_number: 'RFQ-1', status: 'sent' });
    await file(w, 0, id(9), id(10));
    await file(w, 6.5, RFQ, id(11));
    expect((await accept(w, { ...TERMS, po_number: '<img>' })).error?.message).toBe('Please enter a valid purchase order number.');
    for (const payment_days of [60, '30', undefined]) expect((await accept(w, { ...TERMS, payment_days })).error?.message).toBe('The payment term has changed. Please check it again.');
    for (const file_id of [id(10), id(11), id(12), 'x', 5]) expect((await accept(w, { ...TERMS, file_id })).error?.message).toBe('The purchase order file is no longer there. Please upload it again.');
    nothingWritten(w);
  });

  it('a refused purchase order stores no details either', async () => {
    const w = await world({ allowed: false });
    w.exec(`UPDATE "feature_flags" SET "enabled" = 1 WHERE "key" = 'quote.no_account'`);
    const billing = { address: 'Street 1', city: 'Town', zip_code: '1', country: 'Germany' };
    const r = await attempt(() => w.rpc('quote_accept', { p_rfq_id: RFQ, p_details: { company_name: 'New GmbH', vat_id: 'DE123456789', billing }, p_terms: TERMS }, customer(w), 'rest'));
    expect(r).toMatchObject({ error: { code: 'P0001' } });
    expect(w.rows('customers')[0].company_name).toBe('Cust');
  });

  it('nobody but the server reads or writes the tables', async () => {
    const w = await world();
    await accept(w, TERMS);
    for (const who of [customer(w), w.ctx(user(STAFF, 'staff@example.test'), { staff: true, roles: ['sales_rep'] })]) {
      expect(await attempt(() => w.insert('customer_po_terms', { customer_id: CUST, allowed: true, changed_at: w.now.toISOString() }, who))).toMatchObject({ error: {} });
      expect(await attempt(() => w.update('order_po_terms', { payment_days: 90 }, { rfq_id: RFQ }, who))).toMatchObject({ error: {} });
    }
    expect(w.rows('order_po_terms')[0].payment_days).toBe(30);
  });
});

describe('purchase_cleanup', () => {
  it('names files no order uses after seven days, forgets them when they are gone, and answers of the register after 30', async () => {
    const w = await world();
    await file(w);
    await accept(w, { ...TERMS, file_id: FILE });
    w.now = new Date(w.now.getTime() + 8 * 86_400_000);
    await file(w, 8, RFQ, id(20));
    await file(w, 6, RFQ, id(21));
    const at = (days: number) => new Date(w.now.getTime() - days * 86_400_000).toISOString();
    await w.insert('vat_checks', [['DE111111111', 31], ['DE222222222', 29]].map(([number, days]) => ({ number, result: 'valid', checked_at: at(days as number), expires_at: at(0) })));
    expect(await w.rpc('purchase_cleanup', {})).toEqual({ files: [`po/${id(20)}`], files_deleted: 0, answers_deleted: 1 });
    // Only files without an order lose their row, whatever the caller names.
    expect(await w.rpc('purchase_cleanup', { p_files: [`po/${id(20)}`, `po/${FILE}`] })).toEqual({ files: [], files_deleted: 1, answers_deleted: 0 });
    expect(w.rows('po_files').map((r) => r.id).sort()).toEqual([FILE, id(21)].sort());
    // The order is deleted: its terms go with it, and the file is next.
    await w.remove('orders', { rfq_id: RFQ });
    expect(w.rows('order_po_terms')).toEqual([]);
    expect(await w.rpc('purchase_cleanup', {})).toMatchObject({ files: [`po/${FILE}`] });
    expect(await attempt(() => w.rpc('purchase_cleanup', {}, customer(w), 'rest'))).toMatchObject({ error: {} });
  });
});
