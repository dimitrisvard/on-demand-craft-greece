// Design offices (roadmap WP 10.8) on the migrated schema: the checks of the form, the limits, the same result for a known
// address, who an approval connects to, whose quote is read, and the retention. Every value is synthetic.
import { describe, expect, it } from 'vitest';
import { checkApplication, cleanOfficeWebsite, OFFICE_FIELDS, OFFICE_LIMITS, OFFICE_STEPS, officeLimits, projectInput, type OfficeStatus } from '../../../src/business/design-office';
import { RPCS } from '../../../src/data/rpc/registry';
import { addUser, attempt, makeWorld, type World } from './harness';

const id = (n: number) => `d1080000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [UID, OTHER, CUST, CUST2] = [1, 2, 3, 4].map(id);
const LANGS = ['en', 'de'];
const FORM = { company: 'Example Design', country: 'DE', contact: 'Ada Example', email: 'Office@Example.test', website: 'www.example.test/about?x=1', message: 'Hello\r\nwe draw parts', language: 'de' };
const value = (o: Record<string, unknown> = {}) => {
  const c = checkApplication({ ...FORM, ...o }, LANGS);
  if (!c.ok) throw new Error(c.fields.join());
  return c.value;
};
const apply = (w: World, o: Record<string, unknown> = {}, ip = 'a', limits = { per_visitor: 3, per_day: 50 }) =>
  w.rpc('design_office_apply', { p_application: value(o), p_ip_key: ip.repeat(64), p_limits: limits }) as Promise<Record<string, unknown>>;
const connect = async (w: World, uid = UID) => ((await w.rpc('design_office_connect', { p_user_id: uid })) as { connected: boolean }).connected;
const session = (w: World, uid: string, amr: string, n = 1) => w.exec(`INSERT INTO "auth_sessions" ("id", "user_id", "amr", "not_after") VALUES ('${id(100 + n)}', '${uid}', '${amr}', '2030-01-01T00:00:00+00:00')`);

async function approved(): Promise<World> {
  const w = makeWorld();
  addUser(w, UID, 'office@example.test', ['customer']);
  addUser(w, OTHER, 'other@example.test', ['customer']);
  await w.insert('customers', [{ id: CUST, email: 'office@example.test', company_name: 'x', user_id: UID }, { id: CUST2, email: 'other@example.test', company_name: 'y', user_id: OTHER }]);
  await apply(w);
  w.exec(`UPDATE "design_offices" SET "status" = 'approved', "decided_at" = '${w.now.toISOString()}'`);
  return w;
}

describe('what the form may send', () => {
  it('cleans what is right', () => {
    expect(value()).toEqual({ company: 'Example Design', country: 'DE', contact: 'Ada Example', email: 'office@example.test', website: 'https://www.example.test/about', message: 'Hello\nwe draw parts', language: 'de' });
    expect(value({ website: ' ', message: '', language: 'xx', company: '=SUM(1)\u202e  Design\nGmbH' })).toMatchObject({ website: null, message: null, language: 'en', company: 'SUM(1) Design GmbH' });
  });

  it('names every wrong field, and only named fields come out', () => {
    for (const x of [null, [], 'x', {}]) expect(checkApplication(x, LANGS)).toEqual({ ok: false, fields: ['company', 'country', 'contact', 'email'] });
    expect(checkApplication({ company: '...', country: 'US', contact: 'x'.repeat(OFFICE_LIMITS.contact + 1), email: 'a@b', website: 'javascript:alert(1)', message: 'x'.repeat(OFFICE_LIMITS.message + 1) }, LANGS)).toEqual({ ok: false, fields: OFFICE_FIELDS });
    expect(Object.keys(value({ status: 'approved', terms_note: 'x', user_id: UID })).sort()).toEqual(['company', 'contact', 'country', 'email', 'language', 'message', 'website']);
    for (const site of ['http://127.0.0.1/', 'https://u:p@example.test', 'ftp://example.test', 'localhost']) expect(cleanOfficeWebsite(site), site).toBeNull();
  });

  it('a project is a name and a reference', () => {
    expect(projectInput({ client_name: ' Client  A ', reference: ' ', email: 'x@example.test' })).toEqual({ client_name: 'Client A', reference: null });
    for (const x of [null, {}, { client_name: '' }, { client_name: 'A', reference: 5 }, { client_name: 'A', reference: 'x'.repeat(61) }]) expect(projectInput(x)).toBeNull();
    expect(officeLimits({ max_per_day: -1, max_per_visitor_per_day: 0 })).toEqual({ per_visitor: 0, per_day: 50 });
  });

  it('staff cannot go back to "no decision"', () => {
    for (const next of Object.values(OFFICE_STEPS)) expect(next).not.toContain('applied' satisfies OfficeStatus);
  });
});

describe('design_office_apply', () => {
  it('stores one application for an address; the second one changes nothing and is no reason to announce', async () => {
    const w = makeWorld();
    expect(await apply(w)).toEqual({ ok: true, stored: true, first_today: true });
    expect(await apply(w, { company: 'Somebody else', message: null }, 'b')).toEqual({ ok: true, stored: false, first_today: false });
    expect(await apply(w, { email: 'second@example.test' }, 'b')).toEqual({ ok: true, stored: true, first_today: false });
    const rows = w.rows('design_offices', '"email" = ?', 'office@example.test');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ company: 'Example Design', status: 'applied', terms_note: null, user_id: null, decided_at: null });
  });

  it('counts by visitor and by day, known addresses as well; a refusal stores nothing', async () => {
    const w = makeWorld();
    const limits = { per_visitor: 2, per_day: 3 };
    await apply(w, {}, 'a', limits);
    await apply(w, {}, 'a', limits);
    expect(await apply(w, { email: 'x@example.test' }, 'a', limits)).toEqual({ ok: false, reason: 'visitor_limit' });
    await apply(w, { email: 'y@example.test' }, 'b', limits);
    expect(await apply(w, { email: 'z@example.test' }, 'c', limits)).toEqual({ ok: false, reason: 'day_limit' });
    expect(w.rows('design_offices')).toHaveLength(2);
    w.now = new Date(w.now.getTime() + 86_400_000);
    expect(await apply(w, { email: 'z@example.test' }, 'a', limits)).toMatchObject({ ok: true, first_today: true });
  });

  it('no function of this package can be called from outside', () => {
    for (const name of ['design_office_apply', 'design_office_connect', 'design_office_quote', 'design_office_cleanup']) expect(RPCS[name].callers, name).toEqual([]);
  });
});

describe('design_office_connect', () => {
  it('only a session that began with a link in a mail proves the address; a password does not', async () => {
    const w = await approved();
    expect(await connect(w)).toBe(false);
    session(w, UID, 'password');
    expect(await connect(w)).toBe(false);
    session(w, UID, 'otp', 2);
    expect(await connect(w)).toBe(true);
    expect(w.rows('design_offices')[0]).toMatchObject({ user_id: UID });
    expect(await connect(w)).toBe(false);
  });

  it('another account, staff, partners, accounts without a customer and undecided offices get nothing', async () => {
    for (const [name, sql, uid] of [
      ['another address', '', OTHER], ['staff', `INSERT INTO "user_roles" ("user_id", "role") VALUES ('${UID}', 'sales_rep')`, UID],
      ['partner', `INSERT INTO "user_roles" ("user_id", "role") VALUES ('${UID}', 'partner_seller')`, UID],
      ['no customer', `UPDATE "customers" SET "user_id" = NULL`, UID],
      ['applied', `UPDATE "design_offices" SET "status" = 'applied'`, UID], ['declined', `UPDATE "design_offices" SET "status" = 'declined'`, UID], ['ended', `UPDATE "design_offices" SET "status" = 'ended'`, UID],
      ['deleted account', `UPDATE "auth_users" SET "deleted_at" = '2026-12-01T00:00:00+00:00'`, UID],
    ] as const) {
      const w = await approved();
      session(w, uid, 'otp');
      if (sql) w.exec(sql);
      expect(await connect(w, uid), name).toBe(false);
      expect(w.rows('design_offices')[0].user_id, name).toBeNull();
    }
  });

  it('one office for an account, and one account for an office', async () => {
    const w = await approved();
    session(w, UID, 'otp');
    session(w, OTHER, 'otp', 2);
    await connect(w);
    expect(await connect(w, OTHER)).toBe(false);
    expect(w.rows('design_offices')[0].user_id).toBe(UID);
  });
});

it('design_office_quote answers for the own request only', async () => {
  const w = await approved();
  const RFQ = id(9);
  await w.insert('rfqs', [{ id: RFQ, company_name: 'Example Design', contact_email: 'office@example.test', rfq_number: 'RFQ-06122026-9', status: 'sent', customer_id: CUST, currency: 'EUR', shipping_cost: 5, parts_details: [{ id: id(10), product_name: 'Bracket', quantity: 2, unit_price: 3, total_price: 6 }] }]);
  const ask = (rfq: string, uid: string) => w.rpc('design_office_quote', { p_rfq_id: rfq, p_user_id: uid });
  expect(await ask(RFQ, UID)).toMatchObject({ ok: true, quote: { number: 'RFQ-06122026-9', total_net: 11 } });
  expect(await ask(RFQ, OTHER)).toEqual({ ok: false, reason: 'not_found' });
  expect(await ask(id(77), UID)).toEqual({ ok: false, reason: 'not_found' });
  w.exec(`UPDATE "rfqs" SET "status" = 'approved'`);
  expect(await ask(RFQ, UID)).toEqual({ ok: false, reason: 'not_open' });
  expect(await attempt(() => ask('x', UID))).toMatchObject({ error: {} });
});

describe('design_office_cleanup', () => {
  const at = (w: World, iso: string) => w.rpc('design_office_cleanup', { p_now: iso });
  it.each<[OfficeStatus, boolean, boolean]>([['applied', false, false], ['declined', false, false], ['approved', false, false], ['ended', true, false], ['approved', true, true]])('%s, connected %s: still there after 12 months: %s', async (status, connected, stays) => {
    const w = await approved();
    w.exec(`UPDATE "design_offices" SET "status" = '${status}', "created_at" = '2026-01-10T00:00:00+00:00', "decided_at" = ${status === 'applied' ? 'NULL' : "'2026-01-10T00:00:00+00:00'"}, "user_id" = ${connected ? `'${UID}'` : 'NULL'}`);
    await w.insert('design_office_projects', [{ id: id(50), office_id: String(w.rows('design_offices')[0].id), client_name: 'Client A' }]);
    expect(await at(w, '2027-01-10T00:00:00Z')).toEqual({ offices_deleted: 0 });
    expect(await at(w, '2027-01-11T00:00:00Z')).toEqual({ offices_deleted: stays ? 0 : 1 });
    expect(w.rows('design_office_projects')).toHaveLength(stays ? 1 : 0);
  });

  it('the counters go after two days', async () => {
    const w = makeWorld();
    await apply(w);
    await at(w, new Date(w.now.getTime() + 86_400_000).toISOString());
    expect(w.rows('design_office_attempts')).toHaveLength(1);
    await at(w, new Date(w.now.getTime() + 3 * 86_400_000).toISOString());
    expect(w.rows('design_office_attempts')).toEqual([]);
  });

  it('what a stopped run of the radar left behind goes after two days', async () => {
    const w = makeWorld();
    const run = id(70);
    await w.insert('agent_runs', [{ id: run, agent: 'lead_radar', trigger: 'cron', idempotency_key: 'lead_radar:x' }]);
    await w.insert('radar_staging', [{ run_id: run, source: 'design_offices', found: { finds: [] }, created_at: w.now.toISOString() }]);
    await at(w, new Date(w.now.getTime() + 86_400_000).toISOString());
    expect(w.rows('radar_staging')).toHaveLength(1);
    await at(w, new Date(w.now.getTime() + 3 * 86_400_000).toISOString());
    expect(w.rows('radar_staging')).toEqual([]);
  });
});
