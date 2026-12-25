// supplier_apply, supplier_make_partner and supplier_cleanup (roadmap WP 9.5) on the migrated schema, the check of
// production_partners.status, and what the browser roles may do with an applicant.

import { describe, expect, it } from 'vitest';
import type { AuthContext } from '../../../src/data/types';
import { ANON, attempt, makeWorld, T1, user, type World } from './harness';

const DAY = 86_400_000;
const key = (n: number): string => n.toString(16).padStart(64, '0');
const LIMITS = { per_visitor: 100, per_day: 100 };
const enquiry = (o: Record<string, unknown> = {}) => ({
  language: 'de', company: 'Muster Metall', country: 'DE', country_name: 'Germany', contact: 'Ada', email: 'ada@muster.example', phone: null, website: null,
  processes: ['turning'], materials: ['steel'], machine_sizes: null, capacity: null, certificates: 'ISO 9001', message: null, ...o,
});
type Result = { ok: boolean; reason?: string; stored?: boolean; first_today?: boolean };
const apply = (w: World, o: Record<string, unknown> = {}, args: Record<string, unknown> = {}) => w.rpc('supplier_apply', { p_enquiry: enquiry(o), p_ip_key: key(1), p_limits: LIMITS, ...args }) as Promise<Result>;
const BY = '11111111-1111-4111-8111-111111111111';
const make = (w: World, o: Record<string, unknown> = {}) =>
  w.rpc('supplier_make_partner', { p_id: String(w.rows('supplier_applications')[0].id), p_partner: { company_name: 'Muster', contact_name: 'Ada', email: 'ada@muster.example', specializations: ['turning'], active: true, ...o }, p_by: BY });

describe('supplier_apply', () => {
  it('stores an applicant that is not active, with its answers', async () => {
    const w = makeWorld();
    expect(await apply(w)).toEqual({ ok: true, stored: true, first_today: true });
    const [p] = w.rows('production_partners');
    expect(p).toMatchObject({ company_name: 'Muster Metall', country: 'Germany', status: 'applicant', active: false });
    expect(w.rows('supplier_applications')).toMatchObject([{ partner_id: p.id, state: 'new', language: 'de', processes: ['turning'], certificates_claimed: 'ISO 9001', decided_at: null }]);
    expect(await apply(w, { company: 'Else', email: 'x@else.example' })).toMatchObject({ stored: true, first_today: false });
    w.tick(DAY);
    expect(await apply(w, { company: 'Third', email: 'x@third.example' })).toMatchObject({ stored: true, first_today: true });
  });

  it('the same address changes nothing', async () => {
    const w = makeWorld();
    await apply(w);
    const before = [w.rows('production_partners'), w.rows('supplier_applications')];
    w.tick();
    expect(await apply(w, { company: 'Changed', message: 'new' })).toEqual({ ok: true, stored: false, first_today: false });
    expect([w.rows('production_partners'), w.rows('supplier_applications')]).toEqual(before);
    expect(w.rows('supplier_attempts')).toHaveLength(2);
  });

  it('a partner is not touched, and its address is refused in silence; two companies with free mailboxes are two', async () => {
    const w = makeWorld();
    await w.insert('production_partners', { company_name: 'Real', contact_name: 'R', email: 'R@Real.example' });
    expect(w.rows('production_partners')).toMatchObject([{ status: 'partner' }]);
    expect(await apply(w, { email: 'r@real.example' })).toMatchObject({ stored: false });
    expect(await apply(w, { email: 'one@gmail.com' })).toMatchObject({ stored: true });
    expect(await apply(w, { email: 'two@gmail.com' })).toMatchObject({ stored: true });
    expect(w.rows('production_partners', "email = 'R@Real.example'")).toMatchObject([{ company_name: 'Real', status: 'partner' }]);
  });

  it.each<[string, Array<[string, string | null]>]>([
    ['companies with a page on one platform', [['a@gmail.com', 'https://www.facebook.com/a'], ['b@gmail.com', 'https://www.facebook.com/b'], ['c@cshop.example', 'https://www.facebook.com/c']]],
    ['a stranger who names the website of another company, then that company', [['evil@gmail.com', 'https://rival.example'], ['info@rival.example', 'https://rival.example']]],
    ['two people of one company', [['info@muster.example', null], ['bob@sales.muster.example', null]]],
  ])('nobody is shut out by a domain: %s', async (_n, senders) => {
    const w = makeWorld();
    for (const [email, website] of senders) expect(await apply(w, { email, website })).toMatchObject({ ok: true, stored: true });
    expect(w.rows('supplier_applications')).toHaveLength(senders.length);
  });

  it('limits per visitor and per day; a known address counts, too', async () => {
    const w = makeWorld();
    const l = { p_limits: { per_visitor: 2, per_day: 3 } };
    expect([(await apply(w, {}, l)).ok, (await apply(w, {}, l)).ok]).toEqual([true, true]);
    expect(await apply(w, {}, l)).toEqual({ ok: false, reason: 'visitor_limit' });
    expect((await apply(w, {}, { ...l, p_ip_key: key(2) })).ok).toBe(true);
    expect(await apply(w, { email: 'n@new.example' }, { ...l, p_ip_key: key(3) })).toEqual({ ok: false, reason: 'day_limit' });
    expect(w.rows('production_partners')).toHaveLength(1);
    w.tick(DAY);
    expect((await apply(w, { email: 'n@new.example' }, l)).stored).toBe(true);
  });

  it('two at the same time store one', async () => {
    const w = makeWorld();
    const all = await Promise.all([apply(w), apply(w), apply(w)]);
    expect(all.filter((r) => r.stored)).toHaveLength(1);
    expect(w.rows('supplier_applications')).toHaveLength(1);
  });

  it('only the service calls these functions', async () => {
    const w = makeWorld();
    for (const p of [ANON, user(BY)]) {
      expect(await attempt(() => w.rpc('supplier_apply', { p_enquiry: enquiry(), p_ip_key: key(1), p_limits: LIMITS }, w.ctx(p), 'rest'))).toHaveProperty('error');
      expect(await attempt(() => w.rpc('supplier_cleanup', {}, w.ctx(p), 'rest'))).toHaveProperty('error');
    }
    expect(w.rows('production_partners')).toEqual([]);
  });
});

describe('supplier_make_partner', () => {
  it('needs an accepted enquiry; then the row is a partner with the confirmed values', async () => {
    const w = makeWorld();
    await apply(w);
    expect(await make(w)).toEqual({ ok: false, reason: 'not_accepted' });
    expect(w.rows('production_partners')).toMatchObject([{ status: 'applicant', active: false }]);
    w.exec("UPDATE supplier_applications SET state = 'accepted'");
    const [{ id }] = w.rows('production_partners');
    expect(await make(w, { company_name: 'Muster GmbH' })).toEqual({ ok: true, partner_id: id });
    expect(w.rows('production_partners')).toMatchObject([{ company_name: 'Muster GmbH', status: 'partner', active: true, specializations: ['turning'] }]);
    expect(w.rows('supplier_applications')).toMatchObject([{ state: 'partner', decided_by: BY }]);
    expect(await make(w)).toEqual({ ok: false, reason: 'not_accepted' });
  });

  it('an address of another partner is refused', async () => {
    const w = makeWorld();
    await apply(w);
    w.exec("UPDATE supplier_applications SET state = 'accepted'");
    await w.insert('production_partners', { company_name: 'Real', contact_name: 'R', email: 'Ada@Muster.example' });
    expect(await make(w)).toEqual({ ok: false, reason: 'address_taken' });
    expect(w.rows('supplier_applications')).toMatchObject([{ state: 'accepted' }]);
  });
});

it('supplier_cleanup: 12 months after the decision, or after the enquiry arrived; a partner stays', async () => {
  const w = makeWorld({ start: new Date('2026-01-10T10:00:00.000Z') });
  for (const [i, state] of ['new', 'accepted', 'rejected', 'partner'].entries()) {
    await apply(w, { company: state, email: `a@${state}.example` });
    if (state === 'new') continue;
    w.exec(`UPDATE supplier_applications SET state = '${state}', decided_at = '2026-0${i + 2}-10T10:00:00+00:00' WHERE partner_id = (SELECT id FROM production_partners WHERE company_name = '${state}')`);
    if (state === 'partner') w.exec("UPDATE production_partners SET status = 'partner', active = 1 WHERE company_name = 'partner'");
  }
  const left = async (now: string) => {
    const r = await w.rpc('supplier_cleanup', { p_now: now });
    return [r, w.rows('supplier_applications').map((a) => a.state), w.rows('production_partners').map((p) => p.company_name)];
  };
  expect(await left('2027-01-10T09:59:59.000Z')).toEqual([{ enquiries_deleted: 0 }, ['new', 'accepted', 'rejected', 'partner'], ['new', 'accepted', 'rejected', 'partner']]);
  expect(await left('2027-01-10T10:00:01.000Z')).toEqual([{ enquiries_deleted: 1 }, ['accepted', 'rejected', 'partner'], ['accepted', 'rejected', 'partner']]);
  expect(await left('2027-04-11T10:00:00.000Z')).toEqual([{ enquiries_deleted: 2 }, ['partner'], ['partner']]);
  expect(await left('2027-06-11T10:00:00.000Z')).toEqual([{ enquiries_deleted: 1 }, [], ['partner']]);
  expect(w.rows('supplier_attempts')).toEqual([]);
});

describe('an applicant is no partner', () => {
  it('the database refuses an active applicant, one without a value for active, and any other status', async () => {
    const w = makeWorld();
    await apply(w);
    for (const sql of ['UPDATE production_partners SET active = 1', 'UPDATE production_partners SET active = NULL', "UPDATE production_partners SET status = 'x'", 'UPDATE production_partners SET status = NULL']) expect(() => w.exec(sql), sql).toThrow(/constraint/i);
  });

  const roles: Array<[string, Partial<AuthContext>]> = [['staff', { staff: true, roles: ['admin'], admin: true }], ['tenant admin', { tenantIds: [T1], tenantAdminIds: [T1] }]];
  it.each(roles)('%s: not in lists, not to be changed, deleted or made, and gets no order', async (_n, extra) => {
    const w = makeWorld();
    await apply(w);
    await w.insert('production_partners', { company_name: 'Real', contact_name: 'R', email: 'r@real.example', tenant_id: T1 });
    w.exec(`UPDATE production_partners SET tenant_id = '${T1}'`);
    const applicant = String(w.rows('production_partners', "status = 'applicant'")[0].id);
    const real = String(w.rows('production_partners', "status = 'partner'")[0].id);
    const ctx = w.ctx(user(BY, 'staff@example.test'), extra);
    const mine = await w.update('production_partners', { phone: '12345' }, { tenant_id: T1 }, ctx);
    expect(mine.map((r) => r.id)).toEqual([real]);
    expect(await w.update('production_partners', { status: 'partner', active: true }, { id: applicant }, ctx)).toEqual([]);
    expect(await w.remove('production_partners', { id: applicant }, ctx)).toEqual([]);
    expect(await attempt(() => w.insert('production_partners', { company_name: 'X', contact_name: 'X', email: 'x@x.example', status: 'applicant', active: false, tenant_id: T1 }, ctx))).toHaveProperty('error');
    expect(await attempt(() => w.update('production_partners', { status: 'applicant', active: false }, { id: real }, ctx))).toHaveProperty('error');
    expect(await attempt(() => w.insert('orders', { title: 'A', tenant_id: T1, partner_id: applicant }, ctx))).toHaveProperty('error');
    const [order] = await w.insert('orders', { title: 'A', tenant_id: T1, partner_id: real }, ctx);
    expect(order.partner_id).toBe(real);
    expect(await attempt(() => w.update('orders', { partner_id: applicant }, { id: order.id }, ctx))).toHaveProperty('error');
    expect(w.rows('orders').map((o) => o.partner_id)).toEqual([real]);
    expect(await w.update('orders', { partner_id: null }, { id: order.id }, ctx)).toHaveLength(1);
    for (const table of ['supplier_applications', 'supplier_attempts']) expect(await attempt(() => w.remove(table, {}, ctx)), table).toHaveProperty('error');
  });
});
