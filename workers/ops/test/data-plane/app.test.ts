// The ops data-plane app (src/data-plane/app.ts) and OpsApi.fetch, PHASE7_SPEC.md §2.1, §4.5, §4.14 and F7-1:
// routing of the four surfaces on one engine over D1 (node:sqlite here), the principal per surface (service only
// for an in-process call under F7-5), one session checker per isolate shared by /auth/v1 and the other surfaces,
// the public quote limiter, CORS, the 503 answers (missing binding, top-level catch) and the request log line.
// Secrets and tokens are built at run time; data is synthetic.

import { tampered } from '../../../shared/test/helpers/tamper';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signAccessToken } from '../../../shared/src/auth/session-token';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { handleDataPlane } from '../../src/data-plane/app';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { resetFormErrors } from '../../src/data-plane/form-errors';
import { OpsApi } from '../../src/index';
import { FakeR2Bucket } from '../helpers/agent-env';
import { opsEnv, testContext } from '../helpers/ops';

const SECRET = ['ops', 'app', 'test', 'signing', 'value'].join('-');
const SERVICE_KEY = 'v'.repeat(48);
const ISSUER = 'https://www.micronshub.eu/auth/v1';
const BASE = 'https://www.micronshub.eu';
const STAFF_UID = '5a000000-0000-4000-8000-000000000001';
const STAFF_SID = '5b000000-0000-4000-8000-000000000001';

let sqlite: SqliteD1;
let logs: string[];

beforeEach(() => {
  sqlite = createSqliteDriver();
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

function env(o: Partial<DataPlaneEnv> = {}): DataPlaneEnv {
  return { ...opsEnv({ SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY }), DB: sqlite.d1, AUTH_JWT_SECRET: SECRET, ...o } as DataPlaneEnv;
}

function call(path: string, init: RequestInit = {}, e: DataPlaneEnv = env(), o?: { service: boolean }): Promise<Response> {
  return handleDataPlane(new Request(`${BASE}${path}`, init), e, testContext(), o);
}

/** A staff user with an active session, and an access token for it. */
async function staffToken(o: { iat?: number } = {}): Promise<string> {
  const later = new Date(Date.now() + 30 * 86_400_000).toISOString().replace('Z', '+00:00');
  sqlite.exec(`INSERT OR IGNORE INTO auth_users (id, email, encrypted_password, created_at, updated_at) VALUES ('${STAFF_UID}', 'staff@example.test', 'x', '2026-12-01T00:00:00+00:00', '2026-12-01T00:00:00+00:00')`);
  sqlite.exec(`INSERT OR IGNORE INTO auth_sessions (id, user_id, created_at, not_after) VALUES ('${STAFF_SID}', '${STAFF_UID}', '2026-12-01T00:00:00+00:00', '${later}')`);
  sqlite.exec(`INSERT OR IGNORE INTO user_roles (user_id, role) VALUES ('${STAFF_UID}', 'sales_rep')`);
  const iat = o.iat ?? Math.floor(Date.now() / 1000);
  return (await signAccessToken(
    { sub: STAFF_UID, email: 'staff@example.test', sessionId: STAFF_SID, appMetadata: {}, userMetadata: {}, amr: { method: 'password', timestamp: iat }, iat },
    { secret: SECRET, issuer: ISSUER },
  )).token;
}

const anonHeaders = { apikey: 'microns-public-anon-key' };

describe('OpsApi.fetch (F7-1)', () => {
  it('without a request, or for a path outside the data plane: 404 with no body', async () => {
    const api = new OpsApi(testContext(), env());
    for (const r of [await api.fetch(), await api.fetch(new Request(`${BASE}/api/tenders`)), await api.fetch(new Request(`${BASE}/realtime/v1/websocket`))]) {
      expect([r.status, await r.text()]).toEqual([404, '']);
    }
  });

  it('serves the data-plane prefixes on the public plane', async () => {
    const api = new OpsApi(testContext(), env());
    const rest = await api.fetch(new Request(`${BASE}/rest/v1/feature_flags?select=key`, { headers: anonHeaders }));
    expect(rest.status).toBe(200);
    expect((await rest.json()) as Record<string, unknown>).toEqual([]);
    const auth = await api.fetch(new Request(`${BASE}/auth/v1/health`));
    expect((await auth.json()) as Record<string, unknown>).toEqual({ name: 'GoTrue', description: 'microns compat' });
    const fn = await api.fetch(new Request(`${BASE}/functions/v1/no-such-function`, { method: 'POST' }));
    expect([fn.status, await fn.json()]).toEqual([404, { code: 'NOT_FOUND', message: 'Requested function was not found' }]);
    expect((await api.fetch(new Request(`${BASE}/storage/v1/bucket`, { headers: anonHeaders }))).status).toBe(200);
  });
});

describe('principal per surface', () => {
  it('the service principal only for an in-process call under F7-5', async () => {
    const service = { apikey: SERVICE_KEY, authorization: `Bearer ${SERVICE_KEY}` };
    const granted = await call('/rest/v1/feature_flags?select=key&key=eq.agent.growth.hn', { headers: service }, env(), { service: true });
    expect([granted.status, await granted.json()]).toEqual([200, [{ key: 'agent.growth.hn' }]]);
    // The same headers on the public plane are not service: a staff-only table answers no rows.
    const publicPlane = await call('/rest/v1/feature_flags?select=key', { headers: service });
    expect((await publicPlane.json()) as Record<string, unknown>).toEqual([]);
    // A server-exposure table refuses a browser principal before any SQL.
    expect((await call('/rest/v1/tenders?select=id', { headers: service })).status).toBe(401);
    expect((await call('/rest/v1/tenders?select=id', { headers: service }, env(), { service: true })).status).toBe(200);
    // A short in-process key never grants service, even when the interceptor's flag says so.
    const short = 'x'.repeat(31);
    expect((await call('/rest/v1/tenders?select=id', { headers: { apikey: short } }, env({ SUPABASE_SERVICE_ROLE_KEY: short }), { service: true })).status).toBe(401);
  });

  it('a user bearer: the user; a bad, expired or revoked bearer: 401 PGRST301; no signing secret: 503 PGRST000', async () => {
    const token = await staffToken();
    const ok = await call('/rest/v1/user_roles?select=role', { headers: { ...anonHeaders, authorization: `Bearer ${token}` } });
    expect([ok.status, await ok.json()]).toEqual([200, [{ role: 'sales_rep' }]]);

    const bad = await call('/rest/v1/user_roles?select=role', { headers: { ...anonHeaders, authorization: `Bearer ${tampered(token)}` } });
    expect([bad.status, await bad.json()]).toEqual([401, { code: 'PGRST301', details: null, hint: null, message: 'invalid JWT' }]);
    const expired = await call('/rest/v1/user_roles', { headers: { ...anonHeaders, authorization: `Bearer ${await staffToken({ iat: Math.floor(Date.now() / 1000) - 7200 })}` } });
    expect(((await expired.json()) as Record<string, unknown>).message).toBe('JWT expired');
    const noSecret = await call('/rest/v1/user_roles', { headers: { ...anonHeaders, authorization: `Bearer ${token}` } }, env({ AUTH_JWT_SECRET: undefined }));
    expect([noSecret.status, ((await noSecret.json()) as Record<string, unknown>).code]).toEqual([503, 'PGRST000']);
  });

  it('storage: a refused bearer in the storage error shape; anon lists the bucket registry', async () => {
    const anon = await call('/storage/v1/bucket', { headers: anonHeaders });
    expect(anon.status).toBe(200);
    expect(Array.isArray(await anon.json())).toBe(true);
    const bad = await call('/storage/v1/bucket', { headers: { ...anonHeaders, authorization: `Bearer ${tampered(await staffToken())}` } });
    expect([bad.status, await bad.json()]).toEqual([401, { statusCode: '401', error: 'InvalidJWT', message: 'invalid JWT' }]);
  });

  it('functions: the role gate sees the user; a refused bearer is anonymous (the function answers its own 401)', async () => {
    const staff = await call('/functions/v1/leads-api/stats', { headers: { authorization: `Bearer ${await staffToken()}` } });
    expect(staff.status).toBe(200);
    expect((await staff.json()) as Record<string, unknown>).toMatchObject({ total_all_time: 0 });
    const none = await call('/functions/v1/leads-api/stats');
    const expired = await call('/functions/v1/leads-api/stats', { headers: { authorization: `Bearer ${await staffToken({ iat: Math.floor(Date.now() / 1000) - 7200 })}` } });
    expect(none.status).toBe(401);
    expect([expired.status, await expired.text()]).toEqual([401, await none.text()]);
  });
});

describe('one session checker per isolate (auth and the other surfaces)', () => {
  it('sign-up, a REST read with the new session, logout, then the same token is refused at once', async () => {
    const e = env();
    const signup = await call('/auth/v1/signup', { method: 'POST', headers: { ...anonHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'new.user@example.test', password: 'pass-word-1' }) }, e);
    expect(signup.status).toBe(200);
    const session = (await signup.json()) as { access_token: string; user: { id: string } };
    const bearer = { ...anonHeaders, authorization: `Bearer ${session.access_token}` };
    const before = await call('/rest/v1/customers?select=user_id', { headers: bearer }, e);
    expect(before.status).toBe(200);
    const out = await call('/auth/v1/logout?scope=global', { method: 'POST', headers: bearer }, e);
    expect(out.status).toBe(204);
    const after = await call('/rest/v1/customers?select=user_id', { headers: bearer }, e);
    expect([after.status, ((await after.json()) as Record<string, unknown>).message]).toEqual([401, 'JWT session revoked']);
  });
});

describe('public quote limiter (F7-12)', () => {
  it('an anonymous create_public_rfq over DATA_RATE_LIMIT_PUBLIC is 429 PGRST429 with nothing written; the key is rfq:<ip>', async () => {
    const keys: string[] = [];
    const limiter = { limit: async ({ key }: { key: string }) => (keys.push(key), { success: false }) } as unknown as RateLimit;
    const r = await call('/rest/v1/rpc/create_public_rfq', {
      method: 'POST',
      headers: { ...anonHeaders, 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7' },
      body: JSON.stringify({ p_payload: { company_name: 'Example Ltd', parts: [] } }),
    }, env({ DATA_RATE_LIMIT_PUBLIC: limiter }));
    expect([r.status, r.headers.get('retry-after'), await r.json()]).toEqual([429, '60', { code: 'PGRST429', details: null, hint: null, message: 'Too many requests' }]);
    expect(keys).toEqual(['rfq:203.0.113.7']);
    expect(sqlite.rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 0 }]);
  });

  it('within the limit (or without the binding) the call goes through', async () => {
    const limiter = { limit: async () => ({ success: true }) } as unknown as RateLimit;
    for (const e of [env({ DATA_RATE_LIMIT_PUBLIC: limiter }), env()]) {
      const r = await call('/rest/v1/rpc/create_public_rfq', {
        method: 'POST',
        headers: { ...anonHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ p_payload: { company_name: 'Example Ltd', contact_email: 'buyer@example.test', parts: [] } }),
      }, e);
      expect(r.status).toBe(200);
    }
    expect(sqlite.rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 2 }]);
  });
});

describe('new-request notifications (rebuild Phase 1)', () => {
  it('a successful create_public_rfq sends the admin alert and the customer confirmation after the answer', async () => {
    const sent: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith('/emails')) sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ id: 'p1' }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const ctx = testContext();
    const r = await handleDataPlane(new Request(`${BASE}/rest/v1/rpc/create_public_rfq`, {
      method: 'POST',
      headers: { ...anonHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ p_payload: { company_name: 'Example Ltd', contact_email: 'buyer@example.test', language: 'de', parts: [] } }),
    }), env({ RESEND_API_KEY: 'k'.repeat(20) }), ctx);
    expect(r.status).toBe(200);
    await Promise.all((ctx as unknown as { pending: Promise<unknown>[] }).pending);
    expect(sent.map((m) => m.to)).toEqual([['info@micronshub.eu'], ['buyer@example.test']]);
    vi.unstubAllGlobals();
  });

  it('a refused create_public_rfq sends nothing; it only adds one to the counter of failed form calls (roadmap WP 1.7)', async () => {
    resetFormErrors();
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    const ctx = testContext();
    const r = await handleDataPlane(new Request(`${BASE}/rest/v1/rpc/create_public_rfq`, {
      method: 'POST',
      headers: { ...anonHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ p_payload: { parts: [] } }),
    }), env({ RESEND_API_KEY: 'k'.repeat(20) }), ctx);
    expect(r.status).toBeGreaterThanOrEqual(400);
    const { pending } = ctx as unknown as { pending: Promise<unknown>[] };
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(sqlite.rows('SELECT form, reason, count FROM form_errors')).toEqual([{ form: 'quote', reason: 'refused', count: 1 }]);
    expect(fetched).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('503 answers (§4.14)', () => {
  it('without the DB binding every surface answers its 503 body', async () => {
    const e = env({ DB: undefined });
    const rest = await call('/rest/v1/articles', { headers: anonHeaders }, e);
    expect([rest.status, await rest.json()]).toEqual([503, { code: 'PGRST000', details: null, hint: null, message: 'Database temporarily unavailable' }]);
    const auth = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: '{}' }, e);
    expect([auth.status, ((await auth.json()) as Record<string, unknown>).code, auth.headers.get('x-supabase-api-version')]).toEqual([503, 'unexpected_failure', '2024-01-01']);
    const storage = await call('/storage/v1/bucket', {}, e);
    expect([storage.status, await storage.json()]).toEqual([503, { statusCode: '503', error: 'Unavailable', message: 'Temporarily unavailable' }]);
    const fn = await call('/functions/v1/leads-api', {}, e);
    expect([fn.status, await fn.json()]).toEqual([503, { error: 'Temporarily unavailable' }]);
  });

  it('a throw anywhere on the way is caught at the top: the surface 503, never 500, and one log line', async () => {
    const e = env();
    Object.defineProperty(e, 'DB', { get() { throw new Error('binding failure'); } });
    for (const [path, body] of [
      ['/rest/v1/articles', { code: 'PGRST000', details: null, hint: null, message: 'Database temporarily unavailable' }],
      ['/auth/v1/user', { code: 'unexpected_failure', error_code: 'unexpected_failure', msg: 'Temporary failure, please retry', message: 'Temporary failure, please retry' }],
      ['/storage/v1/object/public/sitemaps/a.xml', { statusCode: '503', error: 'Unavailable', message: 'Temporarily unavailable' }],
      ['/functions/v1/leads-api', { error: 'Temporarily unavailable' }],
    ] as const) {
      const r = await call(path, { headers: anonHeaders }, e);
      expect([r.status, await r.json()]).toEqual([503, body]);
    }
    expect(logs.filter((l) => / - - 503 \d+$/.test(l)).map((l) => l.split(' ').slice(0, 3).join(' '))).toEqual([
      '[microns-ops] data rest',
      '[microns-ops] data auth',
      '[microns-ops] data storage',
      '[microns-ops] data functions',
    ]);
  });
});

describe('routing details', () => {
  it('/realtime/v1 and other paths are 404 on ops (the site serves the Realtime stub); /__t2/data without T2_DATA_ADMIN is 404', async () => {
    for (const path of ['/realtime/v1/websocket', '/rest', '/api/x', '/__t2/data']) {
      const r = await call(path, { method: 'POST' });
      expect([r.status, await r.text()]).toEqual([404, '']);
    }
  });

  it('logs one line per request with the surface, the table or function, method, status and time; never a value', async () => {
    await call('/rest/v1/customers?select=id&email=eq.person%40example.test', { headers: anonHeaders });
    await call('/rest/v1/rpc/my_rfq_ids', { method: 'POST', headers: anonHeaders, body: '{}' });
    await call('/storage/v1/object/public/sitemaps/private-name.xml', {}, env({ STORAGE_FILES: new FakeR2Bucket() as unknown as R2Bucket }));
    await call('/functions/v1/leads-api/stats');
    await call('/auth/v1/health');
    await call('/rest/v1/person%40example.test', { headers: anonHeaders });
    const lines = logs.filter((l) => l.startsWith('[microns-ops] data '));
    expect(lines.map((l) => l.replace(/ \d+$/, ' <ms>'))).toEqual([
      '[microns-ops] data rest customers GET 200 <ms>',
      '[microns-ops] data rest rpc/my_rfq_ids POST 401 <ms>',
      '[microns-ops] data storage object/public GET 400 <ms>',
      '[microns-ops] data functions leads-api GET 401 <ms>',
      '[microns-ops] data auth health GET 200 <ms>',
      '[microns-ops] data rest ? GET 404 <ms>',
    ]);
    expect(logs.join('\n')).not.toMatch(/example\.test|private-name|%40/);
  });
});
