// Review cases of the policy matrix (PHASE7_SPEC.md §5.3): embedded resources, column value guards (an RFQ keeps its
// id), RFQ numbers held by one RFQ, file keys under their RFQ (no way out of the prefix, a number shared by two RFQs
// or equal to another RFQ's id is no prefix), the public quote flow's status, time and count limits, guard rollback,
// the two upsert checks, the update check on the row under its key after the update, row ownership by account id
// (only staff change a customer row's account) and customer rows that carry only the account's own address. Each case
// runs through the minimal harness and the /rest/v1 surface.

import { expect, it } from 'vitest';

import type { DataPrincipal } from '../../../src/data/types';
import { eq, type Outcome, type Row } from './harness/client';
import { C, R, RFQ_NUMBER, seedCustomers, seedRfq } from './harness/scenarios';
import type { TestDb } from './harness/sqlite';
import { forEachVariant } from './harness/variants';
import { EMAILS, fixedId, IDS, LONG_AGO, minutesAgo, newId, PERSONAS, put, type PersonaName } from './harness/world';

const P = (name: PersonaName): DataPrincipal => PERSONAS[name].principal;

const refused = (status: 401 | 403) => ({ ok: false, status, code: '42501' });

/** The unique violation of an RFQ number that another RFQ carries, or that is another RFQ's id. */
const numberTaken = { ok: false, status: 409, code: '23505', message: 'duplicate key value violates unique constraint "rfqs_rfq_number_key"' };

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

  it('an RFQ keeps its id: an update that changes it is refused for customers, staff and tenant administrators, and accepted from the service principal', async () => {
    const { t, client } = world();
    seedCustomers(t);
    /** A number in the form of an RFQ id (copied data or a service write). */
    const idShaped = 'abcdef12-3456-4789-8abc-def012345670';
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE, title: 'Mine' });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: idShaped.toUpperCase() });
    seedRfq(t, R.TADM, { customer_id: C.TADM, tenant_id: IDS.T_OTHER });
    const before = t.run('SELECT * FROM rfqs ORDER BY id');
    const idGuard = { ...refused(403), message: 'permission denied for column id' };

    // A new id inside the caller's rules otherwise, and an id equal to another RFQ's number.
    expect(await client.update(P('customer'), 'rfqs', { id: newId(), title: 'Renamed' }, [eq('id', R.MINE)]), 'customer').toMatchObject(idGuard);
    for (const persona of ['staff', 'admin'] as const) {
      expect(await client.update(P(persona), 'rfqs', { id: idShaped }, [eq('id', R.MINE)]), `${persona} number as id`).toMatchObject(idGuard);
      expect(await client.update(P(persona), 'rfqs', { id: newId(), title: 'Renamed' }, [eq('id', R.MINE)]), `${persona} new id`).toMatchObject(idGuard);
    }
    expect(await client.update(P('tenant_admin'), 'rfqs', { id: newId() }, [eq('id', R.TADM)]), 'tenant admin').toMatchObject(idGuard);
    // One update over several RFQs gives each the same id: refused as a change of id.
    const both = [{ column: 'id', op: 'in', value: [R.MINE, R.FOREIGN] }] as const;
    expect(await client.update(P('staff'), 'rfqs', { id: R.MINE, title: 'x' }, both), 'staff, two rows').toMatchObject(idGuard);
    expect(t.run('SELECT * FROM rfqs ORDER BY id')).toEqual(before);

    // A write-back that carries the row's own id, and a merge upsert by id, keep it and are accepted.
    expect(await client.update(P('customer'), 'rfqs', { id: R.MINE, title: 'Same id' }, [eq('id', R.MINE)])).toMatchObject({ ok: true });
    expect(await client.update(P('tenant_admin'), 'rfqs', { id: R.TADM, title: 'Same id' }, [eq('id', R.TADM)])).toMatchObject({ ok: true });
    expect(await client.insert(P('staff'), 'rfqs', { id: R.MINE, company_name: 'Mine', title: 'Upserted' }, { resolution: 'merge' })).toMatchObject({ ok: true });
    // A new RFQ may carry its id.
    const fresh = newId();
    expect(await client.insert(P('customer'), 'rfqs', { id: fresh, company_name: 'Mine', customer_id: C.OWN, title: 'Fresh' })).toMatchObject({ ok: true });
    expect(t.run('SELECT id, title FROM rfqs WHERE id IN (?, ?, ?) ORDER BY id', [R.MINE, R.TADM, fresh])).toEqual([
      { id: R.MINE, title: 'Upserted' },
      { id: R.TADM, title: 'Same id' },
      { id: fresh, title: 'Fresh' },
    ]);

    // The service principal is not bound by the guard.
    const moved = newId();
    expect(await client.update(P('service'), 'rfqs', { id: moved }, [eq('id', R.FOREIGN)])).toMatchObject({ ok: true });
    expect(t.run('SELECT count(*) AS n FROM rfqs WHERE id = ?', [moved])).toEqual([{ n: 1 }]);
  });
});

forEachVariant('RFQ numbers held by one RFQ (unique value rule, 23505)', (world) => {
  /** An RFQ id with hex letters, so its upper-case form differs from it. */
  const LETTERED = 'abcdef12-3456-4789-8abc-def012345678';

  it('staff and tenant administrators cannot set a number another RFQ carries, or another RFQ\'s id in any letter case', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const ownRow = fixedId(38, 1);
    const ownRfq = fixedId(38, 2);
    put(t, 'customers', { id: ownRow, user_id: IDS.U_TADM, email: EMAILS.tenant_admin, company_name: 'Administrator Ltd' });
    seedRfq(t, ownRfq, { customer_id: ownRow, rfq_number: 'RFQ-01112026-8' });
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    seedRfq(t, LETTERED, { customer_id: C.FOREIGN, rfq_number: 'RFQ-01112026-5' });
    const before = t.run('SELECT id, rfq_number FROM rfqs ORDER BY id');
    const staff = P('staff');
    const tadm = P('tenant_admin');

    for (const number of [RFQ_NUMBER.FOREIGN, LETTERED, LETTERED.toUpperCase()]) {
      expect(await client.insert(staff, 'rfqs', { id: newId(), company_name: 'New', rfq_number: number }), `staff insert ${number}`).toMatchObject(numberTaken);
      expect(await client.update(staff, 'rfqs', { rfq_number: number }, [eq('id', R.MINE)]), `staff update ${number}`).toMatchObject(numberTaken);
      expect(await client.update(tadm, 'rfqs', { rfq_number: number }, [eq('id', ownRfq)]), `tenant admin update ${number}`).toMatchObject(numberTaken);
      expect(await client.insert(tadm, 'rfqs', { id: newId(), company_name: 'T', customer_id: ownRow, rfq_number: number }), `tenant admin insert ${number}`)
        .toMatchObject(numberTaken);
    }
    // Every refusal rolled its batch back.
    expect(t.run('SELECT id, rfq_number FROM rfqs ORDER BY id')).toEqual(before);
  });

  it('accepts NULL, a free number, a number that matches another only in letter case, and the RFQ\'s own id', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    seedRfq(t, LETTERED, { customer_id: C.FOREIGN, rfq_number: 'RFQ-01112026-5' });
    const staff = P('staff');

    expect(await client.insert(staff, 'rfqs', [{ id: newId(), company_name: 'A', rfq_number: null }, { id: newId(), company_name: 'B', rfq_number: null }])).toMatchObject({ ok: true });
    expect(await client.insert(staff, 'rfqs', { id: newId(), company_name: 'C', rfq_number: 'RFQ-02112026-1' })).toMatchObject({ ok: true });
    // Numbers compare exactly; ids in any letter case.
    expect(await client.update(staff, 'rfqs', { rfq_number: RFQ_NUMBER.FOREIGN.toLowerCase() }, [eq('id', R.MINE)])).toMatchObject({ ok: true });
    expect(await client.update(staff, 'rfqs', { rfq_number: LETTERED.toUpperCase() }, [eq('id', LETTERED)])).toMatchObject({ ok: true });
    expect(await client.update(staff, 'rfqs', { rfq_number: null }, [eq('id', R.FOREIGN)])).toMatchObject({ ok: true });
    expect(t.run('SELECT id, rfq_number FROM rfqs WHERE id IN (?, ?, ?) ORDER BY id', [R.MINE, R.FOREIGN, LETTERED])).toEqual([
      { id: R.MINE, rfq_number: RFQ_NUMBER.FOREIGN.toLowerCase() },
      { id: R.FOREIGN, rfq_number: null },
      { id: LETTERED, rfq_number: LETTERED.toUpperCase() },
    ]);
  });

  it('an empty number counts as no number, as NULL: several RFQs may carry it', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: '' });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    seedRfq(t, R.PART, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.PART });
    const staff = P('staff');
    const [a, b] = [newId(), newId()];

    expect(await client.insert(staff, 'rfqs', [{ id: a, company_name: 'A', rfq_number: '' }, { id: b, company_name: 'B', rfq_number: '' }])).toMatchObject({ ok: true });
    expect(await client.update(staff, 'rfqs', { rfq_number: '' }, [eq('id', R.FOREIGN)])).toMatchObject({ ok: true });
    // A merge upsert that changes a stored number to '', and one that keeps ''.
    expect(await client.insert(staff, 'rfqs', { id: R.PART, company_name: 'Part', rfq_number: '' }, { resolution: 'merge' })).toMatchObject({ ok: true });
    expect(await client.insert(staff, 'rfqs', { id: b, company_name: 'B', rfq_number: '' }, { resolution: 'merge' })).toMatchObject({ ok: true });
    expect(t.run('SELECT count(*) AS n FROM rfqs WHERE rfq_number = \'\'')).toEqual([{ n: 5 }]);
  });

  it('a write that keeps an RFQ\'s number is not checked; one update giving two RFQs one number is refused', async () => {
    const { t, client } = world();
    seedCustomers(t);
    // Copied data in which two RFQs share a number.
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.PART, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.MINE });

    expect(await client.update(P('staff'), 'rfqs', { rfq_number: RFQ_NUMBER.MINE, general_notes: 'staff' }, [eq('id', R.MINE)])).toMatchObject({ ok: true });
    expect(await client.update(P('customer'), 'rfqs', { rfq_number: RFQ_NUMBER.MINE, general_notes: 'customer' }, [eq('id', R.MINE)])).toMatchObject({ ok: true });
    expect(await client.insert(P('staff'), 'rfqs', { id: R.MINE, company_name: 'Mine', rfq_number: RFQ_NUMBER.MINE, general_notes: 'upsert' }, { resolution: 'merge' }))
      .toMatchObject({ ok: true });
    expect(t.run('SELECT general_notes FROM rfqs WHERE id = ?', [R.MINE])).toEqual([{ general_notes: 'upsert' }]);

    const both = [{ column: 'id', op: 'in', value: [R.MINE, R.PART] }] as const;
    expect(await client.update(P('staff'), 'rfqs', { rfq_number: 'RFQ-02112026-1' }, both)).toMatchObject(numberTaken);
    expect(t.run('SELECT rfq_number FROM rfqs WHERE id IN (?, ?)', [R.MINE, R.PART])).toEqual([{ rfq_number: RFQ_NUMBER.MINE }, { rfq_number: RFQ_NUMBER.MINE }]);
    // Renumbered one RFQ at a time, each number is its RFQ's alone.
    expect(await client.update(P('staff'), 'rfqs', { rfq_number: 'RFQ-02112026-1' }, [eq('id', R.PART)])).toMatchObject({ ok: true });
    expect(await client.update(P('staff'), 'rfqs', { rfq_number: 'RFQ-02112026-1' }, [eq('id', R.MINE)])).toMatchObject(numberTaken);
  });

  it('an upsert is checked for new rows and for existing rows whose number changes; ignore-duplicates writes no existing row', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    const staff = P('staff');
    const fresh = fixedId(38, 3);
    const merge = { resolution: 'merge' } as const;
    const ignore = { resolution: 'ignore' } as const;

    expect(await client.insert(staff, 'rfqs', { id: R.MINE, company_name: 'Mine', rfq_number: RFQ_NUMBER.FOREIGN }, merge)).toMatchObject(numberTaken);
    expect(await client.insert(staff, 'rfqs', { id: fresh, company_name: 'New', rfq_number: RFQ_NUMBER.FOREIGN }, merge)).toMatchObject(numberTaken);
    expect(await client.insert(staff, 'rfqs', { id: fresh, company_name: 'New', rfq_number: R.FOREIGN }, ignore)).toMatchObject(numberTaken);
    // Two new rows of one request with one number.
    expect(await client.insert(staff, 'rfqs', [{ id: fresh, company_name: 'A', rfq_number: 'RFQ-03112026-1' }, { id: fixedId(38, 4), company_name: 'B', rfq_number: 'RFQ-03112026-1' }]))
      .toMatchObject(numberTaken);
    // An existing row is not written by ignore-duplicates, so its payload number is not checked.
    expect(await client.insert(staff, 'rfqs', { id: R.MINE, company_name: 'Mine', rfq_number: RFQ_NUMBER.FOREIGN }, ignore)).toMatchObject({ ok: true });
    expect(t.run('SELECT id, rfq_number FROM rfqs ORDER BY id')).toEqual([
      { id: R.MINE, rfq_number: RFQ_NUMBER.MINE },
      { id: R.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN },
    ]);

    expect(await client.insert(staff, 'rfqs', [
      { id: R.MINE, company_name: 'Mine', rfq_number: 'RFQ-03112026-2' },
      { id: fresh, company_name: 'New', rfq_number: 'RFQ-03112026-3' },
    ], merge)).toMatchObject({ ok: true });
    expect(t.run('SELECT id, rfq_number FROM rfqs ORDER BY id')).toEqual([
      { id: R.MINE, rfq_number: 'RFQ-03112026-2' },
      { id: R.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN },
      { id: fresh, rfq_number: 'RFQ-03112026-3' },
    ]);
  });

  it('the customer portal duplicate (a row written back without its number) and the staff page\'s first number for an RFQ without one', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: 'RFQ-01112026-1', title: 'Mine', created_at: '2026-11-01T09:00:00+00:00' });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: null, created_at: '2026-11-01T10:00:00+00:00' });
    const copy = { id: newId(), company_name: 'Mine', customer_id: C.OWN, title: 'Mine (Copy)', source: 'web', inbound_email_id: null };
    expect(await client.insert(P('customer'), 'rfqs', copy)).toMatchObject({ ok: true });
    // The staff page writes `RFQ-<ddMMyyyy of created_at>-1` for an RFQ without a number: refused while another RFQ
    // carries it (the page keeps showing its temporary number), accepted once that number is free.
    const first = 'RFQ-01112026-1';
    expect(await client.update(P('staff'), 'rfqs', { rfq_number: first }, [eq('id', R.FOREIGN)])).toMatchObject(numberTaken);
    expect(t.run('SELECT rfq_number FROM rfqs WHERE id = ?', [R.FOREIGN])).toEqual([{ rfq_number: null }]);
    t.run('UPDATE rfqs SET rfq_number = ? WHERE id = ?', ['RFQ-01112026-7', R.MINE]);
    expect(await client.update(P('staff'), 'rfqs', { rfq_number: first }, [eq('id', R.FOREIGN)])).toMatchObject({ ok: true });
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

    // Exempt from the number guard, the administrator still cannot give its own RFQ the other RFQ's number ...
    expect(await client.update(P('tenant_admin'), 'rfqs', { rfq_number: RFQ_NUMBER.FOREIGN }, [eq('id', ownRfq)])).toMatchObject(numberTaken);
    // ... and where copied data holds a shared number, a key under that number is no key of either RFQ; a key under
    // the RFQ's id still is.
    t.run('UPDATE rfqs SET rfq_number = ? WHERE id = ?', [RFQ_NUMBER.FOREIGN, ownRfq]);
    expect(await client.insert(P('tenant_admin'), 'rfq_files', file(ownRfq, `${RFQ_NUMBER.FOREIGN}/part-1/a.step`))).toMatchObject(refused(403));
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 0 }]);
    expect(await client.insert(P('tenant_admin'), 'rfq_files', file(ownRfq, `${ownRfq}/p1/a.step`))).toMatchObject({ ok: true });

    // A customer whose RFQ shares its number with another RFQ: the same.
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.PART, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.MINE });
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${RFQ_NUMBER.MINE}/part-1/a.step`))).toMatchObject(refused(403));
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${R.MINE}/p1/a.step`))).toMatchObject({ ok: true });
  });

  it('an RFQ number is a key prefix only as one whole segment that is no other RFQ\'s id', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const ownRow = fixedId(36, 1);
    const ownRfq = fixedId(36, 2);
    // The tenant administrator's own customer row and RFQ; the administrator may set the RFQ's number.
    put(t, 'customers', { id: ownRow, user_id: IDS.U_TADM, email: EMAILS.tenant_admin, company_name: 'Administrator Ltd' });
    seedRfq(t, ownRfq, { customer_id: ownRow, rfq_number: 'RFQ-01112026-8' });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    const tadm = P('tenant_admin');
    const upper = R.FOREIGN.toUpperCase();
    // [number, key, the number is another RFQ's id]
    const numbers: Array<[string, string, boolean]> = [
      [R.FOREIGN, `${R.FOREIGN}/p1/a.step`, true],
      [upper, `${upper}/p1/a.step`, true],
      [`${R.FOREIGN}/p1`, `${R.FOREIGN}/p1/a.step`, false],
    ];
    for (const [number, path, isId] of numbers) {
      t.run('UPDATE rfqs SET rfq_number = ? WHERE id = ?', ['RFQ-01112026-8', ownRfq]);
      const set = await client.update(tadm, 'rfqs', { rfq_number: number }, [eq('id', ownRfq)]);
      if (isId) {
        // Another RFQ's id is refused as a number; copied data may still hold one.
        expect(set, number).toMatchObject(numberTaken);
        t.run('UPDATE rfqs SET rfq_number = ? WHERE id = ?', [number, ownRfq]);
      } else {
        expect(set, number).toMatchObject({ ok: true });
      }
      expect(await client.insert(tadm, 'rfq_files', file(ownRfq, path)), path).toMatchObject(refused(403));
    }
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 0 }]);

    // A key under the RFQ's own id stays its key; a number that is one segment and the RFQ's alone is a prefix.
    expect(await client.insert(tadm, 'rfq_files', file(ownRfq, `${ownRfq}/p1/a.step`))).toMatchObject({ ok: true });
    expect(await client.update(tadm, 'rfqs', { rfq_number: 'RFQ-01112026-8' }, [eq('id', ownRfq)])).toMatchObject({ ok: true });
    expect(await client.insert(tadm, 'rfq_files', file(ownRfq, 'RFQ-01112026-8/part-1/a.step'))).toMatchObject({ ok: true });
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 2 }]);
  });

  it('a key under an RFQ\'s id counts only while no other RFQ carries that id as its number, in any letter case', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.RECENT, { rfq_number: RFQ_NUMBER.RECENT, created_at: minutesAgo(5) });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    const setForeignNumber = (n: string): void => {
      t.run('UPDATE rfqs SET rfq_number = ? WHERE id = ?', [n, R.FOREIGN]);
    };

    for (const number of [R.MINE, R.MINE.toUpperCase()]) {
      setForeignNumber(number);
      expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${R.MINE}/p1/a.step`)), number).toMatchObject(refused(403));
    }
    setForeignNumber(R.RECENT);
    expect(await client.insert(P('anon'), 'rfq_files', file(R.RECENT, `${R.RECENT}/p1/a.step`))).toMatchObject(refused(401));
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 0 }]);
    // The number prefix of an RFQ whose own number is unique still counts meanwhile; staff are not bound.
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${RFQ_NUMBER.MINE}/part-1/a.step`))).toMatchObject({ ok: true });
    expect(await client.insert(P('staff'), 'rfq_files', file(R.MINE, `${R.MINE}/p1/staff.step`))).toMatchObject({ ok: true });

    // Once no other RFQ carries the id as its number, the id prefix counts again.
    setForeignNumber(RFQ_NUMBER.FOREIGN);
    expect(await client.insert(P('customer'), 'rfq_files', file(R.MINE, `${R.MINE}/p1/a.step`))).toMatchObject({ ok: true });
    expect(await client.insert(P('anon'), 'rfq_files', file(R.RECENT, `${R.RECENT}/p1/a.step`))).toMatchObject({ ok: true });
    expect(t.run('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 4 }]);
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

  it('only staff change the account a customer row belongs to; a tenant administrator writes rows back unchanged', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const linked = fixedId(35, 1);
    put(t, 'customers', { id: linked, user_id: IDS.U_X, tenant_id: IDS.T_OTHER, email: 'tenant-linked@example.test', company_name: 'Linked Ltd' });
    const tadm = P('tenant_admin');
    const accounts = () => t.run('SELECT id, user_id FROM customers WHERE id IN (?, ?) ORDER BY id', [C.TADM, linked]);
    const before = accounts();
    expect(before).toEqual([{ id: C.TADM, user_id: null }, { id: linked, user_id: IDS.U_X }]);

    for (const uid of [IDS.U_TADM, IDS.U_Y, null]) {
      expect(await client.update(tadm, 'customers', { user_id: uid }, [eq('id', linked)]), `linked row → ${uid}`).toMatchObject(refused(403));
    }
    for (const uid of [IDS.U_TADM, IDS.U_Y]) {
      expect(await client.update(tadm, 'customers', { user_id: uid }, [eq('id', C.TADM)]), `unlinked row → ${uid}`).toMatchObject(refused(403));
    }
    // The same through an upsert by address.
    const upsert = { onConflict: ['email'], resolution: 'merge' } as const;
    expect(await client.insert(tadm, 'customers', { email: 'tenant-row@example.test', user_id: IDS.U_TADM, company_name: 'Tenant Ltd' }, upsert))
      .toMatchObject(refused(403));
    expect(accounts()).toEqual(before);

    // The customers page's save sends the row back with its account unchanged.
    expect(await client.update(tadm, 'customers', { user_id: IDS.U_X, company_name: 'Linked GmbH' }, [eq('id', linked)])).toMatchObject({ ok: true });
    expect(await client.update(tadm, 'customers', { user_id: null, company_name: 'Tenant GmbH' }, [eq('id', C.TADM)])).toMatchObject({ ok: true });
    expect(t.run('SELECT company_name FROM customers WHERE id IN (?, ?) ORDER BY id', [C.TADM, linked]))
      .toEqual([{ company_name: 'Tenant GmbH' }, { company_name: 'Linked GmbH' }]);
    expect(accounts()).toEqual(before);

    // Staff may link a row to any account.
    expect(await client.update(P('staff'), 'customers', { user_id: IDS.U_Y }, [eq('id', linked)])).toMatchObject({ ok: true });
    expect(t.run('SELECT user_id FROM customers WHERE id = ?', [linked])).toEqual([{ user_id: IDS.U_Y }]);
  });

  it('a new customer row is linked to the caller\'s own account or to none, except for staff', async () => {
    const { t, client } = world();
    const tadm = P('tenant_admin');
    const row = (values: Row): Row => ({ id: newId(), tenant_id: IDS.T_OTHER, company_name: 'Tenant customer', ...values });

    expect(await client.insert(tadm, 'customers', row({ user_id: IDS.U_Y, email: 'tenant-a@example.test' })), 'another account').toMatchObject(refused(403));
    expect(t.run('SELECT count(*) AS n FROM customers')).toEqual([{ n: 0 }]);
    expect(await client.insert(tadm, 'customers', row({ user_id: IDS.U_TADM, email: 'tenant-b@example.test' })), 'own account').toMatchObject({ ok: true });
    expect(await client.insert(tadm, 'customers', row({ user_id: null, email: 'tenant-c@example.test' })), 'unlinked').toMatchObject({ ok: true });
    expect(await client.insert(tadm, 'customers', row({ email: 'tenant-d@example.test' })), 'no account given').toMatchObject({ ok: true });
    expect(await client.insert(P('staff'), 'customers', row({ user_id: IDS.U_Y, email: 'tenant-e@example.test' })), 'staff').toMatchObject({ ok: true });
    expect(t.run('SELECT email, user_id FROM customers ORDER BY email')).toEqual([
      { email: 'tenant-b@example.test', user_id: IDS.U_TADM },
      { email: 'tenant-c@example.test', user_id: null },
      { email: 'tenant-d@example.test', user_id: null },
      { email: 'tenant-e@example.test', user_id: IDS.U_Y },
    ]);
  });

  it('a customer writes its own row back with its account unchanged and cannot hand it to another account', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const me = P('customer');
    expect(await client.update(me, 'customers', { user_id: IDS.U_CUST, company_name: 'Own GmbH' }, [eq('id', C.OWN)])).toMatchObject({ ok: true });
    for (const uid of [IDS.U_Y, null]) {
      expect(await client.update(me, 'customers', { user_id: uid }, [eq('id', C.OWN)]), String(uid)).toMatchObject(refused(403));
    }
    expect(t.run('SELECT user_id, company_name FROM customers WHERE id = ?', [C.OWN])).toEqual([{ user_id: IDS.U_CUST, company_name: 'Own GmbH' }]);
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

/**
 * A row a persona may update, and a patch that would put it outside that persona's update check. Each patch, the new
 * key included, sets only columns no column guard binds for that persona, so the update check is what refuses it. An
 * RFQ keeps its id (a column guard), so the RFQ cases are a separate test below.
 */
interface KeyChange { persona: PersonaName; table: string; seed(t: TestDb): string; patch: Row }

const KEY_CHANGES: Record<string, KeyChange> = {
  'a tenant page moved to another tenant': {
    persona: 'tenant_admin', table: 'tenant_pages', patch: { tenant_id: IDS.T_DEF },
    seed: (t) => String(put(t, 'tenant_pages', { id: newId(), tenant_id: IDS.T_OTHER, slug: 'home', title: 'Home', is_published: true }).id),
  },
  'a tenant capability moved to another tenant': {
    persona: 'tenant_admin', table: 'tenant_capabilities', patch: { tenant_id: IDS.T_DEF },
    seed: (t) => {
      put(t, 'capabilities_registry', { key: 'cap_k', label: 'K' });
      return String(put(t, 'tenant_capabilities', { id: newId(), tenant_id: IDS.T_OTHER, capability: 'cap_k' }).id);
    },
  },
  'a tenant quote field moved to another tenant': {
    persona: 'tenant_admin', table: 'tenant_quote_fields', patch: { tenant_id: IDS.T_DEF },
    seed: (t) => {
      put(t, 'capabilities_registry', { key: 'cap_k', label: 'K' });
      return String(put(t, 'tenant_quote_fields', { id: newId(), tenant_id: IDS.T_OTHER, capability: 'cap_k', field_key: 'f1' }).id);
    },
  },
  'a product moved to another tenant': {
    persona: 'tenant_admin', table: 'products', patch: { tenant_id: IDS.T_DEF },
    seed: (t) => String(put(t, 'products', { id: newId(), name: 'Tenant product', tenant_id: IDS.T_OTHER }).id),
  },
  'a production partner moved to another tenant': {
    persona: 'tenant_admin', table: 'production_partners', patch: { tenant_id: IDS.T_DEF },
    seed: (t) => String(put(t, 'production_partners', { id: newId(), company_name: 'Tenant Works', contact_name: 'T', email: 'tenant-works@example.test', tenant_id: IDS.T_OTHER }).id),
  },
  'a customer row moved to another tenant': {
    persona: 'tenant_admin', table: 'customers', patch: { tenant_id: IDS.T_DEF },
    seed: (t) => {
      seedCustomers(t);
      return C.TADM;
    },
  },
  'an order handed to another partner': {
    persona: 'partner', table: 'orders', patch: { partner_id: IDS.PP_OTHER },
    seed: (t) => {
      seedCustomers(t);
      return String(put(t, 'orders', { id: newId(), title: 'Assigned', customer_id: C.FOREIGN, partner_id: IDS.PP_OWN, status: 'in_production' }).id);
    },
  },
  'an order moved to another tenant': {
    persona: 'tenant_admin', table: 'orders', patch: { tenant_id: IDS.T_DEF },
    seed: (t) => {
      seedCustomers(t);
      return String(put(t, 'orders', { id: newId(), title: 'Tenant order', customer_id: C.TADM, tenant_id: IDS.T_OTHER, status: 'in_production' }).id);
    },
  },
  'a customer profile handed to another account': {
    persona: 'customer', table: 'customer_profiles', patch: { user_id: IDS.U_Y },
    seed: (t) => String(put(t, 'customer_profiles', { id: newId(), user_id: IDS.U_CUST }).id),
  },
  'a stored e-mail handed to another account': {
    persona: 'customer', table: 'user_emails', patch: { user_id: IDS.U_Y },
    seed: (t) => String(put(t, 'user_emails', { id: newId(), user_id: IDS.U_CUST, sender: 'a@example.test', recipient: 'b@example.test' }).id),
  },
  'a catalogue material moved out of the default tenant': {
    persona: 'staff', table: 'catalog_materials', patch: { tenant_id: IDS.T_OTHER },
    seed: (t) => {
      const category = fixedId(37, 1);
      put(t, 'material_categories', { id: category, tenant_id: IDS.T_DEF, name: 'Sheets', slug: 'sheets', form_factor: 'sheet' });
      return String(put(t, 'catalog_materials', { id: newId(), tenant_id: IDS.T_DEF, category_id: category, name: 'S235 sheet', material_grade: 'S235', form_factor: 'sheet' }).id);
    },
  },
  'a material category moved out of the default tenant': {
    persona: 'staff', table: 'material_categories', patch: { tenant_id: IDS.T_OTHER },
    seed: (t) => String(put(t, 'material_categories', { id: newId(), tenant_id: IDS.T_DEF, name: 'Sheets', slug: 'sheets', form_factor: 'sheet' }).id),
  },
};

forEachVariant('updates that change a row\'s primary key', (world) => {
  for (const [name, c] of Object.entries(KEY_CHANGES)) {
    it(`a PATCH must keep the row inside the caller's rules under its new key: ${name}`, async () => {
      const { t, client } = world();
      const id = c.seed(t);
      const before = t.run(`SELECT * FROM ${c.table} WHERE id = ?`, [id]);
      expect(before).toHaveLength(1);
      // The update check is what refuses (a column guard would answer 'permission denied for column').
      const check = { ...refused(403), message: expect.stringMatching(/^new row violates row-level security policy/) };
      // The control: the same change without a new key is refused.
      expect(await client.update(P(c.persona), c.table, c.patch, [eq('id', id)]), 'same key').toMatchObject(check);
      const moved = newId();
      expect(await client.update(P(c.persona), c.table, { id: moved, ...c.patch }, [eq('id', id)]), 'new key').toMatchObject(check);
      expect(t.run(`SELECT * FROM ${c.table} WHERE id = ?`, [id])).toEqual(before);
      expect(t.run(`SELECT count(*) AS n FROM ${c.table} WHERE id = ?`, [moved])).toEqual([{ n: 0 }]);
    });
  }

  // Not update-check coverage: the customers.user_id column guard refuses this patch before the update check runs
  // (a customer row's account changes only through staff), with or without a new key. Kept as a guard case.
  it('a customer row handed to another account is refused by the column guard, with or without a new key', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const before = t.run('SELECT * FROM customers WHERE id = ?', [C.OWN]);
    const guard = { ...refused(403), message: 'permission denied for column user_id' };
    expect(await client.update(P('customer'), 'customers', { user_id: IDS.U_Y }, [eq('id', C.OWN)]), 'same key').toMatchObject(guard);
    const moved = newId();
    expect(await client.update(P('customer'), 'customers', { id: moved, user_id: IDS.U_Y }, [eq('id', C.OWN)]), 'new key').toMatchObject(guard);
    expect(t.run('SELECT * FROM customers WHERE id = ?', [C.OWN])).toEqual(before);
    expect(t.run('SELECT count(*) AS n FROM customers WHERE id = ?', [moved])).toEqual([{ n: 0 }]);
  });

  // Not update-check coverage under a new key: an RFQ keeps its id (the rfqs.id column guard refuses a new id before
  // the update check runs). Under its own id the update check refuses the move.
  it('an RFQ moved to another customer or tenant: the update check refuses it under its id, the id guard under a new id', async () => {
    const { t, client } = world();
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN });
    seedRfq(t, R.TADM, { customer_id: C.TADM, tenant_id: IDS.T_OTHER });
    const before = t.run('SELECT * FROM rfqs ORDER BY id');
    const check = { ...refused(403), message: expect.stringMatching(/^new row violates row-level security policy/) };
    const guard = { ...refused(403), message: 'permission denied for column id' };
    const cases = [['customer', R.MINE, { customer_id: C.FOREIGN }], ['tenant_admin', R.TADM, { tenant_id: IDS.T_DEF }]] as const;
    for (const [persona, id, patch] of cases) {
      expect(await client.update(P(persona), 'rfqs', patch, [eq('id', id)]), `${persona} same key`).toMatchObject(check);
      expect(await client.update(P(persona), 'rfqs', { id: newId(), ...patch }, [eq('id', id)]), `${persona} new key`).toMatchObject(guard);
    }
    expect(t.run('SELECT * FROM rfqs ORDER BY id')).toEqual(before);
  });

  it('a PATCH that gives a row a new key and keeps it inside the caller\'s rules is accepted', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const profile = String(put(t, 'customer_profiles', { id: newId(), user_id: IDS.U_CUST, company_name: 'Mine' }).id);
    const page = String(put(t, 'tenant_pages', { id: newId(), tenant_id: IDS.T_OTHER, slug: 'home', title: 'Home', is_published: true }).id);
    const renamed = newId();
    const moved = newId();
    expect(await client.update(P('customer'), 'customer_profiles', { id: renamed, company_name: 'Renamed' }, [eq('id', profile)])).toMatchObject({ ok: true });
    expect(await client.update(P('tenant_admin'), 'tenant_pages', { id: moved, tenant_id: IDS.T_OTHER }, [eq('id', page)])).toMatchObject({ ok: true });
    expect(t.run('SELECT id, user_id, company_name FROM customer_profiles')).toEqual([{ id: renamed, user_id: IDS.U_CUST, company_name: 'Renamed' }]);
    expect(t.run('SELECT id, tenant_id FROM tenant_pages')).toEqual([{ id: moved, tenant_id: IDS.T_OTHER }]);
  });

  it('an upsert by another unique key that changes the key of an existing row is checked on that row', async () => {
    const { t, client } = world();
    seedCustomers(t);
    const before = t.run('SELECT * FROM customers WHERE id = ?', [C.TADM]);
    const moved = newId();
    const out = await client.insert(P('tenant_admin'), 'customers', { email: 'tenant-row@example.test', id: moved, tenant_id: IDS.T_DEF, company_name: 'Tenant Ltd' }, {
      onConflict: ['email'], resolution: 'merge',
    });
    expect(out).toMatchObject(refused(403));
    expect(t.run('SELECT * FROM customers WHERE id = ?', [C.TADM])).toEqual(before);
    expect(t.run('SELECT count(*) AS n FROM customers WHERE id = ?', [moved])).toEqual([{ n: 0 }]);
  });
});
