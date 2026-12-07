// Review cases of the policy matrix (PHASE7_SPEC.md §5.3): embedded resources, column value guards, file keys under
// their RFQ (no way out of the prefix, a number shared by two RFQs is no prefix), the public quote flow's status,
// time and count limits, guard rollback, the two upsert checks, row ownership by account id and customer rows that
// carry only the account's own address. Each case runs through the minimal harness and the /rest/v1 surface.

import { expect, it } from 'vitest';

import type { DataPrincipal } from '../../../src/data/types';
import { eq, type Outcome, type Row } from './harness/client';
import { C, R, RFQ_NUMBER, seedCustomers, seedRfq } from './harness/scenarios';
import { forEachVariant } from './harness/variants';
import { EMAILS, fixedId, IDS, LONG_AGO, minutesAgo, newId, PERSONAS, put, type PersonaName } from './harness/world';

const P = (name: PersonaName): DataPrincipal => PERSONAS[name].principal;

const refused = (status: 401 | 403) => ({ ok: false, status, code: '42501' });

function rowsOf(out: Outcome): Row[] {
  if (!out.ok) throw new Error(`expected success, got ${out.status} ${out.code} ${out.message}`);
  return out.rows;
}

function file(rfq: string, path: string): Row {
  return { id: newId(), rfq_id: rfq, file_name: 'part.step', file_path: path, file_type: 'step', file_size: 1 };
}

forEachVariant('embedded resources', (world) => {
  it('follow the target table\'s read rule: a partner\'s order shows no customer row', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const order = newId();
    put(t, 'orders', { id: order, title: 'Assigned', customer_id: C.FOREIGN, partner_id: IDS.PP_OWN, status: 'in_production' });
    const select = { columns: ['id'], embeds: [{ relation: 'customers', columns: ['id', 'company_name'] }], where: [eq('id', order)] } as const;

    expect(rowsOf(await client.select(P('partner'), 'orders', select))).toEqual([{ id: order, customers: null }]);
    expect(rowsOf(await client.select(P('staff'), 'orders', select))).toEqual([{ id: order, customers: { id: C.FOREIGN, company_name: 'Foreign Ltd' } }]);
  });

  it('show a customer its own customer row and its order items', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const order = newId();
    const item = newId();
    put(t, 'orders', { id: order, title: 'Mine', customer_id: C.OWN, status: 'in_production' });
    put(t, 'order_items', { id: item, order_id: order, product_name: 'Bracket' });
    const out = await client.select(P('customer'), 'orders', {
      columns: ['id'],
      embeds: [{ relation: 'customers', columns: ['id'] }, { relation: 'order_items', columns: ['id', 'product_name'] }],
      where: [eq('id', order)],
    });
    expect(rowsOf(out)).toEqual([{ id: order, customers: { id: C.OWN }, order_items: [{ id: item, product_name: 'Bracket' }] }]);
  });
});

forEachVariant('column value guards on RFQs', (world) => {
  it('a customer duplicates its own RFQ by writing back the row it read, without the key and number', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE, title: 'Mine', status: 'submitted' });
    const [read] = rowsOf(await client.select(P('customer'), 'rfqs', { where: [eq('id', R.MINE)] }));
    expect(read).toMatchObject({ source: 'web', inbound_email_id: null });
    const { id: _id, created_at: _c, updated_at: _u, rfq_number: _n, ...rest } = read;
    const out = await client.insert(P('customer'), 'rfqs', { ...rest, title: 'Mine (Copy)', status: 'draft' });
    expect(out).toMatchObject({ ok: true, status: 201 });
    expect(t.run('SELECT title, source, rfq_number FROM rfqs WHERE customer_id = ? AND id <> ?', [C.OWN, R.MINE]))
      .toEqual([{ title: 'Mine (Copy)', source: 'web', rfq_number: null }]);
  });

  it('a customer cannot create an RFQ with the e-mail source or linked to an inbound e-mail', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const base = { company_name: 'Mine', customer_id: C.OWN };
    expect(await client.insert(P('customer'), 'rfqs', { ...base, id: newId(), source: 'email' })).toMatchObject(refused(403));
    expect(await client.insert(P('customer'), 'rfqs', { ...base, id: newId(), inbound_email_id: newId() })).toMatchObject(refused(403));
    expect(t.run('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 0 }]);
  });

  it('the manual source is accepted from staff and refused from a customer', async () => {
    const { t, client } = world();
    seedCustomers(t);
    expect(await client.insert(P('customer'), 'rfqs', { id: newId(), company_name: 'Mine', customer_id: C.OWN, source: 'manual' })).toMatchObject(refused(403));
    expect(await client.insert(P('staff'), 'rfqs', { id: newId(), company_name: 'Phone order', customer_id: C.OWN, source: 'manual' })).toMatchObject({ ok: true });
    expect(t.run('SELECT source FROM rfqs')).toEqual([{ source: 'manual' }]);
  });

  it('an update that changes the source is refused; the same value is accepted', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN });
    expect(await client.update(P('customer'), 'rfqs', { source: 'manual' }, [eq('id', R.MINE)])).toMatchObject(refused(403));
    expect(await client.update(P('staff'), 'rfqs', { source: 'email' }, [eq('id', R.MINE)])).toMatchObject(refused(403));
    expect(await client.update(P('customer'), 'rfqs', { source: 'web', general_notes: 'same source' }, [eq('id', R.MINE)])).toMatchObject({ ok: true });
    expect(t.run('SELECT source, general_notes FROM rfqs WHERE id = ?', [R.MINE])).toEqual([{ source: 'web', general_notes: 'same source' }]);
  });

  it('a customer cannot set or change an RFQ number; staff can set one', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    expect(await client.insert(P('customer'), 'rfqs', { id: newId(), company_name: 'Mine', customer_id: C.OWN, rfq_number: RFQ_NUMBER.FOREIGN })).toMatchObject(refused(403));
    expect(await client.update(P('customer'), 'rfqs', { rfq_number: RFQ_NUMBER.FOREIGN }, [eq('id', R.MINE)])).toMatchObject(refused(403));
    expect(await client.update(P('customer'), 'rfqs', { rfq_number: RFQ_NUMBER.MINE, general_notes: 'n' }, [eq('id', R.MINE)])).toMatchObject({ ok: true });
    expect(t.run('SELECT rfq_number FROM rfqs WHERE id = ?', [R.MINE])).toEqual([{ rfq_number: RFQ_NUMBER.MINE }]);
    expect(await client.insert(P('staff'), 'rfqs', { id: newId(), company_name: 'Numbered', customer_id: C.OWN, rfq_number: 'RFQ-06122026-7' })).toMatchObject({ ok: true });
  });
});

forEachVariant('file references under their RFQ', (world) => {
  it('a key under another RFQ\'s id or number is refused for a customer and for anon, and accepted for staff', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    seedRfq(t, R.RECENT, { rfq_number: RFQ_NUMBER.RECENT, created_at: minutesAgo(5) });
    const foreignPaths = [`${R.FOREIGN}/p1/a.step`, `${RFQ_NUMBER.FOREIGN}/part-1/a.step`];

    for (const path of foreignPaths) {
      expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, path)), `customer ${path}`).toMatchObject(refused(403));
      expect(await client.insert(P('anon'), 'rfq_files', file(R.RECENT, path)), `anon ${path}`).toMatchObject(refused(401));
    }
    // A number that only starts with the RFQ's number is another RFQ's.
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${RFQ_NUMBER.MINE}2/part-1/a.step`))).toMatchObject(refused(403));
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 0 }]);

    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${R.MINE}/p1/a.step`))).toMatchObject({ ok: true });
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${RFQ_NUMBER.MINE}/part-1/a.step`))).toMatchObject({ ok: true });
    expect(await client.insert(P('anon'), 'rfq_files', file(R.RECENT, `${RFQ_NUMBER.RECENT}/part-1/a.step`))).toMatchObject({ ok: true });
    for (const path of foreignPaths) {
      expect(await client.insert(P('staff'), 'rfq_files', file(R.MINE, path)), `staff ${path}`).toMatchObject({ ok: true });
    }
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 5 }]);
  });

  it('a key under the RFQ\'s own id or number is refused when it leaves that prefix through dot segments, empty segments or a backslash', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    seedRfq(t, R.RECENT, { rfq_number: RFQ_NUMBER.RECENT, created_at: minutesAgo(5) });
    const climbing = (id: string, num: string): string[] => [
      `${id}/../${R.FOREIGN}/p1/f.step`,
      `${num}/../${RFQ_NUMBER.FOREIGN}/part-1/f.step`,
      `${id}/p1/..`,
      `${id}/./p1/f.step`,
      `${num}/part-1/.`,
      `${id}//p1/f.step`,
      `${num}/part-1\\..\\..\\${RFQ_NUMBER.FOREIGN}\\part-1\\f.step`,
    ];

    for (const path of climbing(R.MINE, RFQ_NUMBER.MINE)) {
      expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, path)), `customer ${path}`).toMatchObject(refused(403));
    }
    for (const path of climbing(R.RECENT, RFQ_NUMBER.RECENT)) {
      expect(await client.insert(P('anon'), 'rfq_files', file(R.RECENT, path)), `anon ${path}`).toMatchObject(refused(401));
    }
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 0 }]);

    // Dots inside a name are not segments.
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${R.MINE}/p1/..f.v2.step`))).toMatchObject({ ok: true });
    for (const path of climbing(R.MINE, RFQ_NUMBER.MINE)) {
      expect(await client.insert(P('staff'), 'rfq_files', file(R.MINE, path)), `staff ${path}`).toMatchObject({ ok: true });
    }
  });

  it('an RFQ with an empty number gives no key prefix: a key that starts with a slash is refused', async () => {
    const { t, client } = world();
    seedCustomers(t);
    // One RFQ with an empty number at a time (two would share that number).
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: '' });
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `/${R.FOREIGN}/p1/a.step`))).toMatchObject(refused(403));
    t.run('UPDATE rfqs SET rfq_number = NULL WHERE id = ?', [R.MINE]);
    seedRfq(t, R.RECENT, { rfq_number: '', created_at: minutesAgo(5) });
    expect(await client.insert(P('anon'), 'rfq_files', file(R.RECENT, `/${R.FOREIGN}/p1/a.step`))).toMatchObject(refused(401));
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 0 }]);
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${R.MINE}/p1/a.step`))).toMatchObject({ ok: true });
  });

  it('a key under an RFQ number counts only while no other RFQ carries that number', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const ownRow = fixedId(33, 1);
    const ownRfq = fixedId(33, 2);
    // The tenant administrator's own customer row and RFQ, in the default tenant.
    put(t, 'customers', { id: ownRow, user_id: IDS.U_TADM, email: EMAILS.tenant_admin, company_name: 'Administrator Ltd' });
    seedRfq(t, ownRfq, { customer_id: ownRow, rfq_number: 'RFQ-01112026-9' });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });

    // Exempt from the number guard, the administrator can give its own RFQ the other RFQ's number ...
    expect(await client.update(P('tenant_admin'), 'rfqs', { rfq_number: RFQ_NUMBER.FOREIGN }, [eq('id', ownRfq)])).toMatchObject({ ok: true });
    // ... but a key under that number is no longer a key of its RFQ; a key under its RFQ's id still is.
    expect(await client.insert(P('tenant_admin'), 'rfq_files', file(ownRfq, `${RFQ_NUMBER.FOREIGN}/part-1/a.step`))).toMatchObject(refused(403));
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 0 }]);
    expect(await client.insert(P('tenant_admin'), 'rfq_files', file(ownRfq, `${ownRfq}/p1/a.step`))).toMatchObject({ ok: true });

    // A customer whose RFQ shares its number with another RFQ: the same.
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.PART, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.MINE });
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${RFQ_NUMBER.MINE}/part-1/a.step`))).toMatchObject(refused(403));
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${R.MINE}/p1/a.step`))).toMatchObject({ ok: true });
  });

  it('a refused row rolls back the whole insert: no file of the batch is stored', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    seedRfq(t, R.RECENT, { rfq_number: RFQ_NUMBER.RECENT, created_at: minutesAgo(5) });
    const mixed = [file(R.MINE, `${R.MINE}/p1/a.step`), file(R.MINE, `${R.FOREIGN}/p1/b.step`)];
    expect(await client.insert(P('customer'), 'rfq_files', mixed)).toMatchObject(refused(403));
    const anonMixed = [file(R.RECENT, `${RFQ_NUMBER.RECENT}/part-1/a.step`), file(R.RECENT, `${R.MINE}/p1/b.step`)];
    expect(await client.insert(P('anon'), 'rfq_files', anonMixed)).toMatchObject(refused(401));
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 0 }]);
  });
});

forEachVariant('the public quote flow', (world) => {
  it('a direct order is accepted for an approved RFQ created 29 minutes ago and refused at 31 minutes, unapproved, with another customer, or as a second order', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const at29 = fixedId(30, 1);
    const at31 = fixedId(30, 2);
    const draft = fixedId(30, 3);
    const withCustomer = fixedId(30, 4);
    seedRfq(t, at29, { status: 'approved', created_at: minutesAgo(29), rfq_number: 'ORD-06122026-2' });
    seedRfq(t, at31, { status: 'approved', created_at: minutesAgo(31), rfq_number: 'ORD-06122026-3' });
    seedRfq(t, draft, { status: 'draft', created_at: minutesAgo(5), rfq_number: 'RFQ-06122026-4' });
    seedRfq(t, withCustomer, { status: 'approved', created_at: minutesAgo(5), customer_id: C.FOREIGN, rfq_number: 'ORD-06122026-5' });
    const order = (rfq: string, extra: Row = {}): Row => ({ id: newId(), title: 'Direct order', rfq_id: rfq, status: 'new', total_amount: 0, ...extra });

    expect(await client.insert(P('anon'), 'orders', order(at29))).toMatchObject({ ok: true });
    expect(await client.insert(P('anon'), 'orders', order(at29)), 'second order').toMatchObject(refused(401));
    expect(await client.insert(P('anon'), 'orders', order(at31)), '31 minutes').toMatchObject(refused(401));
    expect(await client.insert(P('anon'), 'orders', order(draft)), 'not approved').toMatchObject(refused(401));
    expect(await client.insert(P('anon'), 'orders', order(withCustomer, { customer_id: C.OWN })), 'other customer').toMatchObject(refused(401));
    expect(await client.insert(P('anon'), 'orders', order(withCustomer, { total_amount: 10 })), 'with an amount').toMatchObject(refused(401));
    expect(await client.insert(P('anon'), 'orders', order(withCustomer, { customer_id: C.FOREIGN }))).toMatchObject({ ok: true });
    expect(t.run('SELECT rfq_id FROM orders ORDER BY rfq_id')).toEqual([{ rfq_id: at29 }, { rfq_id: withCustomer }]);
  });

  it('a direct order is created only in the new status', async () => {
    const { t, client } = world();
    const rfq = fixedId(30, 6);
    seedRfq(t, rfq, { status: 'approved', created_at: minutesAgo(5), rfq_number: 'ORD-06122026-6' });
    const order = (status: string): Row => ({ id: newId(), title: 'Direct order', rfq_id: rfq, status, total_amount: 0 });
    for (const status of ['in_production', 'shipped']) {
      expect(await client.insert(P('anon'), 'orders', order(status)), status).toMatchObject(refused(401));
    }
    expect(t.run('SELECT count(*) AS n FROM orders')).toEqual([{ n: 0 }]);
    expect(await client.insert(P('anon'), 'orders', order('new'))).toMatchObject({ ok: true });
  });

  it('file references are accepted for an RFQ created 29 minutes ago, refused at 31 minutes, and stop at 50 per RFQ', async () => {
    const { t, client } = world();
    const at29 = fixedId(31, 1);
    const at31 = fixedId(31, 2);
    seedRfq(t, at29, { created_at: minutesAgo(29), rfq_number: 'RFQ-06122026-8' });
    seedRfq(t, at31, { created_at: minutesAgo(31), rfq_number: 'RFQ-06122026-9' });

    expect(await client.insert(P('anon'), 'rfq_files', file(at31, 'RFQ-06122026-9/part-1/a.step'))).toMatchObject(refused(401));
    expect(await client.insert(P('anon'), 'rfq_files', file(at29, 'RFQ-06122026-8/part-1/f1.step'))).toMatchObject({ ok: true });
    for (let i = 2; i <= 49; i += 1) put(t, 'rfq_files', file(at29, `RFQ-06122026-8/part-1/f${i}.step`));
    expect(await client.insert(P('anon'), 'rfq_files', file(at29, 'RFQ-06122026-8/part-1/f50.step')), '50th file').toMatchObject({ ok: true });
    expect(await client.insert(P('anon'), 'rfq_files', file(at29, 'RFQ-06122026-8/part-1/f51.step')), '51st file').toMatchObject(refused(401));
    expect(t.run('SELECT count(*) AS n FROM rfq_files WHERE rfq_id = ?', [at29])).toEqual([{ n: 50 }]);
  });
});

forEachVariant('orders edited by a partner', (world) => {
  it('the order form\'s save is accepted with the order\'s own RFQ, customer and amount; a changed value is refused', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.PART, { customer_id: C.FOREIGN, status: 'approved' });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN });
    const order = newId();
    put(t, 'orders', { id: order, title: 'Brackets', customer_id: C.FOREIGN, rfq_id: R.PART, partner_id: IDS.PP_OWN, status: 'in_production', total_amount: 12.3, currency: 'EUR' });
    const [read] = rowsOf(await client.select(P('partner'), 'orders', { where: [eq('id', order)] }));
    const save = (o: Row): Row => ({
      title: o.title, status: o.status, partner_id: o.partner_id, start_date: o.start_date, delivery_date: o.delivery_date,
      total_amount: o.total_amount, updated_at: new Date().toISOString(),
    });

    expect(await client.update(P('partner'), 'orders', { ...save(read), title: 'Brackets, batch 2' }, [eq('id', order)])).toMatchObject({ ok: true });
    expect(await client.update(P('partner'), 'orders', { total_amount: '12.30', status: 'shipped' }, [eq('id', order)]), 'same amount').toMatchObject({ ok: true });
    for (const change of [{ total_amount: 20 }, { rfq_id: R.FOREIGN }, { customer_id: C.OWN }, { currency: 'USD' }, { tenant_id: IDS.T_OTHER }]) {
      expect(await client.update(P('partner'), 'orders', change, [eq('id', order)]), JSON.stringify(change)).toMatchObject(refused(403));
    }
    expect(t.run('SELECT title, status, total_amount, rfq_id, customer_id, currency FROM orders WHERE id = ?', [order]))
      .toEqual([{ title: 'Brackets, batch 2', status: 'shipped', total_amount: 12.3, rfq_id: R.PART, customer_id: C.FOREIGN, currency: 'EUR' }]);
    expect(await client.update(P('staff'), 'orders', { total_amount: 20 }, [eq('id', order)]), 'staff').toMatchObject({ ok: true });
  });

  it('a partner may take an unassigned new order only by assigning it to itself', async () => {
    const { t, client } = world();
    const order = newId();
    put(t, 'orders', { id: order, title: 'Open', status: 'new' });
    expect(await client.update(P('partner'), 'orders', { title: 'Still open' }, [eq('id', order)])).toMatchObject(refused(403));
    expect(await client.update(P('partner'), 'orders', { partner_id: IDS.PP_OTHER }, [eq('id', order)])).toMatchObject(refused(403));
    expect(await client.update(P('partner'), 'orders', { partner_id: IDS.PP_OWN }, [eq('id', order)])).toMatchObject({ ok: true });
    expect(t.run('SELECT partner_id FROM orders WHERE id = ?', [order])).toEqual([{ partner_id: IDS.PP_OWN }]);
  });
});

forEachVariant('customer rows', (world) => {
  it('a customer may change its row\'s e-mail only to its own account address', async () => {
    const { t, client } = world();
    seedCustomers(t);
    expect(await client.update(P('customer'), 'customers', { email: 'someone-else@example.test' }, [eq('id', C.OWN)])).toMatchObject(refused(403));
    expect(t.run('SELECT email FROM customers WHERE id = ?', [C.OWN])).toEqual([{ email: 'own-row@example.test' }]);
    expect(await client.update(P('customer'), 'customers', { email: 'Customer@Example.test' }, [eq('id', C.OWN)])).toMatchObject({ ok: true });
    expect(t.run('SELECT email FROM customers WHERE id = ?', [C.OWN])).toEqual([{ email: 'Customer@Example.test' }]);
    expect(await client.update(P('staff'), 'customers', { email: 'moved@example.test' }, [eq('id', C.FOREIGN)]), 'staff').toMatchObject({ ok: true });
  });

  it('a customer creates customer rows only with its own account address, linked to itself or unlinked', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const other = 'buyer@elsewhere.example.test';
    const row = (values: Row): Row => ({ id: newId(), company_name: 'New Ltd', ...values });

    expect(await client.insert(P('customer'), 'customers', row({ user_id: IDS.U_CUST, email: other })), 'own account, other address').toMatchObject(refused(403));
    expect(await client.insert(P('customer'), 'customers', row({ user_id: null, email: other })), 'unlinked, other address').toMatchObject(refused(403));
    expect(await client.insert(P('customer'), 'customers', row({ user_id: IDS.U_Y, email: EMAILS.customer })), 'other account, own address').toMatchObject(refused(403));
    expect(await client.insert(P('customer'), 'customers', row({ user_id: IDS.U_CUST })), 'own account, no address').toMatchObject(refused(403));
    // The sign-up page's upsert by address, with another address.
    expect(await client.insert(P('customer'), 'customers', { email: other, company_name: 'New Ltd' }, { onConflict: ['email'], resolution: 'merge' }), 'upsert, other address')
      .toMatchObject(refused(403));
    expect(t.run('SELECT count(*) AS n FROM customers WHERE lower(email) = ? OR user_id = ?', [other, IDS.U_Y])).toEqual([{ n: 0 }]);

    expect(await client.insert(P('customer'), 'customers', row({ user_id: IDS.U_CUST, email: 'Customer@Example.TEST' })), 'own account, own address').toMatchObject({ ok: true });
    expect(await client.insert(P('staff'), 'customers', row({ user_id: IDS.U_Y, email: other })), 'staff').toMatchObject({ ok: true });
  });

  it('the sign-up page\'s upsert by address creates an unlinked row with the account\'s own address', async () => {
    const { t, client } = world();
    const out = await client.insert(P('customer'), 'customers', { email: EMAILS.customer, company_name: 'Sign-up Ltd' }, { onConflict: ['email'], resolution: 'merge' });
    expect(out).toMatchObject({ ok: true });
    expect(t.run('SELECT user_id, company_name FROM customers WHERE email = ?', [EMAILS.customer])).toEqual([{ user_id: null, company_name: 'Sign-up Ltd' }]);
  });

  it('an upsert that passes the insert rule but would leave an existing row outside the update rule is refused', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const unlink = { id: C.OWN, user_id: null, email: EMAILS.customer, company_name: 'Own Ltd' };
    expect(await client.insert(P('customer'), 'customers', unlink, { resolution: 'merge' })).toMatchObject(refused(403));
    expect(t.run('SELECT user_id, email FROM customers WHERE id = ?', [C.OWN])).toEqual([{ user_id: IDS.U_CUST, email: 'own-row@example.test' }]);
    // The same values as a new row pass the insert rule (an unlinked row with the account's own address).
    expect(await client.insert(P('customer'), 'customers', { ...unlink, id: newId() }, { resolution: 'merge' })).toMatchObject({ ok: true });
  });

  it('rows that carry the caller\'s e-mail address but no account or another account are invisible to it', async () => {
    const { t, client } = world();
    const unlinkedMail = fixedId(32, 1);
    const otherMail = fixedId(32, 2);
    put(t, 'auth_users', { id: unlinkedMail, email: 'f1@example.test' });
    put(t, 'auth_users', { id: otherMail, email: 'f2@example.test' });
    put(t, 'user_roles', { id: newId(), user_id: unlinkedMail, role: 'customer' });
    put(t, 'user_roles', { id: newId(), user_id: otherMail, role: 'customer' });
    const rowA = newId();
    const rowB = newId();
    put(t, 'customers', { id: rowA, user_id: null, email: 'f1@example.test', company_name: 'Unlinked' });
    put(t, 'customers', { id: rowB, user_id: IDS.U_X, email: 'F2@example.test', company_name: 'Taken' });
    seedRfq(t, fixedId(32, 3), { customer_id: rowA });
    seedRfq(t, fixedId(32, 4), { customer_id: rowB });

    for (const [uid, email, row] of [[unlinkedMail, 'f1@example.test', rowA], [otherMail, 'f2@example.test', rowB]] as const) {
      const p: DataPrincipal = { kind: 'user', uid, email, sessionId: newId() };
      expect(rowsOf(await client.select(p, 'customers', { columns: ['id'] })), email).toEqual([]);
      expect(rowsOf(await client.select(p, 'rfqs', { columns: ['id'] })), email).toEqual([]);
      expect(await client.update(p, 'customers', { company_name: 'Claimed' }, [eq('id', row)])).toMatchObject({ ok: true, rows: [] });
    }
    expect(t.run('SELECT company_name FROM customers WHERE id IN (?, ?) ORDER BY company_name', [rowA, rowB]))
      .toEqual([{ company_name: 'Taken' }, { company_name: 'Unlinked' }]);
  });

  it('a seeded order of long ago stays out of the public quote window', async () => {
    const { t, client } = world();
    seedRfq(t, R.APPROVED_RECENT, { status: 'approved', created_at: LONG_AGO, rfq_number: RFQ_NUMBER.APPROVED_RECENT });
    expect(await client.insert(P('anon'), 'orders', { id: newId(), title: 'Late', rfq_id: R.APPROVED_RECENT, status: 'new', total_amount: 0 })).toMatchObject(refused(401));
  });
});
