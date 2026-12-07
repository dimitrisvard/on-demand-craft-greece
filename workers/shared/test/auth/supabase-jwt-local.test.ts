// Local mode of verifySupabaseJwt (§4.9.6, extension point §3.3 row 1): the remote path runs unchanged without it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signAccessToken, type SessionChecker, type SessionState } from '../../src/auth/session-token';
import { resetSupabaseJwtCache, verifySupabaseJwt, type LocalAuthConfig } from '../../src/auth/supabase-jwt';
import { mintSupabaseJwt, nowSec } from '../helpers/jwt';

const SECRET = ['local', 'jwt', 'test', 'value', 'not', 'secret'].join('-');
const ISSUER = 'https://www.micronshub.eu/auth/v1';
const UID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const SID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const SUPABASE_URL = 'https://data.microns.internal';
const ANON = 'microns-public-anon-key';

beforeEach(() => resetSupabaseJwtCache());
afterEach(() => vi.restoreAllMocks());

async function token(o: { secret?: string; issuer?: string; iat?: number; sid?: string } = {}): Promise<string> {
  const { token: t } = await signAccessToken({
    sub: UID, email: 'staff@example.test', sessionId: o.sid ?? SID, appMetadata: {}, userMetadata: {},
    amr: { method: 'password', timestamp: nowSec() }, iat: o.iat ?? nowSec(),
  }, { secret: o.secret ?? SECRET, issuer: o.issuer ?? ISSUER });
  return t;
}

function local(o: { state?: SessionState | (() => Promise<SessionState>); roles?: string[] | 'unavailable' | Error } = {}) {
  const check = vi.fn<SessionChecker['check']>(async () => (typeof o.state === 'function' ? o.state() : o.state ?? 'active'));
  const rolesOf = vi.fn<LocalAuthConfig['rolesOf']>(async () => {
    if (o.roles instanceof Error) throw o.roles;
    return o.roles ?? ['sales_rep'];
  });
  const config: LocalAuthConfig = { jwtSecret: SECRET, issuer: ISSUER, sessions: { check, invalidate: vi.fn() }, rolesOf };
  const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}', { status: 500 }));
  return { config, check, rolesOf, fetchImpl, cfg: { supabaseUrl: SUPABASE_URL, anonKey: ANON, fetchImpl, local: config } };
}

describe('verifySupabaseJwt with local', () => {
  it('verifies the token, checks the session and reads roles locally, without a network call', async () => {
    const l = local();
    expect(await verifySupabaseJwt(await token(), l.cfg)).toEqual({ ok: true, user: { uid: UID, email: 'staff@example.test', roles: ['sales_rep'] } });
    expect(l.check).toHaveBeenCalledWith(SID, UID);
    expect(l.rolesOf).toHaveBeenCalledWith(UID);
    expect(l.fetchImpl).not.toHaveBeenCalled();
  });

  it('a revoked session answers 401 unauthorized', async () => {
    const l = local({ state: 'revoked' });
    expect(await verifySupabaseJwt(await token(), l.cfg)).toEqual({ ok: false, status: 401, code: 'unauthorized' });
    expect(l.rolesOf).not.toHaveBeenCalled();
  });

  it('an unavailable session check or role read answers 503 auth_unavailable and is not cached', async () => {
    const t = await token();
    expect(await verifySupabaseJwt(t, local({ state: 'unavailable' }).cfg)).toEqual({ ok: false, status: 503, code: 'auth_unavailable' });
    expect(await verifySupabaseJwt(t, local({ state: () => Promise.reject(new Error('boom')) }).cfg)).toEqual({ ok: false, status: 503, code: 'auth_unavailable' });
    expect(await verifySupabaseJwt(t, local({ roles: 'unavailable' }).cfg)).toEqual({ ok: false, status: 503, code: 'auth_unavailable' });
    expect(await verifySupabaseJwt(t, local({ roles: new Error('boom') }).cfg)).toEqual({ ok: false, status: 503, code: 'auth_unavailable' });
    const ok = local();
    expect((await verifySupabaseJwt(t, ok.cfg)).ok).toBe(true);
    expect(ok.check).toHaveBeenCalledTimes(1);
  });

  it('refuses another signing secret, another issuer and a Supabase-shaped token', async () => {
    for (const t of [await token({ secret: `${SECRET}-x` }), await token({ issuer: 'https://project.supabase.test/auth/v1' }), await mintSupabaseJwt({ sub: UID })]) {
      const l = local();
      expect(await verifySupabaseJwt(t, l.cfg)).toEqual({ ok: false, status: 401, code: 'unauthorized' });
      expect(l.check).not.toHaveBeenCalled();
    }
  });

  it('keeps the pre-check: an expired token never reaches the session check', async () => {
    const l = local();
    expect(await verifySupabaseJwt(await token({ iat: nowSec() - 3600 }), l.cfg)).toEqual({ ok: false, status: 401, code: 'unauthorized' });
    expect(l.check).not.toHaveBeenCalled();
  });

  it('caches a verified result as the remote path does', async () => {
    const l = local();
    const t = await token();
    await verifySupabaseJwt(t, l.cfg);
    await verifySupabaseJwt(t, l.cfg);
    expect(l.check).toHaveBeenCalledTimes(1);
    expect(l.rolesOf).toHaveBeenCalledTimes(1);
  });

  it('without local the remote path runs unchanged', async () => {
    const t = await mintSupabaseJwt({ sub: UID, email: 'staff@example.test' });
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const path = new URL(String(input)).pathname;
      return path === '/auth/v1/user'
        ? Response.json({ id: UID, email: 'staff@example.test' })
        : Response.json([{ role: 'admin' }]);
    });
    expect(await verifySupabaseJwt(t, { supabaseUrl: SUPABASE_URL, anonKey: ANON, fetchImpl })).toEqual({ ok: true, user: { uid: UID, email: 'staff@example.test', roles: ['admin'] } });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
