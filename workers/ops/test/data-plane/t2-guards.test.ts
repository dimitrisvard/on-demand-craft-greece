// The T2-only admin endpoint /__t2/data (src/data-plane/t2-admin.ts) and the fault seam of the data-plane app,
// PHASE7_SPEC.md §5.5 and G7-9: the endpoint and the faults act only with T2_DATA_ADMIN = '1', no production-only
// binding and a loopback request host; otherwise /__t2/data answers 404 with no body and no fault applies, and the
// refusal is logged once per isolate. Also the operations the harness relies on: seed (defaults, synthetic values
// and parents, replace), rows, reset, mint and fault. Data and secrets are synthetic and built at run time.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyAccessToken } from '../../../shared/src/auth/session-token';
import { DEFAULT_TENANT_ID } from '../../../shared/src/data/constants';
import { resetT2BridgeLog } from '../../../shared/src/data/t2-bridge';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { handleDataPlane } from '../../src/data-plane/app';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { handleT2Admin, resetT2Faults, t2FaultFor } from '../../src/data-plane/t2-admin';
import { opsEnv, testContext } from '../helpers/ops';

const LOOPBACK = 'http://127.0.0.1:8787';
const SECRET = ['t2', 'guard', 'test', 'signing', 'value'].join('-');
const ANON = { apikey: 'microns-public-anon-key' };
const JSON_HEADERS = { 'content-type': 'application/json' };

let sqlite: SqliteD1;
let warnings: string[];

beforeEach(() => {
  sqlite = createSqliteDriver();
  warnings = [];
  resetT2BridgeLog();
  resetT2Faults();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => void warnings.push(a.map(String).join(' ')));
});

afterEach(() => {
  resetT2Faults();
  sqlite.close();
  vi.restoreAllMocks();
});

function env(o: Partial<DataPlaneEnv> = {}): DataPlaneEnv {
  return { ...opsEnv(), DB: sqlite.d1, T2_DATA_ADMIN: '1', AUTH_JWT_SECRET: SECRET, ...o } as DataPlaneEnv;
}

function admin(body: unknown, e: DataPlaneEnv = env(), base = LOOPBACK): Promise<Response> {
  return handleDataPlane(new Request(`${base}/__t2/data`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) }), e, testContext());
}

async function ok<T = Record<string, unknown>>(res: Response | Promise<Response>): Promise<T> {
  const r = await res;
  const text = await r.text();
  expect(r.status, text).toBe(200);
  return JSON.parse(text) as T;
}

describe('/__t2/data runtime guard (G7-9)', () => {
  const refusals: Array<[string, Partial<DataPlaneEnv>, string]> = [
    ['T2_DATA_ADMIN unset', { T2_DATA_ADMIN: undefined }, LOOPBACK],
    ['T2_DATA_ADMIN other than 1', { T2_DATA_ADMIN: 'true' }, LOOPBACK],
    ['the production-only binding AI bound', { AI: {} as unknown as DataPlaneEnv['AI'] }, LOOPBACK],
    ['the production-only binding QUOTES_INDEX bound', { QUOTES_INDEX: {} as unknown as DataPlaneEnv['QUOTES_INDEX'] }, LOOPBACK],
    ['the production-only binding BROWSER bound', { BROWSER: {} as unknown as DataPlaneEnv['BROWSER'] }, LOOPBACK],
    ['a non-loopback request host', {}, 'https://www.micronshub.eu'],
    ['a loopback-looking host name', {}, 'http://127.0.0.1.example.test:8787'],
  ];

  for (const [name, overrides, base] of refusals) {
    it(`answers 404 with no body and writes nothing with ${name}`, async () => {
      const e = env(overrides);
      const seed = { op: 'seed', tables: { tenants: { slug: 'guarded', name: 'Guarded' } } };
      for (const r of [await admin(seed, e, base), await handleT2Admin(new Request(`${base}/__t2/data`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(seed) }), e)]) {
        expect([r.status, await r.text()]).toEqual([404, '']);
      }
      expect(sqlite.rows("SELECT count(*) AS n FROM tenants WHERE slug = 'guarded'")).toEqual([{ n: 0 }]);
    });
  }

  it('logs the refusal once per isolate, naming the reason only', async () => {
    const e = env({ AI: {} as unknown as DataPlaneEnv['AI'] });
    await admin({ op: 'rows', table: 'tenants' }, e);
    await admin({ op: 'rows', table: 'tenants' }, e);
    const refused = warnings.filter((w) => w.includes('t2 seam refused'));
    expect(refused).toHaveLength(1);
    expect(refused[0]).toContain('reason=binding');
  });

  it('only POST is accepted; a body without op answers 400', async () => {
    const get = await handleDataPlane(new Request(`${LOOPBACK}/__t2/data`), env(), testContext());
    expect(get.status).toBe(405);
    const bad = await admin({ tables: {} });
    expect([bad.status, await bad.json()]).toEqual([400, { error: 'the body must be a JSON object with op' }]);
    const unknown = await admin({ op: 'drop' });
    expect(unknown.status).toBe(400);
  });

  it('without the DB binding the data operations answer 503', async () => {
    const r = await admin({ op: 'rows', table: 'tenants' }, env({ DB: undefined }));
    expect([r.status, await r.json()]).toEqual([503, { error: 'DB is not bound' }]);
  });
});

describe('faults (t2FaultFor, BA7-9)', () => {
  const restRequest = (base = LOOPBACK): Request => new Request(`${base}/rest/v1/tenants?select=slug`, { headers: ANON });

  it('is null at once without T2_DATA_ADMIN, whatever is registered', async () => {
    await ok(admin({ op: 'fault', match: '^/rest/v1/tenants', mode: 'status500' }));
    expect(t2FaultFor(restRequest(), env({ T2_DATA_ADMIN: undefined }))).toBeNull();
    expect(warnings).toEqual([]);
  });

  it('is null for a non-loopback host or a production-only binding, and never matches /__t2/data', async () => {
    await ok(admin({ op: 'fault', match: '.*', mode: 'throw' }));
    expect(t2FaultFor(restRequest('https://www.micronshub.eu'), env())).toBeNull();
    expect(t2FaultFor(restRequest(), env({ BROWSER: {} as unknown as DataPlaneEnv['BROWSER'] }))).toBeNull();
    expect(t2FaultFor(new Request(`${LOOPBACK}/__t2/data`, { method: 'POST' }), env())).toBeNull();
    expect(t2FaultFor(restRequest('https://data.microns.internal'), env())).toBeNull();
    expect(t2FaultFor(restRequest(), env())).toBe('throw');
    // The admin endpoint still answers while a catch-all fault is registered, so the harness can clear it.
    await ok(admin({ op: 'fault', clear: true }));
    expect(t2FaultFor(restRequest(), env())).toBeNull();
  });

  it("status500 answers 500 with no body; throw answers the surface's 503; once is consumed by its first match", async () => {
    await ok(admin({ op: 'fault', match: { method: 'GET', path: '^/rest/v1/tenants\\?' }, mode: 'status500', once: true }));
    const first = await handleDataPlane(restRequest(), env(), testContext());
    expect([first.status, await first.text()]).toEqual([500, '']);
    const second = await handleDataPlane(restRequest(), env(), testContext());
    expect(second.status).toBe(200);

    await ok(admin({ op: 'fault', match: '^/auth/v1/token', mode: 'throw' }));
    for (let i = 0; i < 2; i++) {
      const r = await handleDataPlane(new Request(`${LOOPBACK}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { ...ANON, ...JSON_HEADERS }, body: '{"refresh_token":"x"}' }), env(), testContext());
      expect([r.status, await r.json()]).toEqual([503, { code: 'unexpected_failure', error_code: 'unexpected_failure', msg: 'Temporary failure, please retry', message: 'Temporary failure, please retry' }]);
    }
  });

  it('the method of a match is honoured', async () => {
    await ok(admin({ op: 'fault', match: { method: 'POST', path: '^/rest/v1/' }, mode: 'status500' }));
    expect(t2FaultFor(restRequest(), env())).toBeNull();
    expect(t2FaultFor(new Request(`${LOOPBACK}/rest/v1/rfqs`, { method: 'POST' }), env())).toBe('status500');
  });

  it('hang never settles', async () => {
    await ok(admin({ op: 'fault', match: '^/storage/v1/', mode: 'hang', once: true }));
    const pending = handleDataPlane(new Request(`${LOOPBACK}/storage/v1/bucket`, { headers: ANON }), env(), testContext());
    const winner = await Promise.race([pending.then(() => 'answered'), new Promise((resolve) => setTimeout(() => resolve('pending'), 50))]);
    expect(winner).toBe('pending');
  });

  it('refuses an unknown mode and an invalid match', async () => {
    expect((await admin({ op: 'fault', match: '.*', mode: 'explode' })).status).toBe(400);
    expect((await admin({ op: 'fault', match: '(', mode: 'throw' })).status).toBe(400);
    expect((await admin({ op: 'fault', mode: 'throw' })).status).toBe(400);
  });
});

describe('seed, rows and reset', () => {
  it('seeds with schema defaults, synthetic NOT NULL values and synthetic parents, and reads the rows back decoded', async () => {
    const rfqId = crypto.randomUUID();
    const customerId = crypto.randomUUID();
    const seeded = await ok(admin({ op: 'seed', tables: { rfqs: [{ id: rfqId, customer_id: customerId, title: 'T2 seed', status: 'draft' }] } }));
    expect(seeded).toMatchObject({ ok: true, rows: { rfqs: 1 } });
    const rfqs = await ok<Array<Record<string, unknown>>>(admin({ op: 'rows', table: 'rfqs' }));
    expect(rfqs).toHaveLength(1);
    expect(rfqs[0]).toMatchObject({ id: rfqId, customer_id: customerId, title: 'T2 seed', status: 'draft', source: 'web', currency: 'EUR' });
    expect(String(rfqs[0].created_at)).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?\+00:00$/);
    const customers = await ok<Array<Record<string, unknown>>>(admin({ op: 'rows', table: 'customers' }));
    expect(customers.map((c) => c.id)).toEqual([customerId]);
    // The synthetic parent is created once: seeding a second child of it adds no parent.
    await ok(admin({ op: 'seed', tables: { rfqs: { customer_id: customerId, title: 'second' } } }));
    expect(sqlite.rows('SELECT count(*) AS n FROM customers')).toEqual([{ n: 1 }]);
    expect(sqlite.rows('SELECT count(*) AS n FROM tenants')).toEqual([{ n: 1 }]);
    expect(sqlite.rows('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('an explicit null in a NOT NULL column with a default stores the default', async () => {
    await ok(admin({ op: 'seed', tables: { lead_keywords: { keyword: 'compat', category: 'finishing', weight: null, is_active: true } } }));
    expect(sqlite.rows('SELECT weight FROM lead_keywords')).toEqual([{ weight: 1 }]);
  });

  it('an omitted NOT NULL text column with a CHECK list gets the first listed value', async () => {
    await ok(admin({ op: 'seed', tables: { gsc_indexing_log: { url: 'https://example.test/a', status: 'success' } } }));
    expect(sqlite.rows('SELECT action FROM gsc_indexing_log')).toEqual([{ action: 'URL_UPDATED' }]);
  });

  it('decodes booleans, JSON and arrays as the REST surface does', async () => {
    await ok(admin({ op: 'seed', tables: { feature_flags: { key: 't2.flag', enabled: true, value: { mode: 'assist', n: 2 } } } }));
    const flags = await ok<Array<Record<string, unknown>>>(admin({ op: 'rows', table: 'feature_flags' }));
    const flag = flags.find((f) => f.key === 't2.flag');
    expect(flag).toMatchObject({ enabled: true, value: { mode: 'assist', n: 2 }, tenant_id: DEFAULT_TENANT_ID });
  });

  it('replace empties the table first, with the rows that reference it through a NO ACTION key', async () => {
    const customerId = crypto.randomUUID();
    await ok(admin({ op: 'seed', tables: { customers: { id: customerId, email: 'old@example.test', company_name: 'Old' }, rfqs: { customer_id: customerId, title: 'child' } } }));
    await ok(admin({ op: 'seed', tables: { customers: [{ email: 'new@example.test', company_name: 'New' }] }, replace: true }));
    expect(sqlite.rows('SELECT company_name FROM customers')).toEqual([{ company_name: 'New' }]);
    const noAction = sqlite.rows("SELECT count(*) AS n FROM pragma_foreign_key_list('rfqs') WHERE \"table\" = 'customers' AND on_delete IN ('NO ACTION', 'RESTRICT')")[0].n;
    const remaining = sqlite.rows('SELECT count(*) AS n FROM rfqs')[0].n;
    expect(remaining).toBe(noAction === 0 ? 1 : 0);
    expect(sqlite.rows('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('refuses unknown tables and columns, and a value its column cannot encode, writing nothing', async () => {
    expect((await admin({ op: 'seed', tables: { no_such_table: [{}] } })).status).toBe(400);
    const col = await admin({ op: 'seed', tables: { tenants: { slug: 'x', name: 'X', no_such_column: 1 } } });
    expect([col.status, await col.json()]).toEqual([400, { error: 'unknown column tenants.no_such_column' }]);
    expect((await admin({ op: 'seed', tables: { rfqs: { id: 'not-a-uuid', title: 'x' } } })).status).toBe(400);
    expect(sqlite.rows("SELECT count(*) AS n FROM tenants WHERE slug = 'x'")).toEqual([{ n: 0 }]);
  });

  it('a duplicate key answers 409 naming the constraint kind, and the whole seed is rolled back', async () => {
    const id = crypto.randomUUID();
    await ok(admin({ op: 'seed', tables: { tenants: { id, slug: 'dup-one', name: 'One' } } }));
    const dup = await admin({ op: 'seed', tables: { tenants: [{ slug: 'dup-two', name: 'Two' }, { id, slug: 'dup-three', name: 'Three' }] } });
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as Record<string, unknown>).kind).toBe('unique');
    expect(sqlite.rows("SELECT count(*) AS n FROM tenants WHERE slug LIKE 'dup-%'")).toEqual([{ n: 1 }]);
  });

  it('ignoreDuplicates skips a row whose key is stored instead of failing the seed', async () => {
    const id = crypto.randomUUID();
    await ok(admin({ op: 'seed', tables: { tenants: { id, slug: 'kept-one', name: 'Kept' } } }));
    await ok(admin({ op: 'seed', ignoreDuplicates: true, tables: { tenants: [{ id, slug: 'kept-two', name: 'Other' }, { slug: 'kept-three', name: 'Three' }] } }));
    expect(sqlite.rows("SELECT slug FROM tenants WHERE slug LIKE 'kept-%' ORDER BY slug")).toEqual([{ slug: 'kept-one' }, { slug: 'kept-three' }]);
  });

  it('reset empties every table but keeps the revision counter, the impressum row and the default tenant', async () => {
    await ok(admin({ op: 'seed', tables: { rfqs: { title: 'gone' }, tenants: { slug: 'gone', name: 'Gone' } } }));
    const counter = sqlite.rows("SELECT value FROM _sequences WHERE name = 'feature_flags_rev'");
    const impressum = sqlite.rows('SELECT count(*) AS n FROM impressum_settings');
    await ok(admin({ op: 'reset' }));
    expect(sqlite.rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 0 }]);
    expect(sqlite.rows('SELECT count(*) AS n FROM feature_flags')).toEqual([{ n: 0 }]);
    expect(sqlite.rows('SELECT id, slug FROM tenants')).toEqual([{ id: DEFAULT_TENANT_ID, slug: 'micronshub' }]);
    expect(sqlite.rows("SELECT value FROM _sequences WHERE name = 'feature_flags_rev'")).toEqual(counter);
    expect(sqlite.rows('SELECT count(*) AS n FROM impressum_settings')).toEqual(impressum);
    expect(sqlite.rows('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('rows of a view and of an unknown table', async () => {
    expect(await ok<unknown[]>(admin({ op: 'rows', table: 'gsc_latest_submissions' }))).toEqual([]);
    expect((await admin({ op: 'rows', table: 'nope' })).status).toBe(400);
  });
});

describe('rest (the stub REST surface on D1, service principal)', () => {
  it('reads, writes and calls a service-only function as the service principal', async () => {
    const insert = await admin({ op: 'rest', method: 'POST', path: '/rest/v1/tenders', headers: { prefer: 'return=representation' }, body: [{ country_code: 'XX', country_name: 'Test', portal_name: 'T2', tender_reference: 'T2-1', title: 'T2 tender' }] });
    expect(insert.status).toBe(201);
    expect(((await insert.json()) as Array<Record<string, unknown>>)[0]).toMatchObject({ country_code: 'XX', tender_reference: 'T2-1' });
    const read = await admin({ op: 'rest', method: 'GET', path: '/rest/v1/tenders?select=tender_reference&country_code=eq.XX' });
    expect([read.status, await read.json()]).toEqual([200, [{ tender_reference: 'T2-1' }]]);
    const rpc = await admin({ op: 'rest', method: 'POST', path: '/rest/v1/rpc/enqueue_next_article', body: {} });
    expect(rpc.status).toBe(200);
    expect((await admin({ op: 'rest', method: 'GET', path: '/auth/v1/user' })).status).toBe(400);
  });
});

describe('mint', () => {
  it('creates the user, its roles and a 30-day session, and returns an access token the data plane accepts', async () => {
    const uid = crypto.randomUUID();
    const minted = await ok(admin({ op: 'mint', uid, email: ' Staff.T2@Example.TEST ', roles: ['sales_rep', 'super_admin'] }));
    expect(minted).toMatchObject({ token_type: 'bearer', expires_in: 3600, user_id: uid });
    const check = await verifyAccessToken(String(minted.access_token), { secret: SECRET, issuer: 'https://www.micronshub.eu/auth/v1', nowSec: Math.floor(Date.now() / 1000) });
    expect(check).toMatchObject({ ok: true, claims: { sub: uid, email: 'staff.t2@example.test', sessionId: minted.session_id } });
    expect(sqlite.rows('SELECT email FROM auth_users WHERE id = ?', uid)).toEqual([{ email: 'staff.t2@example.test' }]);
    expect(sqlite.rows('SELECT role FROM user_roles WHERE user_id = ?', uid)).toEqual([{ role: 'sales_rep' }]);
    expect(sqlite.rows('SELECT role, tenant_id FROM user_tenant_roles WHERE user_id = ?', uid)).toEqual([{ role: 'super_admin', tenant_id: DEFAULT_TENANT_ID }]);
    const session = sqlite.rows('SELECT created_at, not_after, revoked_at FROM auth_sessions WHERE id = ?', String(minted.session_id))[0];
    const days = (Date.parse(String(session.not_after)) - Date.parse(String(session.created_at))) / 86_400_000;
    expect([Math.round(days), session.revoked_at]).toEqual([30, null]);

    // The token works on the public plane as that user (staff read of a staff-only table).
    await ok(admin({ op: 'seed', tables: { leads: { title: 'T2 lead', source: 'reddit', source_url: 'https://example.test/lead/1' } } }));
    const read = await handleDataPlane(new Request(`${LOOPBACK}/rest/v1/leads?select=title`, { headers: { ...ANON, authorization: `Bearer ${String(minted.access_token)}` } }), env(), testContext());
    expect([read.status, await read.json()]).toEqual([200, [{ title: 'T2 lead' }]]);
    // The refresh token is a working one-time refresh token of the session.
    const refreshed = await handleDataPlane(new Request(`${LOOPBACK}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { ...ANON, ...JSON_HEADERS }, body: JSON.stringify({ refresh_token: minted.refresh_token }) }), env(), testContext());
    expect(refreshed.status).toBe(200);
  });

  it('a second mint for the same id keeps the user and adds a session', async () => {
    const uid = crypto.randomUUID();
    await ok(admin({ op: 'mint', uid, email: 'same@example.test', roles: ['customer'] }));
    await ok(admin({ op: 'mint', uid, email: 'same@example.test', roles: ['customer'] }));
    expect(sqlite.rows('SELECT count(*) AS n FROM auth_users WHERE id = ?', uid)).toEqual([{ n: 1 }]);
    expect(sqlite.rows('SELECT count(*) AS n FROM auth_sessions WHERE user_id = ?', uid)).toEqual([{ n: 2 }]);
    expect(sqlite.rows('SELECT count(*) AS n FROM user_roles WHERE user_id = ?', uid)).toEqual([{ n: 1 }]);
  });

  it('without AUTH_JWT_SECRET answers 503 and writes nothing; unknown roles and a missing e-mail answer 400', async () => {
    const r = await admin({ op: 'mint', email: 'nosecret@example.test' }, env({ AUTH_JWT_SECRET: undefined }));
    expect([r.status, await r.json()]).toEqual([503, { error: 'AUTH_JWT_SECRET is not set' }]);
    expect(sqlite.rows("SELECT count(*) AS n FROM auth_users WHERE email = 'nosecret@example.test'")).toEqual([{ n: 0 }]);
    expect((await admin({ op: 'mint', email: 'x@example.test', roles: ['root'] })).status).toBe(400);
    expect((await admin({ op: 'mint', roles: ['admin'] })).status).toBe(400);
  });
});
