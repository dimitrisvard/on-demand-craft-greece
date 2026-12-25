// create_public_rfq, next_po_number, my_rfq_ids and the /rest/v1/rpc allow-list (PHASE7_SPEC.md §4.7.1, F7-11),
// through the engine on the node:sqlite stand-in for D1. Every value is synthetic (G7-6).

import { describe, expect, it } from 'vitest';
import { RPCS } from '../../../src/data/rpc/registry';
import { DataError } from '../../../src/data/types';
import { addUser, ANON, attempt, makeWorld, SERVICE, user, type World } from './harness';

const U1 = '10000000-0000-4000-8000-000000000001';
const U2 = '10000000-0000-4000-8000-000000000002';
const U3 = '10000000-0000-4000-8000-000000000003';
const U4 = '10000000-0000-4000-8000-000000000004';
const U5 = '10000000-0000-4000-8000-000000000005';
const C1 = 'c1000000-0000-4000-8000-000000000001';
const C_UNLINKED = 'c1000000-0000-4000-8000-000000000003';
const C_OTHER = 'c1000000-0000-4000-8000-000000000005';

const PAYLOAD = {
  company_name: 'Example Parts GmbH', vat_id: 'DE000000000', address: 'Street 1', city: 'Town', zip_code: '12345', country: 'DE',
  contact_first_name: 'Ada', contact_last_name: 'Example', contact_position: 'Buyer', contact_phone: '+49 000', mobile: '+49 001',
  description: 'Two brackets',
  parts: [{ name: 'Bracket', quantity: 2, rfq_id: 'ignored', product_name: 'ignored' }, { name: 'Cover', material: 'S235' }],
};

async function world(): Promise<World> {
  const w = makeWorld();
  addUser(w, U1, 'u1@example.test', ['customer']);
  addUser(w, U2, 'u2@example.test', ['customer']);
  addUser(w, U3, 'u3@example.test', ['customer']);
  addUser(w, U4, 'u4@example.test', ['customer']);
  addUser(w, U5, 'u5@example.test', ['customer']);
  await w.insert('customers', [
    { id: C1, email: 'u1@example.test', company_name: 'Own Row', user_id: U1, status: 'active' },
    { id: C_UNLINKED, email: 'u3@example.test', company_name: 'Unlinked Row', status: 'lead' },
    { id: C_OTHER, email: 'u4@example.test', company_name: 'Other Account Row', user_id: U5, status: 'active' },
  ]);
  return w;
}

type RfqResult = Array<{ id: string; rfq_number: string; customer_id: string | null }>;

/** The answer to an anonymous caller names no customer (roadmap WP 2.1); the tests read it from the stored row. */
const asAnon = async (w: World, payload: unknown): Promise<RfqResult> => {
  const rows = (await w.rpc('create_public_rfq', { p_payload: payload }, w.ctx(ANON), 'rest')) as Array<{ id: string; rfq_number: string }>;
  return rows.map((r) => {
    expect(Object.keys(r)).toEqual(['id', 'rfq_number']);
    return { ...r, customer_id: w.rows('rfqs', '"id" = ?', r.id)[0].customer_id as string | null };
  });
};
const asUser = (w: World, uid: string, email: string, payload: unknown) =>
  w.rpc('create_public_rfq', { p_payload: payload }, w.ctx(user(uid, email)), 'rest') as Promise<RfqResult>;

describe('create_public_rfq: the RFQ row', () => {
  it('numbers, titles and stores the RFQ as the quote form expects', async () => {
    const w = await world();
    const [r] = await asAnon(w, { ...PAYLOAD, contact_email: 'new.buyer@example.test' });
    expect(r.rfq_number).toBe('RFQ-06122026-1');
    const row = w.rows('rfqs', '"id" = ?', r.id)[0];
    expect(row).toMatchObject({
      title: 'RFQ-06122026-1 - Example Parts GmbH', company_name: 'Example Parts GmbH', vat_id: 'DE000000000', address: 'Street 1',
      city: 'Town', zip_code: '12345', country: 'DE', contact_first_name: 'Ada', contact_last_name: 'Example', contact_position: 'Buyer',
      contact_email: 'new.buyer@example.test', contact_phone: '+49 000', mobile: '+49 001', status: 'draft', currency: 'EUR', version: 1,
      description: 'Two brackets', rfq_number: 'RFQ-06122026-1', source: 'web', inbound_email_id: null, customer_id: r.customer_id,
      due_date: '2026-12-13T10:00:00+00:00', created_at: '2026-12-06T10:00:00+00:00',
    });
    expect(row.parts_details).toEqual([
      { name: 'Bracket', quantity: 2, rfq_id: r.id, product_name: 'Part 1 RFQ-06122026-1-1' },
      { name: 'Cover', material: 'S235', rfq_id: r.id, product_name: 'Part 2 RFQ-06122026-1-2' },
    ]);
  });

  it('keeps the delivery choices, the consent and the internal reference with the request', async () => {
    const w = await world();
    const [r] = await asAnon(w, {
      ...PAYLOAD, contact_email: 'speed.buyer@example.test', delivery_speed: 'express', max_delivery_date: '2027-01-15',
      latest_offer_date: '2026-12-20', terms_accepted: true, internal_request_number: 'PO-77',
    });
    const row = w.rows('rfqs', '"id" = ?', r.id)[0];
    expect(row).toMatchObject({
      delivery_speed: 'express', max_delivery_date: '2027-01-15', latest_offer_date: '2026-12-20', terms_accepted: true,
      internal_request_number: 'PO-77',
    });
    const [plain] = await asAnon(w, PAYLOAD);
    expect(w.rows('rfqs', '"id" = ?', plain.id)[0]).toMatchObject({ delivery_speed: null, terms_accepted: null });
  });

  it('numbers RFQ- and ORD- separately per UTC day, by the largest numeric suffix', async () => {
    const w = await world();
    w.exec(`INSERT INTO "rfqs" ("id", "company_name", "rfq_number") VALUES
      ('a1000000-0000-4000-8000-000000000001', 'X', 'RFQ-06122026-9'),
      ('a1000000-0000-4000-8000-000000000002', 'X', 'RFQ-06122026-10'),
      ('a1000000-0000-4000-8000-000000000003', 'X', 'RFQ-06122026-12x'),
      ('a1000000-0000-4000-8000-000000000004', 'X', 'RFQ-05122026-40'),
      ('a1000000-0000-4000-8000-000000000005', 'X', 'ORD-06122026-2')`);
    expect((await asAnon(w, PAYLOAD))[0].rfq_number).toBe('RFQ-06122026-11');
    expect((await asAnon(w, { ...PAYLOAD, is_order: true }))[0].rfq_number).toBe('ORD-06122026-3');
    const order = w.rows('rfqs', '"rfq_number" = ?', 'ORD-06122026-3')[0];
    expect(order.status).toBe('approved');
    // 23:59 UTC on the 6th still numbers the 6th; 00:00 UTC on the 7th starts at 1.
    w.now = new Date('2026-12-06T23:59:59.000Z');
    expect((await asAnon(w, PAYLOAD))[0].rfq_number).toBe('RFQ-06122026-12');
    w.now = new Date('2026-12-07T00:00:00.000Z');
    expect((await asAnon(w, PAYLOAD))[0].rfq_number).toBe('RFQ-07122026-1');
  });

  it('never gives a new RFQ a number another RFQ carries: a suffix longer than 18 digits does not count, and a taken candidate is stepped past', async () => {
    const w = await world();
    // A number written by staff with a suffix too long for a 64-bit count is not the day's largest suffix.
    w.exec(`INSERT INTO "rfqs" ("id", "company_name", "rfq_number") VALUES
      ('a2000000-0000-4000-8000-000000000001', 'X', 'RFQ-06122026-99999999999999999999')`);
    const first = (await asAnon(w, PAYLOAD))[0].rfq_number;
    const second = (await asAnon(w, PAYLOAD))[0].rfq_number;
    expect([first, second]).toEqual(['RFQ-06122026-1', 'RFQ-06122026-2']);

    // The largest counted suffix is 18 nines; its successor (19 digits) and the next one are carried already.
    w.exec(`INSERT INTO "rfqs" ("id", "company_name", "rfq_number") VALUES
      ('a2000000-0000-4000-8000-000000000002', 'X', 'ORD-06122026-999999999999999999'),
      ('a2000000-0000-4000-8000-000000000003', 'X', 'ORD-06122026-1000000000000000000'),
      ('a2000000-0000-4000-8000-000000000004', 'X', 'ORD-06122026-1000000000000000001')`);
    expect((await asAnon(w, { ...PAYLOAD, is_order: true }))[0].rfq_number).toBe('ORD-06122026-1000000000000000002');
    const counts = w.rows('rfqs').reduce<Record<string, number>>((m, r) => ({ ...m, [String(r.rfq_number)]: (m[String(r.rfq_number)] ?? 0) + 1 }), {});
    expect(Object.values(counts).every((n) => n === 1)).toBe(true);
  });

  it('a number staff set for the day stays that RFQ\'s alone: the next web RFQ continues after it', async () => {
    const w = await world();
    w.exec(`INSERT INTO "rfqs" ("id", "company_name", "rfq_number") VALUES
      ('a3000000-0000-4000-8000-000000000001', 'X', 'RFQ-06122026-1'),
      ('a3000000-0000-4000-8000-000000000002', 'X', 'RFQ-06122026-0005'),
      ('a3000000-0000-4000-8000-000000000003', 'X', 'rfq-06122026-6')`);
    // '0005' counts as 5; a number in another letter case is not the day's number and not taken (exact match).
    expect((await asAnon(w, PAYLOAD))[0].rfq_number).toBe('RFQ-06122026-6');
    expect((await asAnon(w, PAYLOAD))[0].rfq_number).toBe('RFQ-06122026-7');
  });

  it('gives concurrent calls of one day distinct numbers', async () => {
    const w = await world();
    const all = await Promise.all([1, 2, 3, 4, 5].map(() => asAnon(w, PAYLOAD)));
    expect(all.map((r) => r[0].rfq_number).sort()).toEqual(['RFQ-06122026-1', 'RFQ-06122026-2', 'RFQ-06122026-3', 'RFQ-06122026-4', 'RFQ-06122026-5']);
  });

  it('takes a given due date (also a date alone) and refuses one that is not a time', async () => {
    const w = await world();
    const [a] = await asAnon(w, { ...PAYLOAD, due_date: '2026-12-20' });
    expect(w.rows('rfqs', '"id" = ?', a.id)[0].due_date).toBe('2026-12-20T00:00:00+00:00');
    const [b] = await asAnon(w, { ...PAYLOAD, due_date: '2026-12-20T12:30:00.500+02:00' });
    expect(w.rows('rfqs', '"id" = ?', b.id)[0].due_date).toBe('2026-12-20T10:30:00.5+00:00');
    expect(await attempt(() => asAnon(w, { ...PAYLOAD, due_date: 'soon' }))).toEqual({
      error: { code: '22007', message: 'invalid input syntax for type timestamp with time zone: "soon"' },
    });
  });

  it('refuses a payload without a company, with too many parts, too large, or with parts that are not objects; nothing is written', async () => {
    const w = await world();
    const before = w.rows('rfqs').length + w.rows('customers').length;
    // Rebuild Phase 5: without a company, a contact name or e-mail stands in; with none of the three it still fails.
    expect(await attempt(() => asAnon(w, { contact_phone: '+30 000' }))).toEqual({ error: { code: 'P0001', message: 'company_name is required' } });
    expect(await attempt(() => asAnon(w, { company_name: '' }))).toEqual({ error: { code: 'P0001', message: 'company_name is required' } });
    expect(await attempt(() => asAnon(w, { contact_first_name: ' ', contact_last_name: '', contact_email: '' }))).toEqual({ error: { code: 'P0001', message: 'company_name is required' } });
    expect(await attempt(() => asAnon(w, { ...PAYLOAD, parts: Array.from({ length: 51 }, () => ({ name: 'x' })) })))
      .toEqual({ error: { code: 'P0001', message: 'at most 50 parts are accepted' } });
    expect(await attempt(() => asAnon(w, { ...PAYLOAD, description: 'x'.repeat(256 * 1024) })))
      .toEqual({ error: { code: 'P0001', message: 'payload is too large' } });
    expect(await attempt(() => asAnon(w, { ...PAYLOAD, parts: { a: 1 } }))).toEqual({ error: { code: '22023', message: 'cannot extract elements from an object' } });
    expect(await attempt(() => asAnon(w, { ...PAYLOAD, parts: ['x'] }))).toEqual({ error: { code: '22023', message: 'cannot delete from scalar' } });
    expect(await attempt(() => asAnon(w, { ...PAYLOAD, is_order: 'maybe' }))).toEqual({ error: { code: '22P02', message: 'invalid input syntax for type boolean: "maybe"' } });
    expect(w.rows('rfqs').length + w.rows('customers').length).toBe(before);
    expect((await asAnon(w, { ...PAYLOAD, parts: Array.from({ length: 50 }, () => ({ name: 'x' })) }))[0].rfq_number).toBe('RFQ-06122026-1');
  });
});

describe('create_public_rfq: the customer (F7-11)', () => {
  it('a signed-in caller with its own row uses that row; nothing else is written', async () => {
    const w = await world();
    const customers = w.rows('customers');
    const [r] = await asUser(w, U1, 'u1@example.test', { ...PAYLOAD, contact_email: 'someone.else@example.test' });
    expect(r.customer_id).toBe(C1);
    expect(w.rows('customers')).toEqual(customers);
  });

  it('a signed-in caller without a row and with a free address gets a new linked row with its account address', async () => {
    const w = await world();
    const [r] = await asUser(w, U2, 'u2@example.test', { ...PAYLOAD, contact_email: 'other@example.test' });
    const row = w.rows('customers', '"id" = ?', r.customer_id as string)[0];
    expect(row).toMatchObject({
      user_id: U2, email: 'u2@example.test', first_name: 'Ada', last_name: 'Example', contact_name: 'Ada Example',
      company_name: 'Example Parts GmbH', phone: '+49 000', mobile: '+49 001', vat_tax_id: 'DE000000000', address: 'Street 1',
      city: 'Town', zip_code: '12345', country: 'DE', status: 'active', created_at: '2026-12-06T10:00:00+00:00',
    });
    // A second quote uses the row now linked to the account.
    expect((await asUser(w, U2, 'u2@example.test', PAYLOAD))[0].customer_id).toBe(r.customer_id);
    expect(w.rows('customers', '"user_id" = ?', U2)).toHaveLength(1);
  });

  it('a signed-in caller whose address belongs to an unlinked row gets no customer; the row is not linked', async () => {
    const w = await world();
    const [r] = await asUser(w, U3, 'u3@example.test', { ...PAYLOAD, contact_email: 'u3@example.test' });
    expect(r.customer_id).toBeNull();
    expect(w.rows('customers', '"id" = ?', C_UNLINKED)[0].user_id).toBeNull();
    expect(w.rows('rfqs', '"id" = ?', r.id)[0].contact_email).toBe('u3@example.test');
  });

  it("a signed-in caller whose address belongs to another account's row gets no customer", async () => {
    const w = await world();
    const customers = w.rows('customers');
    const [r] = await asUser(w, U4, 'u4@example.test', PAYLOAD);
    expect(r.customer_id).toBeNull();
    expect(w.rows('customers')).toEqual(customers);
  });

  it('an anonymous caller is attached to the unlinked row of its address (any letter case)', async () => {
    const w = await world();
    const customers = w.rows('customers');
    const [r] = await asAnon(w, { ...PAYLOAD, contact_email: 'U3@Example.TEST' });
    expect(r.customer_id).toBe(C_UNLINKED);
    expect(w.rows('customers')).toEqual(customers);
  });

  it("an anonymous caller with the address of an account's row gets no customer and the account's rows stay unchanged", async () => {
    const w = await world();
    const customers = w.rows('customers');
    const [r] = await asAnon(w, { ...PAYLOAD, contact_email: 'u1@example.test' });
    expect(r.customer_id).toBeNull();
    expect(w.rows('customers')).toEqual(customers);
    expect(w.rows('rfqs', '"customer_id" = ?', C1)).toHaveLength(0);
  });

  it('the answer is the same for a new address, a known one and one with an account, apart from id and number', async () => {
    const answers: string[] = [];
    for (const email of ['fresh@example.test', 'u3@example.test', 'u1@example.test']) {
      const w = await world();
      const [r] = (await w.rpc('create_public_rfq', { p_payload: { ...PAYLOAD, contact_email: email } }, w.ctx(ANON), 'rest')) as Array<Record<string, string>>;
      answers.push(JSON.stringify([r]).replace(r.id, '<id>').replace(r.rfq_number, '<number>'));
    }
    expect(answers).toEqual(Array(3).fill('[{"id":"<id>","rfq_number":"<number>"}]'));
  });

  it('an anonymous caller with a new address gets a new unlinked row; without an address no customer', async () => {
    const w = await world();
    const [r] = await asAnon(w, { ...PAYLOAD, contact_email: 'fresh@example.test' });
    expect(w.rows('customers', '"id" = ?', r.customer_id as string)[0]).toMatchObject({ user_id: null, email: 'fresh@example.test', status: 'active' });
    const [none] = await asAnon(w, PAYLOAD);
    expect(none.customer_id).toBeNull();
    const [blank] = await asAnon(w, { ...PAYLOAD, contact_email: '' });
    expect(blank.customer_id).toBeNull();
  });

  it('contact_name of a new row follows the names (trimmed join; NULL when both are missing)', async () => {
    const w = await world();
    const [a] = await asAnon(w, { company_name: 'A', contact_email: 'one@example.test', contact_first_name: 'Ada' });
    expect(w.rows('customers', '"id" = ?', a.customer_id as string)[0]).toMatchObject({ first_name: 'Ada', last_name: null, contact_name: 'Ada' });
    const [b] = await asAnon(w, { company_name: 'B', contact_email: 'two@example.test' });
    expect(w.rows('customers', '"id" = ?', b.customer_id as string)[0].contact_name).toBeNull();
  });
});

describe('create_email_rfq: the customer of an e-mailed RFQ', () => {
  type EmailRfqResult = Array<{ rfq_id: string; rfq_number: string; customer_id: string | null }>;
  let mails = 0;

  /** An inbound e-mail from `from`, and the RFQ the intake creates for it with that address as the contact. */
  async function mailedRfq(w: World, from: string): Promise<{ emailId: string; rfq: EmailRfqResult[number] }> {
    mails += 1;
    const emailId = `e1000000-0000-4000-8000-${String(mails).padStart(12, '0')}`;
    await w.insert('inbound_emails', {
      id: emailId, message_id: `<m${mails}@example.test>`, message_id_sha256: String(mails).padStart(64, '0'), mailbox: 'rfq',
      from_email: from, received_at: '2026-12-06T09:00:00+00:00',
    });
    const result = await w.rpc('create_email_rfq', { p_inbound_email_id: emailId, p_source: 'email', p_payload: { ...PAYLOAD, contact_email: from } }) as EmailRfqResult;
    expect(result).toHaveLength(1);
    return { emailId, rfq: result[0] };
  }

  it('a row linked to an account with another address never receives an e-mailed RFQ from its address; no row is created', async () => {
    const w = await world();
    const customers = w.rows('customers');
    for (const from of ['u4@example.test', 'U4@Example.TEST']) {
      const { emailId, rfq } = await mailedRfq(w, from);
      expect(rfq.customer_id, from).toBeNull();
      expect(w.rows('rfqs', '"id" = ?', rfq.rfq_id)[0]).toMatchObject({ customer_id: null, contact_email: from, source: 'email', inbound_email_id: emailId });
      expect(w.rows('inbound_emails', '"id" = ?', emailId)[0]).toMatchObject({ rfq_id: rfq.rfq_id, customer_id: null, status: 'rfq_created' });
    }
    expect(w.rows('rfqs', '"customer_id" = ?', C_OTHER)).toHaveLength(0);
    expect(w.rows('customers')).toEqual(customers);
  });

  it('an unlinked row of the address receives it, in any letter case; nothing is linked', async () => {
    const w = await world();
    const customers = w.rows('customers');
    const { emailId, rfq } = await mailedRfq(w, 'U3@Example.TEST');
    expect(rfq.customer_id).toBe(C_UNLINKED);
    expect(w.rows('inbound_emails', '"id" = ?', emailId)[0].customer_id).toBe(C_UNLINKED);
    expect(w.rows('customers')).toEqual(customers);
  });

  it('a row linked to the account of that same address receives it, the addresses compared in any letter case', async () => {
    const w = await world();
    expect((await mailedRfq(w, 'u1@example.test')).rfq.customer_id).toBe(C1);
    const U6 = '10000000-0000-4000-8000-000000000006';
    const C6 = 'c1000000-0000-4000-8000-000000000006';
    addUser(w, U6, 'Mixed.Case@Example.test', ['customer']);
    await w.insert('customers', { id: C6, email: 'mixed.case@example.test', company_name: 'Mixed Case Row', user_id: U6, status: 'active' });
    const customers = w.rows('customers');
    expect((await mailedRfq(w, 'MIXED.case@example.TEST')).rfq.customer_id).toBe(C6);
    expect(w.rows('customers')).toEqual(customers);
  });

  it('a new address gets a new unlinked row, which the next mail from that address reuses', async () => {
    const w = await world();
    const { rfq } = await mailedRfq(w, 'mailed.buyer@example.test');
    expect(w.rows('customers', '"id" = ?', rfq.customer_id as string)[0]).toMatchObject({ user_id: null, email: 'mailed.buyer@example.test', status: 'active' });
    expect((await mailedRfq(w, 'Mailed.Buyer@example.test')).rfq.customer_id).toBe(rfq.customer_id);
  });
});

describe('next_po_number and my_rfq_ids', () => {
  it('next_po_number: PO-<DDMMYYYY>-<1 + the largest n of today>, nothing reserved', async () => {
    const w = await world();
    const ctx = w.ctx(user(U1, 'u1@example.test'));
    expect(await w.rpc('next_po_number', {}, ctx, 'rest')).toBe('PO-06122026-1');
    expect(await w.rpc('next_po_number', {}, ctx, 'rest')).toBe('PO-06122026-1');
    await w.insert('orders', [
      { title: 'o', po_number: 'PO-06122026-3' }, { title: 'o', po_number: 'PO-06122026-21' }, { title: 'o', po_number: 'PO-05122026-50' },
      { title: 'o', po_number: 'PO-06122026-x' },
    ]);
    expect(await w.rpc('next_po_number', {}, ctx, 'rest')).toBe('PO-06122026-22');
  });

  it("my_rfq_ids: the ids of the RFQs of the caller's customers rows", async () => {
    const w = await world();
    const mine = (await asUser(w, U1, 'u1@example.test', PAYLOAD))[0].id;
    await asAnon(w, { ...PAYLOAD, contact_email: 'u3@example.test' });
    const ids = await w.rpc('my_rfq_ids', {}, w.ctx(user(U1, 'u1@example.test'), { customerIds: [C1] }), 'rest');
    expect(ids).toEqual([mine]);
    expect(await w.rpc('my_rfq_ids', {}, w.ctx(user(U2, 'u2@example.test')), 'rest')).toEqual([]);
  });
});

describe('the /rest/v1/rpc allow-list (§4.7.1)', () => {
  const ALLOWED: Record<string, readonly string[]> = {
    create_public_rfq: ['anon', 'signed_in'], next_po_number: ['signed_in'], my_rfq_ids: ['signed_in'],
    // Rebuild Phase 1 (deliberate): quote acceptance and staff order creation are RPCs.
    quote_accept: ['signed_in'], order_create_from_rfq: ['signed_in'],
    // Rebuild Phase 5 (deliberate): the portal declines a quote and reads the e-mailed offer's dates through RPCs.
    quote_decline: ['signed_in'], my_quote_offer: ['signed_in'],
    // Roadmap WP 9.4 (deliberate): the customer makes and ends the read-only link to his quote; reading it is the server's.
    quote_share_state: ['signed_in'], quote_share_create: ['signed_in'], quote_share_revoke: ['signed_in'],
  };

  it('registers every live and agent-layer function the spec ports, and no dropped one', () => {
    expect(Object.keys(RPCS).sort()).toEqual([
      'addin_handover_begin', 'addin_handover_cleanup', 'addin_handover_open', 'agent_costs_since', 'agent_retention_purge', 'agent_run_begin', 'agent_run_claim_approval', 'agent_staff_for_email', 'chat_cleanup', 'chat_turn_begin', 'complete_nesting_session',
      'create_email_rfq', 'create_order_from_quote', 'create_public_rfq', 'create_reorder_rfq', 'design_office_apply', 'design_office_cleanup', 'design_office_connect', 'design_office_quote', 'drawing_check_begin', 'drawing_check_cleanup', 'drawing_check_mail_begin', 'enqueue_next_article', 'feature_flags_kv_key',
      'feature_flags_kv_value', 'feature_flags_mark_synced', 'feature_flags_seed_from_kv', 'feature_flags_sync_batch',
      'get_next_queue_job', 'get_stock_summary', 'mark_queue_job_completed', 'mark_queue_job_failed', 'my_quote_offer', 'my_rfq_ids',
      'next_po_number', 'order_create_from_rfq', 'part_files_unhashed', 'phone_call_begin', 'phone_cleanup', 'phone_link_claim', 'phone_web_claim', 'phone_web_grant', 'purchase_cleanup', 'quote_accept', 'quote_decline', 'quote_share_create', 'quote_share_open', 'quote_share_revoke', 'quote_share_state', 'select_stock_for_session', 'stock_commit', 'stock_hold', 'stock_release', 'supplier_apply', 'supplier_cleanup', 'supplier_make_partner',
    ]);
    for (const [name, spec] of Object.entries(RPCS)) {
      expect(spec.name).toBe(name);
      expect([...spec.callers], name).toEqual([...(ALLOWED[name] ?? [])]);
    }
  });

  it('a service-only function answers 401 to anon and 403 to a signed-in caller through /rest/v1/rpc', async () => {
    const w = await world();
    expect(await attempt(() => w.rpc('get_stock_summary', {}, w.ctx(ANON), 'rest')))
      .toEqual({ error: { code: '42501', message: 'permission denied for function get_stock_summary' } });
    const denied = await attempt(() => w.rpc('complete_nesting_session', { p_session_id: C1 }, w.ctx(user(U1, 'u1@example.test')), 'rest'));
    expect(denied).toEqual({ error: { code: '42501', message: 'permission denied for function complete_nesting_session' } });
    expect(await attempt(() => w.rpc('next_po_number', {}, w.ctx(ANON), 'rest')))
      .toEqual({ error: { code: '42501', message: 'permission denied for function next_po_number' } });
    const status = async (fn: () => Promise<unknown>): Promise<number | null> => {
      try {
        await fn();
        return null;
      } catch (e) {
        return e instanceof DataError ? e.status : null;
      }
    };
    expect(await status(() => w.rpc('get_stock_summary', {}, w.ctx(ANON), 'rest'))).toBe(401);
    expect(await status(() => w.rpc('get_stock_summary', {}, w.ctx(user(U1, 'u1@example.test')), 'rest'))).toBe(403);
    // Server code calls every function in-process (via 'server'), whatever the principal.
    expect(await w.rpc('get_stock_summary', {}, w.ctx(ANON), 'server')).toEqual([]);
    // The service principal (in-process) reaches every function.
    expect(await w.rpc('get_stock_summary', {}, w.ctx(SERVICE), 'rest')).toEqual([]);
  });

  it('unknown names and arguments answer PGRST202', async () => {
    const w = await world();
    expect(await attempt(() => w.rpc('increment_keyword_match_count', {}, w.ctx(ANON), 'rest'))).toMatchObject({ error: { code: 'PGRST202' } });
    expect(await attempt(() => w.rpc('create_public_rfq', { p_payload: PAYLOAD, extra: 1 }, w.ctx(ANON), 'rest'))).toMatchObject({ error: { code: 'PGRST202' } });
    expect(await attempt(() => w.rpc('create_public_rfq', {}, w.ctx(ANON), 'rest'))).toMatchObject({ error: { code: 'PGRST202' } });
  });
});

describe('create_public_rfq: company is optional for the quote form (rebuild Phase 5)', () => {
  it('uses the contact name, then the e-mail address, as company and title when no company is given', async () => {
    const w = await world();
    const { company_name: _drop, ...noCompany } = PAYLOAD;
    const [a] = await asAnon(w, { ...noCompany, company_name: '', contact_email: 'ada@example.test' });
    expect(w.rows('rfqs', '"id" = ?', a.id)[0]).toMatchObject({ company_name: 'Ada Example', title: `${a.rfq_number} - Ada Example`, contact_email: 'ada@example.test' });
    const [b] = await asAnon(w, { contact_email: 'only.mail@example.test', parts: [] });
    expect(w.rows('rfqs', '"id" = ?', b.id)[0]).toMatchObject({ company_name: 'only.mail@example.test', title: `${b.rfq_number} - only.mail@example.test` });
    const [c] = await asAnon(w, { ...PAYLOAD, contact_email: 'with.company@example.test' });
    expect(w.rows('rfqs', '"id" = ?', c.id)[0].company_name).toBe('Example Parts GmbH');
  });
});
