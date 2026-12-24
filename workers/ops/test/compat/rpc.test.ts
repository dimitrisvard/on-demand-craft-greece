// Conformance with the real client, RPC group (PHASE7_SPEC.md §5.4, §4.7.1, F7-11, F7-12): create_public_rfq for the
// anonymous and the signed-in caller (every customer branch: a customer row is used, created unlinked or linked, or
// left out; the quote RPC never links or changes an existing row), numbering per UTC day, part names, concurrent
// calls, the anonymous rate limit (429 with nothing written), next_po_number, my_rfq_ids, a service-only function
// refused to the anonymous caller, and the public quote flow with 20 file references and a direct order.

import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PUBLIC_ANON_KEY } from '../../../shared/src/data/constants';
import { createClient } from '@supabase/supabase-js';
import { publicQuote, seedRows } from './chain';
import { BASE, createWorld, memoryStorage, type World } from './world';

let world: World;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world = await createWorld();
});

afterEach(() => {
  world.close();
  vi.restoreAllMocks();
});

/** An anonymous client whose requests come from `ip` (CF-Connecting-IP, as the site forwards it). */
function anonFrom(ip: string): SupabaseClient {
  const fetchFrom = ((input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    headers.set('cf-connecting-ip', ip);
    return world.fetch(input, { ...init, headers });
  }) as typeof fetch;
  return createClient(BASE, PUBLIC_ANON_KEY, { auth: { persistSession: false, storage: memoryStorage(), autoRefreshToken: false }, global: { fetch: fetchFrom } });
}

function utcDay(d = new Date()): string {
  return `${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCMonth() + 1).padStart(2, '0')}${d.getUTCFullYear()}`;
}

async function customerRows(): Promise<Array<Record<string, unknown>>> {
  return world.rows('customers');
}

/** An anonymous answer names no customer (roadmap WP 2.1): the stored one. */
async function storedCustomer(rfq: { id: string; customer_id?: string | null }): Promise<unknown> {
  expect(rfq).not.toHaveProperty('customer_id');
  return (await world.rows('rfqs')).find((r) => r.id === rfq.id)?.customer_id;
}

describe('create_public_rfq: the customer of the RFQ (F7-11)', () => {
  it('signed in with its own row: that row; the row is not changed', async () => {
    const before = (await customerRows()).find((r) => r.id === world.customerId);
    const rfq = await publicQuote(await world.client('customer'), { isOrder: false, email: 'someone-else@example.test' });
    expect(rfq.customer_id).toBe(world.customerId);
    expect((await customerRows()).find((r) => r.id === world.customerId)).toEqual(before);
  });

  it('signed in without a row and a free e-mail: a new row linked to the account', async () => {
    const rfq = await publicQuote(await world.client('staff'), { isOrder: false });
    const row = (await customerRows()).find((r) => r.id === rfq.customer_id);
    expect(row).toMatchObject({ user_id: world.accounts.staff.uid, email: world.accounts.staff.email });
  });

  it("signed in whose e-mail is on an unlinked row or on another account's row: no customer, nothing linked", async () => {
    await seedRows(world, { customers: [{ email: world.accounts.staff.email, company_name: 'Unlinked', user_id: null }] });
    const rfq = await publicQuote(await world.client('staff'), { isOrder: false });
    expect(rfq.customer_id).toBeNull();
    expect((await customerRows()).filter((r) => r.email === world.accounts.staff.email).map((r) => r.user_id)).toEqual([null]);

    await seedRows(world, { customers: [{ email: world.accounts.admin.email, company_name: 'Other account', user_id: world.accounts.partner.uid }] });
    const other = await publicQuote(await world.client('admin'), { isOrder: false });
    expect(other.customer_id).toBeNull();
  });

  it('anonymous with the e-mail of an unlinked row: attached to that row', async () => {
    const id = crypto.randomUUID();
    await seedRows(world, { customers: [{ id, email: 'walk-in@example.test', company_name: 'Walk-in', user_id: null }] });
    const rfq = await publicQuote(await world.client('anon'), { isOrder: false, email: 'Walk-In@Example.test' });
    expect(await storedCustomer(rfq)).toBe(id);
  });

  it("anonymous with the e-mail of an account's row: no customer, and the account's rows unchanged", async () => {
    const before = await customerRows();
    const rfq = await publicQuote(await world.client('anon'), { isOrder: false, email: world.accounts.customer.email });
    expect(await storedCustomer(rfq)).toBeNull();
    expect(await customerRows()).toEqual(before);
  });

  it('anonymous with a new e-mail: a new unlinked row; without an e-mail: no customer', async () => {
    const rfq = await publicQuote(await world.client('anon'), { isOrder: false, email: 'first-time@example.test' });
    const customer = await storedCustomer(rfq);
    expect((await customerRows()).find((r) => r.id === customer)).toMatchObject({ email: 'first-time@example.test', user_id: null });
    const { data, error } = await (await world.client('anon')).rpc('create_public_rfq', { p_payload: { company_name: 'No Mail Ltd', parts: [] } });
    expect(error).toBeNull();
    expect(await storedCustomer((data as Array<{ id: string }>)[0])).toBeNull();
  });
});

describe('create_public_rfq: numbers, parts and limits', () => {
  it('RFQ- and ORD- numbers per UTC day count up; part names carry the number', async () => {
    const sb = await world.client('anon');
    const a = await publicQuote(sb, { isOrder: false });
    const b = await publicQuote(sb, { isOrder: false });
    const o = await publicQuote(sb, { isOrder: true });
    expect([a.rfq_number, b.rfq_number, o.rfq_number]).toEqual([`RFQ-${utcDay()}-1`, `RFQ-${utcDay()}-2`, `ORD-${utcDay()}-1`]);
    const stored = (await world.rows('rfqs')).find((r) => r.id === b.id)!;
    expect(stored).toMatchObject({ status: 'draft', currency: 'EUR', title: `${b.rfq_number} - Compat Quote GmbH` });
    expect((stored.parts_details as Array<Record<string, unknown>>)[0]).toMatchObject({ product_name: `Part 1 ${b.rfq_number}-1`, rfq_id: b.id });
    expect((await world.rows('rfqs')).find((r) => r.id === o.id)).toMatchObject({ status: 'approved' });
  });

  it('concurrent calls on one day get distinct numbers', async () => {
    const sb = await world.client('anon');
    const all = await Promise.all(Array.from({ length: 6 }, () => publicQuote(sb, { isOrder: false })));
    expect(new Set(all.map((r) => r.rfq_number)).size).toBe(6);
  });

  it('the eleventh anonymous call within the window from one IP: 429 PGRST429, nothing written', async () => {
    world.limits.DATA_RATE_LIMIT_PUBLIC = 10;
    const sb = anonFrom('203.0.113.7');
    for (let i = 0; i < 10; i++) await publicQuote(sb, { isOrder: false });
    const before = (await world.rows('rfqs')).length;
    const { data, error, status } = await sb.rpc('create_public_rfq', { p_payload: { company_name: 'Eleventh', parts: [] } });
    expect([status, data, error]).toEqual([429, null, expect.objectContaining({ code: 'PGRST429', message: 'Too many requests' })]);
    expect((await world.rows('rfqs')).length).toBe(before);
    // Another IP and a signed-in caller are not counted against it.
    await publicQuote(anonFrom('203.0.113.8'), { isOrder: false });
    await publicQuote(await world.client('customer'), { isOrder: false });
  });
});

describe('the other callable functions', () => {
  it('next_po_number for a signed-in caller; 401 for the anonymous one', async () => {
    const { data, error } = await (await world.client('customer')).rpc('next_po_number');
    expect(error).toBeNull();
    expect(data).toBe(`PO-${utcDay()}-1`);
    const anon = await (await world.client('anon')).rpc('next_po_number');
    expect([anon.status, anon.error?.code]).toEqual([401, '42501']);
  });

  it("my_rfq_ids: the ids of the caller's own RFQs only", async () => {
    const mine = crypto.randomUUID();
    await seedRows(world, { rfqs: [{ id: mine, customer_id: world.customerId, title: 'mine' }, { title: 'not mine' }] });
    const { data, error } = await (await world.client('customer')).rpc('my_rfq_ids');
    expect(error).toBeNull();
    expect(data).toEqual([mine]);
  });

  it('a service-only function: 401 for the anonymous caller, 403 for a signed-in one, 404 for an unknown name', async () => {
    const anon = await (await world.client('anon')).rpc('get_stock_summary', {});
    expect([anon.status, anon.error?.code, anon.error?.message]).toEqual([401, '42501', 'permission denied for function get_stock_summary']);
    const staff = await (await world.client('staff')).rpc('enqueue_next_article', {});
    expect([staff.status, staff.error?.code]).toEqual([403, '42501']);
    const unknown = await (await world.client('staff')).rpc('increment_keyword_match_count', {});
    expect([unknown.status, unknown.error?.code]).toEqual([404, 'PGRST202']);
  });
});

describe('the public quote flow (MultiStepQuoteForm): RPC, 20 file references, a direct order', () => {
  it('an anonymous order with 20 files: all 22 rows exist', async () => {
    const sb = await world.client('anon');
    const rfq = await publicQuote(sb, { isOrder: true, email: 'quote-flow@example.test' });
    for (let i = 1; i <= 20; i++) {
      const partId = crypto.randomUUID();
      const { error } = await sb.from('rfq_files').insert({ rfq_id: rfq.id, part_id: partId, file_name: `part-${i}.step`, file_path: `${rfq.rfq_number}/part-${partId}/part-${i}.step`, file_type: 'model/step', file_size: 1000 + i });
      expect(error, `file ${i}`).toBeNull();
    }
    const { error } = await sb.from('orders').insert([{ customer_id: rfq.customer_id, rfq_id: rfq.id, status: 'new', total_amount: 0, currency: 'EUR', title: `${rfq.rfq_number} - Compat Quote GmbH` }]);
    expect(error).toBeNull();
    expect((await world.rows('rfqs')).filter((r) => r.id === rfq.id)).toHaveLength(1);
    expect((await world.rows('rfq_files')).filter((r) => r.rfq_id === rfq.id)).toHaveLength(20);
    expect((await world.rows('orders')).filter((r) => r.rfq_id === rfq.id)).toHaveLength(1);
  });

  it("the follow-up writes refuse another RFQ's number in the path and a second order", async () => {
    const sb = await world.client('anon');
    const rfq = await publicQuote(sb, { isOrder: true });
    const other = await publicQuote(sb, { isOrder: true });
    const foreign = await sb.from('rfq_files').insert({ rfq_id: rfq.id, file_name: 'x.step', file_path: `${other.rfq_number}/part-1/x.step`, file_type: 'model/step', file_size: 1 });
    expect(foreign.error?.code).toBe('42501');
    const order = { customer_id: rfq.customer_id, rfq_id: rfq.id, status: 'new', total_amount: 0, currency: 'EUR', title: 'first' };
    expect((await sb.from('orders').insert([order])).error).toBeNull();
    expect((await sb.from('orders').insert([{ ...order, title: 'second' }])).error?.code).toBe('42501');
  });
});
