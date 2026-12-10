// Site adapter in local mode (§4.9.6, extension point §3.3 row 2): with AUTH_JWT_SECRET and DB bound the bearer is
// verified in the site Worker; with either missing the unchanged remote check runs.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signAccessToken } from '../../shared/src/auth/session-token';
import { resetSupabaseJwtCache } from '../../shared/src/auth/supabase-jwt';
import { mintSupabaseJwt, nowSec } from '../../shared/test/helpers/jwt';
import { siteLocalAuth, userAuth } from '../src/auth/supabase-jwt';
import { makeEnv, SUPABASE_URL } from './gate-support';

const SECRET = ['site', 'local', 'test', 'value', 'not', 'secret'].join('-');
const ISSUER = 'https://www.micronshub.eu/auth/v1';
const UID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const SID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

interface SessionFixture { user_id: string; not_after: string | null; revoked_at: string | null; deleted_at: string | null }

/** An in-memory D1Database for the two reads of local mode (session state, roles); `fail` makes every query throw. */
function fakeD1(): { d1: D1Database; db: { sessions: Map<string, SessionFixture>; roles: Map<string, string[]> }; state: { fail: boolean; queries: number } } {
  const db = { sessions: new Map<string, SessionFixture>(), roles: new Map<string, string[]>() };
  const state = { fail: false, queries: 0 };
  const answer = (sql: string, params: unknown[]): object[] => {
    if (/FROM auth_sessions s JOIN auth_users u ON u\.id = s\.user_id WHERE s\.id = \? AND s\.user_id = \?/.test(sql)) {
      const s = db.sessions.get(String(params[0]));
      return s && s.user_id === params[1] ? [{ not_after: s.not_after, revoked_at: s.revoked_at, deleted_at: s.deleted_at }] : [];
    }
    if (sql === 'SELECT role FROM user_roles WHERE user_id = ?') return (db.roles.get(String(params[0])) ?? []).map((role) => ({ role }));
    throw new Error(`unexpected query: ${sql}`);
  };
  const d1 = {
    prepare(sql: string) {
      return {
        bind(...params: unknown[]) {
          return {
            async all() {
              state.queries++;
              if (state.fail) throw new Error('D1_ERROR: Network connection lost.');
              return { results: answer(sql, params), success: true, meta: {} };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  return { d1, db, state };
}

function seed(db: ReturnType<typeof fakeD1>['db'], roles: string[], revoked = false): void {
  db.sessions.set(SID, { user_id: UID, not_after: '2099-01-01T00:00:00+00:00', revoked_at: revoked ? '2026-01-01T00:00:00+00:00' : null, deleted_at: null });
  db.roles.set(UID, roles);
}

async function accessToken(secret = SECRET): Promise<string> {
  const { token } = await signAccessToken({
    sub: UID, email: 'staff@example.test', sessionId: SID, appMetadata: {}, userMetadata: {}, amr: { method: 'password', timestamp: nowSec() }, iat: nowSec(),
  }, { secret, issuer: ISSUER });
  return token;
}

function request(token: string): Request {
  return new Request('https://www.micronshub.eu/api/emails', { headers: { authorization: `Bearer ${token}` } });
}

let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetSupabaseJwtCache();
  fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    return path === '/auth/v1/user' ? Response.json({ id: UID, email: 'staff@example.test' }) : Response.json([{ role: 'admin' }]);
  });
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('userAuth local mode', () => {
  it('verifies locally when AUTH_JWT_SECRET and DB are bound: roles from user_roles, no network call', async () => {
    const { d1, db } = fakeD1();
    seed(db, ['sales_rep']);
    const env = makeEnv({ AUTH_JWT_SECRET: SECRET, DB: d1 } as Record<string, unknown>);
    const token = await accessToken();
    expect(await userAuth(request(token), env)).toEqual({
      kind: 'user', token, principal: { class: 'STAFF', uid: UID, roles: ['sales_rep'], email: 'staff@example.test' },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a partner role maps to PARTNER and no role to CUSTOMER', async () => {
    const partner = fakeD1();
    seed(partner.db, ['partner_seller']);
    const result = await userAuth(request(await accessToken()), makeEnv({ AUTH_JWT_SECRET: SECRET, DB: partner.d1 } as Record<string, unknown>));
    expect(result).toMatchObject({ kind: 'user', principal: { class: 'PARTNER', roles: ['partner_seller'] } });
    resetSupabaseJwtCache();
    const customer = fakeD1();
    seed(customer.db, []);
    const none = await userAuth(request(await accessToken()), makeEnv({ AUTH_JWT_SECRET: SECRET, DB: customer.d1 } as Record<string, unknown>));
    expect(none).toMatchObject({ kind: 'user', principal: { class: 'CUSTOMER', roles: [] } });
  });

  it('a revoked session or another signing secret is invalid (401)', async () => {
    const { d1, db } = fakeD1();
    seed(db, ['admin'], true);
    const env = makeEnv({ AUTH_JWT_SECRET: SECRET, DB: d1 } as Record<string, unknown>);
    expect(await userAuth(request(await accessToken()), env)).toEqual({ kind: 'invalid' });
    expect(await userAuth(request(await accessToken(`${SECRET}-other`)), env)).toEqual({ kind: 'invalid' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a D1 failure is unavailable (503), not a refusal', async () => {
    const { d1, db, state } = fakeD1();
    seed(db, ['admin']);
    state.fail = true;
    expect(await userAuth(request(await accessToken()), makeEnv({ AUTH_JWT_SECRET: SECRET, DB: d1 } as Record<string, unknown>))).toEqual({ kind: 'unavailable' });
  });

  it('without either binding the remote check runs unchanged', async () => {
    const { d1 } = fakeD1();
    const token = await mintSupabaseJwt({ sub: UID, email: 'staff@example.test' });
    for (const extra of [{}, { AUTH_JWT_SECRET: SECRET }, { DB: d1 }]) {
      resetSupabaseJwtCache();
      fetchSpy.mockClear();
      expect(await userAuth(request(token), makeEnv(extra as Record<string, unknown>))).toMatchObject({ kind: 'user', principal: { class: 'ADMIN', uid: UID } });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(`${SUPABASE_URL}/auth/v1/user`);
    }
  });

  it('no bearer is none, in both modes', async () => {
    const { d1 } = fakeD1();
    const plain = new Request('https://www.micronshub.eu/api/emails');
    expect(await userAuth(plain, makeEnv({ AUTH_JWT_SECRET: SECRET, DB: d1 } as Record<string, unknown>))).toEqual({ kind: 'none' });
    expect(await userAuth(plain, makeEnv())).toEqual({ kind: 'none' });
  });
});

describe('siteLocalAuth', () => {
  it('takes the issuer from SITE_ORIGIN and keeps one session checker per D1 binding', () => {
    const { d1 } = fakeD1();
    const env = makeEnv({ AUTH_JWT_SECRET: SECRET, DB: d1, SITE_ORIGIN: 'https://www.micronshub.eu/' } as Record<string, unknown>);
    const a = siteLocalAuth(env);
    const b = siteLocalAuth(env);
    expect(a?.issuer).toBe(ISSUER);
    expect(a?.jwtSecret).toBe(SECRET);
    expect(a?.sessions).toBe(b?.sessions);
    expect(siteLocalAuth(makeEnv({ AUTH_JWT_SECRET: SECRET, DB: fakeD1().d1 } as Record<string, unknown>))?.sessions).not.toBe(a?.sessions);
    expect(siteLocalAuth(makeEnv())).toBeUndefined();
  });
});
