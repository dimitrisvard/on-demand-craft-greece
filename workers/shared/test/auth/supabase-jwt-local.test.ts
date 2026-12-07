// Local mode of verifySupabaseJwt (§4.9.6, extension point §3.3 row 1): the remote path runs unchanged without it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { d1SessionChecker, signAccessToken, type SessionChecker, type SessionState } from '../../src/auth/session-token';
import { resetSupabaseJwtCache, verifySupabaseJwt, type LocalAuthConfig } from '../../src/auth/supabase-jwt';
import type { SqlDriver, SqlResult } from '../../src/data/types';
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

  it('caches a verified result as the remote path does, and asks the session checker again on every hit', async () => {
    const l = local();
    const t = await token();
    await verifySupabaseJwt(t, l.cfg);
    await verifySupabaseJwt(t, l.cfg);
    expect(l.rolesOf).toHaveBeenCalledTimes(1);
    expect(l.check).toHaveBeenCalledTimes(2);
    expect(l.check).toHaveBeenLastCalledWith(SID, UID);
  });

  it('a cached token of a session that is no longer active answers 401 (revoked) or 503 (unavailable) and is dropped', async () => {
    let state: SessionState = 'active';
    const l = local({ state: async () => state });
    const t = await token();
    expect((await verifySupabaseJwt(t, l.cfg)).ok).toBe(true);
    state = 'unavailable';
    expect(await verifySupabaseJwt(t, l.cfg)).toEqual({ ok: false, status: 503, code: 'auth_unavailable' });
    state = 'active';
    expect((await verifySupabaseJwt(t, l.cfg)).ok).toBe(true);
    expect(l.rolesOf).toHaveBeenCalledTimes(2);
    state = 'revoked';
    expect(await verifySupabaseJwt(t, l.cfg)).toEqual({ ok: false, status: 401, code: 'unauthorized' });
    expect(await verifySupabaseJwt(t, l.cfg)).toEqual({ ok: false, status: 401, code: 'unauthorized' });
  });

  it('a revocation reaches every token of the session within the checker TTL, also a token first seen late in that TTL', async () => {
    let clock = Date.parse('2026-12-07T10:00:00Z');
    let revokedAt: string | null = null;
    let reads = 0;
    const driver: SqlDriver = {
      async all(): Promise<SqlResult> {
        reads++;
        return { rows: [{ not_after: '2027-01-01T00:00:00+00:00', revoked_at: revokedAt, deleted_at: null }], changes: 0, lastRowId: null };
      },
      async batch(): Promise<SqlResult[]> {
        throw new Error('not used');
      },
    };
    const sessions = d1SessionChecker(driver, { nowMs: () => clock });
    const config: LocalAuthConfig = { jwtSecret: SECRET, issuer: ISSUER, sessions, rolesOf: async () => ['customer'] };
    const cfg = { supabaseUrl: SUPABASE_URL, anonKey: ANON, nowMs: () => clock, local: config };
    const t0 = clock;
    const iat = Math.floor(t0 / 1000);
    const tokenA = await token({ iat });
    const tokenB = await token({ iat: iat + 1 });

    expect((await verifySupabaseJwt(tokenA, cfg)).ok).toBe(true);
    clock = t0 + 1_000;
    revokedAt = '2026-12-07T10:00:01+00:00'; // revoked by another isolate: this checker is not invalidated
    clock = t0 + 59_000;
    expect((await verifySupabaseJwt(tokenB, cfg)).ok).toBe(true); // still inside the checker's TTL
    expect(reads).toBe(1);
    clock = t0 + 61_000;
    expect(await verifySupabaseJwt(tokenB, cfg)).toEqual({ ok: false, status: 401, code: 'unauthorized' });
    expect(await verifySupabaseJwt(tokenA, cfg)).toEqual({ ok: false, status: 401, code: 'unauthorized' });
    expect(reads).toBe(2);
  });

  it('concurrent verifications of one token each run their own; a pending one is never awaited by another', async () => {
    let reads = 0;
    let releaseFirst!: () => void;
    const firstHeld = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const driver: SqlDriver = {
      async all(): Promise<SqlResult> {
        reads++;
        // The first read settles only when released, as when the request that started it was cancelled mid-read.
        if (reads === 1) await firstHeld;
        return { rows: [{ not_after: '2099-01-01T00:00:00+00:00', revoked_at: null, deleted_at: null }], changes: 0, lastRowId: null };
      },
      async batch(): Promise<SqlResult[]> {
        throw new Error('not used');
      },
    };
    const rolesOf = vi.fn<LocalAuthConfig['rolesOf']>(async () => ['customer']);
    const cfg = { supabaseUrl: SUPABASE_URL, anonKey: ANON, local: { jwtSecret: SECRET, issuer: ISSUER, sessions: d1SessionChecker(driver), rolesOf } };
    const t = await token();
    const first = verifySupabaseJwt(t, cfg);
    for (let i = 0; i < 200 && reads === 0; i++) await new Promise((resolve) => setTimeout(resolve, 1));
    expect(reads).toBe(1);
    const second = verifySupabaseJwt(t, cfg);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'still pending'>((resolve) => { timer = setTimeout(() => resolve('still pending'), 200); });
    const answer = await Promise.race([second, late]);
    clearTimeout(timer);
    expect(answer).toEqual({ ok: true, user: { uid: UID, email: 'staff@example.test', roles: ['customer'] } });
    expect(reads).toBe(2);
    releaseFirst();
    expect(await first).toEqual(answer);
    expect(rolesOf).toHaveBeenCalledTimes(2);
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
