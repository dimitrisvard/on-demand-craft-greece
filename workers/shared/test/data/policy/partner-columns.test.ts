// What a production partner reads of a customer's rows (PHASE7_SPEC.md §4.6.3, M3; policy/partner-columns.ts): the parts
// and the dates, never whose they are. Each case runs through the minimal harness and the /rest/v1 surface. Every value
// is synthetic.

import { describe, expect, it } from 'vitest';

import { PARTNER_READS, partnerColumnSql } from '../../../src/data/policy/partner-columns';
import { SCHEMA } from '../../../src/data/schema.generated';
import type { AuthContext, DataPrincipal } from '../../../src/data/types';
import { eq, type FilterSpec, type Outcome, type Row } from './harness/client';
import { C, O, R, RFQ_NUMBER, seedCustomers, seedRfq } from './harness/scenarios';
import type { TestDb } from './harness/sqlite';
import { forEachVariant } from './harness/variants';
import { fixedId, IDS, newId, PERSONAS, put, type PersonaName } from './harness/world';

const P = (name: PersonaName): DataPrincipal => PERSONAS[name].principal;

function rowsOf(out: Outcome): Row[] {
  if (!out.ok) throw new Error(`expected success, got ${out.status} ${out.code} ${out.message}`);
  return out.rows;
}

/** The customer of a request, as the request itself carries it. Every text holds 'Acme' or one of the other marks. */
const CUSTOMER = {
  company_name: 'Acme Ltd', vat_id: 'EL-Acme-1', address: 'Akropolis Street 1', city: 'Acmeville', zip_code: 'Acme-117', country: 'Acmeland',
  contact_first_name: 'Maria', contact_last_name: 'Papadopoulou', contact_position: 'Acme buyer', contact_email: 'buyer@example.test',
  contact_phone: '+30 210 0000001', mobile: '+30 690 0000002', general_notes: 'Call Maria at Acme', description: 'For Acme, ask Maria',
  internal_request_number: 'ACME-77',
} as const;
const MARKS = /acme|akropolis|maria|papadopoulou|buyer|\+30/i;
const HIDDEN = {
  rfqs: [...Object.keys(CUSTOMER), 'title', 'customer_id', 'inbound_email_id', 'captcha_token', 'terms_accepted'],
  orders: ['customer_id', 'title'],
  order_items: [],
  rfq_files: ['r2_key', 'sha256'],
};
const HASH = 'ab'.repeat(32);
const PARTS = [{ id: 'p1', product_name: 'Bracket', quantity: 4 }];

/** One request with an order of the partner, one with an open order of the job board. */
function seed(t: TestDb): void {
  seedCustomers(t);
  for (const [rfq, order, number, more] of [[R.PART, O.PART, RFQ_NUMBER.PART, { partner_id: IDS.PP_OWN, status: 'in_production' }], [R.FOREIGN, O.NEW, RFQ_NUMBER.FOREIGN, { status: 'new' }]] as const) {
    seedRfq(t, rfq, { ...CUSTOMER, title: `${number} - Acme Ltd`, rfq_number: number, customer_id: C.FOREIGN, status: 'approved', parts_details: PARTS });
    put(t, 'orders', { id: order, title: `${number} - Acme Ltd`, customer_id: C.FOREIGN, rfq_id: rfq, total_amount: 100, currency: 'EUR', ...more });
    put(t, 'order_items', { id: newId(), order_id: order, product_name: 'Bracket' });
  }
}

describe('the columns a partner reads', () => {
  it('are exactly these; a new column is hidden until it is listed', () => {
    const hidden = Object.fromEntries(Object.entries(PARTNER_READS).map(([table, reads]) => {
      const columns = SCHEMA.tables[table].columns.map((c) => c.name);
      expect(reads.filter((c) => !columns.includes(c)), table).toEqual([]);
      return [table, columns.filter((c) => !reads.includes(c)).sort()];
    }));
    expect(hidden).toEqual(Object.fromEntries(Object.entries(HIDDEN).map(([table, columns]) => [table, [...columns].sort()])));
  });

  it('an id that is no UUID never reaches the SQL', () => {
    const ctx = { principal: { kind: 'user' }, partner: true, staff: false, customerIds: ["x') OR 1=1 --"], tenantAdminIds: [fixedId(1, 1)] } as unknown as AuthContext;
    expect(partnerColumnSql('rfqs', 'company_name', ctx, 'r')).toBe(`CASE WHEN r.tenant_id IN ('${fixedId(1, 1)}') THEN r."company_name" ELSE NULL END`);
  });
});

forEachVariant('the customer of a partner\'s order', (world) => {
  it('is in nothing the partner reads, for its own orders and the open ones alike', async () => {
    const { t, client } = world();
    seed(t);
    const rfqs = rowsOf(await client.select(P('partner'), 'rfqs', { order: [{ column: 'id' }] }));
    expect(rfqs.map((r) => r.id).sort()).toEqual([R.PART, R.FOREIGN].sort());
    for (const r of rfqs) {
      for (const column of HIDDEN.rfqs) expect(r[column], column).toBe(column === 'title' ? r.rfq_number : null);
      expect(r).toMatchObject({ parts_details: PARTS, status: 'approved' });
    }
    const orders = rowsOf(await client.select(P('partner'), 'orders', { embeds: [{ relation: 'rfqs', columns: '*' }, { relation: 'customers', columns: '*' }] }));
    expect(orders).toHaveLength(2);
    for (const o of orders) expect(o).toMatchObject({ customer_id: null, customers: null, title: o.rfq_id === R.PART ? RFQ_NUMBER.PART : RFQ_NUMBER.FOREIGN, total_amount: 100, rfqs: { company_name: null, contact_email: null, customer_id: null } });
    const items = rowsOf(await client.select(P('partner'), 'order_items', { embeds: [{ relation: 'orders', columns: '*' }] }));
    expect(items).toHaveLength(2);
    expect(JSON.stringify([rfqs, orders, items])).not.toMatch(MARKS);
    expect(JSON.stringify([rfqs, orders, items])).not.toContain(C.FOREIGN);
  });

  it('cannot be tested with a filter', async () => {
    const { t, client } = world();
    seed(t);
    const found = async (p: PersonaName, table: string, f: FilterSpec): Promise<number> => rowsOf(await client.select(P(p), table, { columns: ['id'], where: [f] })).length;
    for (const [column, value] of Object.entries({ ...CUSTOMER, customer_id: C.FOREIGN })) {
      expect(await found('partner', 'rfqs', eq(column, value)), column).toBe(0);
      expect(await found('staff', 'rfqs', eq(column, value)), `${column} for staff`).toBe(2);
      expect(await found('partner', 'rfqs', { column, op: 'is', value: null }), `${column} is null`).toBe(2);
    }
    expect(await found('partner', 'rfqs', { column: 'title', op: 'like', value: '*Acme*' })).toBe(0);
    expect(await found('partner', 'rfqs', eq('title', RFQ_NUMBER.PART))).toBe(1);
    expect(await found('partner', 'orders', eq('customer_id', C.FOREIGN))).toBe(0);
    expect(await found('partner', 'orders', { column: 'title', op: 'like', value: '*Acme*' })).toBe(0);
    expect(await found('staff', 'orders', { column: 'title', op: 'like', value: '*Acme*' })).toBe(2);
  });

  it('does not show in the order of the rows', async () => {
    const { t, client } = world();
    seed(t);
    const order = async (p: PersonaName): Promise<unknown[]> => rowsOf(await client.select(P(p), 'rfqs', { columns: ['id'], order: [{ column: 'company_name' }, { column: 'id' }] })).map((r) => r.id);
    const byId = [R.PART, R.FOREIGN].sort();
    t.run('UPDATE rfqs SET company_name = ? WHERE id = ?', ['ZZZ', byId[0]]);
    expect(await order('staff')).toEqual([...byId].reverse());
    expect(await order('partner')).toEqual(byId);
  });

  it('is not in the answer to a write, and a partner cannot change it', async () => {
    const { t, client } = world();
    seed(t);
    const taken = await client.update(P('partner'), 'orders', { partner_id: IDS.PP_OWN, status: 'in_production' }, [eq('id', O.NEW)], { returning: '*' });
    expect(rowsOf(taken)).toMatchObject([{ id: O.NEW, partner_id: IDS.PP_OWN, status: 'in_production', customer_id: null }]);
    const embedded = await client.update(P('partner'), 'orders', { production_status: 'ready' }, [eq('id', O.PART)], { returning: ['id'], embeds: [{ relation: 'rfqs', columns: ['title', 'company_name'] }] });
    expect(rowsOf(embedded)).toEqual([{ id: O.PART, rfqs: { title: RFQ_NUMBER.PART, company_name: null } }]);
    expect(await client.update(P('partner'), 'orders', { customer_id: null }, [eq('id', O.PART)])).toMatchObject({ ok: false, status: 403, code: '42501' });
    expect(rowsOf(await client.update(P('partner'), 'rfqs', { company_name: 'x' }, [eq('id', R.PART)], { returning: '*' }))).toEqual([]);
    expect(t.run('SELECT DISTINCT customer_id FROM orders')).toEqual([{ customer_id: C.FOREIGN }]);
  });

  it('is not in the title of an order: its PO number, else the number of its request, else the number of its page', async () => {
    const { t, client } = world();
    seed(t);
    const order = async (values: Row): Promise<unknown> => {
      const id = newId();
      put(t, 'orders', { id, title: 'Brackets for Acme', partner_id: IDS.PP_OWN, status: 'in_production', ...values });
      const [row] = rowsOf(await client.select(P('partner'), 'orders', { columns: ['title'], where: [eq('id', id)] }));
      return String(row.title).replace(id.slice(0, 8).toUpperCase(), '<id>');
    };
    expect(await order({ po_number: 'PO-7', from_rfq_number: 'RFQ-7', rfq_id: R.PART })).toBe('PO-7');
    expect(await order({ po_number: '', from_rfq_number: 'RFQ-7', rfq_id: R.PART })).toBe('RFQ-7');
    expect(await order({ rfq_id: R.PART })).toBe(RFQ_NUMBER.PART);
    expect(await order({})).toBe('PO-<id>');
  });

  it('an order saved as the partner read it keeps the title staff see; a new title is stored', async () => {
    const { t, client } = world();
    seed(t);
    const title = (): unknown => t.run('SELECT title FROM orders WHERE id = ?', [O.PART])[0].title;
    const [read] = rowsOf(await client.select(P('partner'), 'orders', { columns: ['title', 'status'], where: [eq('id', O.PART)] }));
    const saved = await client.update(P('partner'), 'orders', { ...read, status: 'completed' }, [eq('id', O.PART)], { returning: ['title', 'status'] });
    expect(rowsOf(saved)).toEqual([{ title: RFQ_NUMBER.PART, status: 'completed' }]);
    expect(title()).toBe(`${RFQ_NUMBER.PART} - Acme Ltd`);
    expect(await client.update(P('partner'), 'orders', { title: 'Batch 2' }, [eq('id', O.PART)])).toMatchObject({ ok: true });
    expect(title()).toBe('Batch 2');
  });

  it('a partner still saves its production costs and reads them', async () => {
    const { t, client } = world();
    seed(t);
    const costs = { material_costs: 10, working_hours_costs: 20, total_production_costs: 30, vat_amount: 7.2, total_with_vat: 37.2 };
    expect(rowsOf(await client.update(P('partner'), 'orders', costs, [eq('id', O.PART)], { returning: Object.keys(costs) }))).toEqual([costs]);
    expect(rowsOf(await client.select(P('partner'), 'orders', { columns: Object.keys(costs), where: [eq('id', O.PART)] }))).toEqual([costs]);
  });
});

forEachVariant('who reads a request in full', (world) => {
  const read = async (w: ReturnType<typeof world>, p: PersonaName, id: string): Promise<Row> =>
    rowsOf(await w.client.select(P(p), 'rfqs', { columns: ['title', ...Object.keys(CUSTOMER)], where: [eq('id', id)] }))[0];

  it('staff, and a partner who is staff as well', async () => {
    const w = world();
    seed(w.t);
    const full = { ...CUSTOMER, title: `${RFQ_NUMBER.PART} - Acme Ltd` };
    for (const p of ['staff', 'admin', 'super_admin'] as const) expect(await read(w, p, R.PART), p).toEqual(full);
    put(w.t, 'user_roles', { id: newId(), user_id: IDS.U_PART, role: 'production_manager' });
    expect(await read(w, 'partner', R.PART)).toEqual(full);
  });

  it('a partner who is a customer too: its own requests, orders and files, not those of others', async () => {
    const w = world();
    const { t, client } = w;
    seed(t);
    const mine = newId();
    put(t, 'customers', { id: mine, user_id: IDS.U_PART, email: 'own-shop@example.test', company_name: 'Acme Ltd' });
    seedRfq(t, R.MINE, { ...CUSTOMER, title: 'mine', customer_id: mine, rfq_number: RFQ_NUMBER.MINE });
    put(t, 'orders', { id: O.MINE, title: 'Mine', customer_id: mine, rfq_id: R.MINE, status: 'in_production' });
    const file = newId();
    put(t, 'rfq_files', { id: file, rfq_id: R.MINE, file_name: 'order Acme.pdf', file_path: `${R.MINE}/x/order.pdf`, file_type: 'pdf', file_size: 1, sha256: HASH });

    expect(await read(w, 'partner', R.MINE)).toEqual({ ...CUSTOMER, title: 'mine' });
    expect(await read(w, 'partner', R.PART)).toMatchObject({ company_name: null, title: RFQ_NUMBER.PART });
    const orders = rowsOf(await client.select(P('partner'), 'orders', { columns: ['id', 'title', 'customer_id'], where: [{ column: 'id', op: 'in', value: [O.MINE, O.PART] }], order: [{ column: 'id' }] }));
    expect(orders).toEqual([{ id: O.MINE, title: 'Mine', customer_id: mine }, { id: O.PART, title: RFQ_NUMBER.PART, customer_id: null }]);
    expect(rowsOf(await client.select(P('partner'), 'rfq_files', { columns: ['id', 'sha256'] }))).toEqual([{ id: file, sha256: HASH }]);
    const sent = await client.insert(P('partner'), 'rfqs', { id: newId(), company_name: 'Acme Ltd', customer_id: mine }, { returning: ['company_name', 'customer_id'] });
    expect(rowsOf(sent)).toEqual([{ company_name: 'Acme Ltd', customer_id: mine }]);
  });

  it('a partner who administers a tenant: the requests of that tenant', async () => {
    const w = world();
    seed(w.t);
    put(w.t, 'user_tenant_roles', { id: newId(), user_id: IDS.U_PART, tenant_id: IDS.T_OTHER, role: 'tenant_admin' });
    seedRfq(w.t, R.TADM, { ...CUSTOMER, title: 'tenant', tenant_id: IDS.T_OTHER });
    expect(await read(w, 'partner', R.TADM)).toEqual({ ...CUSTOMER, title: 'tenant' });
    expect(await read(w, 'partner', R.PART)).toMatchObject({ company_name: null, contact_email: null });
  });

  it('a customer: its own request', async () => {
    const w = world();
    seed(w.t);
    seedRfq(w.t, R.MINE, { ...CUSTOMER, title: 'mine', customer_id: C.OWN });
    expect(await read(w, 'customer', R.MINE)).toEqual({ ...CUSTOMER, title: 'mine' });
  });
});

forEachVariant('the files of a partner\'s order', (world) => {
  it('are those of its parts; a purchase order is not listed, not even by name', async () => {
    const { t, client } = world();
    seed(t);
    const file = (name: string, part: string | null): void => {
      put(t, 'rfq_files', { id: newId(), rfq_id: R.PART, part_id: part, file_name: name, file_path: `${R.PART}/${name}`, file_type: '', file_size: 1, r2_key: `rfq/${R.PART}/${name}` });
    };
    file('bracket.dxf', fixedId(40, 1));
    file('Purchase order Acme.pdf', null);
    file('terms.docx', null);
    file('MODEL.STEP', null);
    file('model.stp', null);
    const names = async (p: PersonaName): Promise<unknown[]> => rowsOf(await client.select(P(p), 'rfq_files', { columns: ['file_name', 'r2_key'], order: [{ column: 'file_path' }] }))
      .map((f) => [f.file_name, f.r2_key]).sort();
    expect(await names('partner')).toEqual([['MODEL.STEP', null], ['bracket.dxf', null], ['model.stp', null]]);
    expect(await names('staff')).toHaveLength(5);
  });
});
