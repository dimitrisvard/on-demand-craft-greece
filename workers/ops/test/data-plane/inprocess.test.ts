// In-process data access of microns-ops (src/data-plane/inprocess.ts), PHASE7_SPEC.md §4.13, D7-5 and F7-5: the
// in-process and legacy origins reach the data-plane app without a network call, as the service principal only
// with the Worker's in-process key; other URLs reach the given fallback; the MCP tools' supabase-js client works
// over this seam; the module-scope interceptor does nothing outside workerd.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signAccessToken } from '../../../shared/src/auth/session-token';
import { INTERNAL_DATA_ORIGIN, LEGACY_DATA_ORIGINS } from '../../../shared/src/data/constants';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { createOpsDataFetch, installOpsData } from '../../src/data-plane/inprocess';
import { serviceSupabase } from '../../src/mcp/context';
import { opsEnv } from '../helpers/ops';

const KEY = 'i'.repeat(20) + 'n'.repeat(20);
const SECRET = ['ops', 'inprocess', 'test', 'value'].join('-');
const UID = '6a000000-0000-4000-8000-000000000001';
const SID = '6b000000-0000-4000-8000-000000000001';

let sqlite: SqliteD1;

beforeEach(() => {
  sqlite = createSqliteDriver();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

function env(o: Partial<DataPlaneEnv> = {}): DataPlaneEnv {
  return { ...opsEnv({ SUPABASE_URL: INTERNAL_DATA_ORIGIN, SUPABASE_SERVICE_ROLE_KEY: KEY }), DB: sqlite.d1, AUTH_JWT_SECRET: SECRET, ...o } as DataPlaneEnv;
}

function network(): { fetch: typeof fetch; urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    fetch: (async (input: RequestInfo | URL) => {
      urls.push(input instanceof Request ? input.url : String(input));
      return new Response('{}', { status: 200 });
    }) as typeof fetch,
  };
}

describe('createOpsDataFetch', () => {
  it('the in-process key reaches server tables as the service principal; the legacy origin is answered the same way', async () => {
    const net = network();
    const f = createOpsDataFetch(env(), net.fetch);
    const headers = { apikey: KEY, authorization: `Bearer ${KEY}` };
    const a = await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/tenders?select=id`, { headers });
    const b = await f(`${LEGACY_DATA_ORIGINS[0]}/rest/v1/feature_flags?select=key&key=eq.agent.ops_digest`, { headers });
    expect([a.status, await a.json()]).toEqual([200, []]);
    expect([b.status, await b.json()]).toEqual([200, [{ key: 'agent.ops_digest' }]]);
    expect(net.urls).toEqual([]);
  });

  it('without the key the call is resolved as on the public plane; other URLs go to the fallback', async () => {
    const net = network();
    const f = createOpsDataFetch(env(), net.fetch);
    const anon = await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/tenders?select=id`, { headers: { apikey: 'microns-public-anon-key' } });
    expect(anon.status).toBe(401);
    await f('https://api.example.test/v1/thing');
    expect(net.urls).toEqual(['https://api.example.test/v1/thing']);
  });

  it('the service apikey with a user bearer is that user (as api/_lib/admin-auth.js pairs them); /auth/v1/user answers in-process', async () => {
    const later = new Date(Date.now() + 86_400_000).toISOString().replace('Z', '+00:00');
    sqlite.exec(`INSERT INTO auth_users (id, email, encrypted_password, created_at, updated_at) VALUES ('${UID}', 'member@example.test', 'x', '2026-12-01T00:00:00+00:00', '2026-12-01T00:00:00+00:00')`);
    sqlite.exec(`INSERT INTO auth_sessions (id, user_id, created_at, not_after) VALUES ('${SID}', '${UID}', '2026-12-01T00:00:00+00:00', '${later}')`);
    sqlite.exec(`INSERT INTO user_roles (user_id, role) VALUES ('${UID}', 'accountant')`);
    const iat = Math.floor(Date.now() / 1000);
    const { token } = await signAccessToken(
      { sub: UID, email: 'member@example.test', sessionId: SID, appMetadata: {}, userMetadata: {}, amr: { method: 'password', timestamp: iat }, iat },
      { secret: SECRET, issuer: 'https://www.micronshub.eu/auth/v1' },
    );
    const f = createOpsDataFetch(env());
    const roles = await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/user_roles?select=role`, { headers: { apikey: KEY, authorization: `Bearer ${token}` } });
    expect((await roles.json()) as Record<string, unknown>).toEqual([{ role: 'accountant' }]);
    const server = await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/tenders?select=id`, { headers: { apikey: KEY, authorization: `Bearer ${token}` } });
    expect(server.status).toBe(403);
    const user = await f(`${INTERNAL_DATA_ORIGIN}/auth/v1/user`, { headers: { apikey: KEY, authorization: `Bearer ${token}` } });
    expect([user.status, ((await user.json()) as Record<string, unknown>).id]).toEqual([200, UID]);
  });
});

describe('the MCP tools client (mcp/context.ts serviceSupabase)', () => {
  it('reads and counts through the in-process seam, never the network', async () => {
    const net = network();
    const sb = serviceSupabase(env(), net.fetch);
    const { data, error } = await sb.from('feature_flags').select('key').in('key', ['agent.growth.hn', 'agent.growth.reddit']).order('key');
    expect(error).toBeNull();
    expect(data).toEqual([{ key: 'agent.growth.hn' }, { key: 'agent.growth.reddit' }]);
    const counted = await sb.from('feature_flags').select('*', { count: 'exact', head: true });
    expect([counted.error, counted.count]).toEqual([null, 13]);
    expect(net.urls).toEqual([]);
  });
});

describe('installOpsData', () => {
  it('is a no-op outside workerd (T1 suites keep their own fetch)', () => {
    const before = globalThis.fetch;
    installOpsData();
    expect(globalThis.fetch).toBe(before);
  });
});
