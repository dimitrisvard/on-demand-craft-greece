// Principal resolution (src/data/principal.ts), PHASE7_SPEC.md §4.5 and F7-5: service only in-process under F7-5;
// anon for no bearer, the anon key, non-JWT bearers and JWTs whose role is not `authenticated`; a user only for a
// valid access token of an active session; 401 PGRST301 and 503 PGRST000 answers as listed. Tokens and keys are
// minted at run time; data is synthetic.

import { describe, expect, it } from 'vitest';
import { d1SessionChecker, signAccessToken } from '../../src/auth/session-token';
import { PUBLIC_ANON_KEY } from '../../src/data/constants';
import { resolvePrincipal, type ResolveOptions } from '../../src/data/principal';
import type { SessionChecker, SessionState } from '../../src/data/types';
import { createSqliteDriver } from '../helpers/sqlite-driver';

const SECRET = ['unit', 'test', 'signing', 'value', 'only'].join('-');
const ISSUER = 'https://www.micronshub.eu/auth/v1';
const SERVICE_KEY = 's'.repeat(20) + 'k'.repeat(20);
const UID = '0a000000-0000-4000-8000-000000000001';
const SID = '5e000000-0000-4000-8000-000000000001';
const EMAIL = 'person@example.test';

function checker(state: SessionState | 'throw', calls: Array<[string, string]> = []): SessionChecker {
  return {
    async check(sessionId, uid) {
      calls.push([sessionId, uid]);
      if (state === 'throw') throw new Error('database');
      return state;
    },
    invalidate() {},
  };
}

function options(o: Partial<ResolveOptions> = {}): ResolveOptions {
  return { jwtSecret: SECRET, issuer: ISSUER, sessions: checker('active'), inProcessServiceKey: undefined, ...o };
}

async function token(o: { secret?: string; issuer?: string; iat?: number; sub?: string; sid?: string } = {}): Promise<string> {
  const signed = await signAccessToken(
    {
      sub: o.sub ?? UID,
      email: EMAIL,
      sessionId: o.sid ?? SID,
      appMetadata: { provider: 'email', providers: ['email'] },
      userMetadata: {},
      amr: { method: 'password', timestamp: o.iat ?? Math.floor(Date.now() / 1000) },
      iat: o.iat ?? Math.floor(Date.now() / 1000),
    },
    { secret: o.secret ?? SECRET, issuer: o.issuer ?? ISSUER },
  );
  return signed.token;
}

/** An unsigned JWT-shaped token with the given payload (what an old project key or a forged token looks like). */
function jwtShape(payload: Record<string, unknown>): string {
  const b64 = (v: unknown) => btoa(JSON.stringify(v)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.c2lnbmF0dXJl`;
}

const h = (o: Record<string, string>) => new Headers(o);

describe('resolvePrincipal: service (in-process only, F7-5)', () => {
  it('the in-process key as apikey (no Authorization, or the same key as bearer) is the service principal', async () => {
    const o = options({ inProcessServiceKey: SERVICE_KEY });
    expect(await resolvePrincipal(h({ apikey: SERVICE_KEY }), o)).toEqual({ ok: true, principal: { kind: 'service' } });
    expect(await resolvePrincipal(h({ apikey: SERVICE_KEY, authorization: `Bearer ${SERVICE_KEY}` }), o)).toEqual({ ok: true, principal: { kind: 'service' } });
  });

  it('the public plane never grants service, whatever the request carries', async () => {
    const r = await resolvePrincipal(h({ apikey: SERVICE_KEY, authorization: `Bearer ${SERVICE_KEY}` }), options());
    expect(r).toEqual({ ok: true, principal: { kind: 'anon' } });
  });

  it('a key shorter than 32 characters never grants service', async () => {
    const short = 'x'.repeat(31);
    expect(await resolvePrincipal(h({ apikey: short }), options({ inProcessServiceKey: short }))).toEqual({ ok: true, principal: { kind: 'anon' } });
  });

  it('the service apikey with a user bearer resolves to that user', async () => {
    const r = await resolvePrincipal(h({ apikey: SERVICE_KEY, authorization: `Bearer ${await token()}` }), options({ inProcessServiceKey: SERVICE_KEY }));
    expect(r).toEqual({ ok: true, principal: { kind: 'user', uid: UID, email: EMAIL, sessionId: SID } });
  });

  it('a wrong key is not service', async () => {
    const r = await resolvePrincipal(h({ apikey: `${SERVICE_KEY}x` }), options({ inProcessServiceKey: SERVICE_KEY }));
    expect(r).toEqual({ ok: true, principal: { kind: 'anon' } });
  });
});

describe('resolvePrincipal: anon', () => {
  const anon = { ok: true, principal: { kind: 'anon' } };

  it('no Authorization, the anon key as bearer and apikey, a non-Bearer scheme', async () => {
    expect(await resolvePrincipal(h({}), options())).toEqual(anon);
    expect(await resolvePrincipal(h({ apikey: PUBLIC_ANON_KEY }), options())).toEqual(anon);
    expect(await resolvePrincipal(h({ apikey: PUBLIC_ANON_KEY, authorization: `Bearer ${PUBLIC_ANON_KEY}` }), options())).toEqual(anon);
    expect(await resolvePrincipal(h({ authorization: 'Basic dXNlcjpwdw==' }), options())).toEqual(anon);
  });

  it('a bearer that is not three base64url segments, or a JWT whose role is not authenticated', async () => {
    expect(await resolvePrincipal(h({ authorization: 'Bearer abc.def' }), options())).toEqual(anon);
    expect(await resolvePrincipal(h({ authorization: 'Bearer a.b.c.d' }), options())).toEqual(anon);
    expect(await resolvePrincipal(h({ authorization: 'Bearer a+b.c.d' }), options())).toEqual(anon);
    expect(await resolvePrincipal(h({ authorization: `Bearer ${jwtShape({ role: 'anon', iss: 'supabase' })}` }), options())).toEqual(anon);
    expect(await resolvePrincipal(h({ authorization: `Bearer ${jwtShape({ role: 'service_role' })}` }), options())).toEqual(anon);
    expect(await resolvePrincipal(h({ authorization: 'Bearer bm90.anNvbg.c2ln' }), options())).toEqual(anon);
  });

  it('a JWT bearer equal to the apikey value is anon (the client sends the key as both)', async () => {
    const t = jwtShape({ role: 'authenticated' });
    expect(await resolvePrincipal(h({ apikey: t, authorization: `Bearer ${t}` }), options())).toEqual(anon);
  });
});

describe('resolvePrincipal: users', () => {
  it('a valid access token of an active session is the user; the checker gets (session, uid)', async () => {
    const calls: Array<[string, string]> = [];
    const r = await resolvePrincipal(h({ apikey: PUBLIC_ANON_KEY, authorization: `Bearer ${await token()}` }), options({ sessions: checker('active', calls) }));
    expect(r).toEqual({ ok: true, principal: { kind: 'user', uid: UID, email: EMAIL, sessionId: SID } });
    expect(calls).toEqual([[SID, UID]]);
  });

  it('no signing secret: 503 PGRST000 (the token cannot be checked)', async () => {
    const r = await resolvePrincipal(h({ authorization: `Bearer ${await token()}` }), options({ jwtSecret: undefined }));
    expect(r).toEqual({ ok: false, status: 503, code: 'PGRST000', message: 'Database temporarily unavailable' });
  });

  it('bad signature, wrong issuer or a forged authenticated payload: 401 PGRST301 invalid JWT', async () => {
    const invalid = { ok: false, status: 401, code: 'PGRST301', message: 'invalid JWT' };
    expect(await resolvePrincipal(h({ authorization: `Bearer ${await token({ secret: `${SECRET}-other` })}` }), options())).toEqual(invalid);
    expect(await resolvePrincipal(h({ authorization: `Bearer ${await token({ issuer: 'https://elsewhere.test/auth/v1' })}` }), options())).toEqual(invalid);
    expect(await resolvePrincipal(h({ authorization: `Bearer ${jwtShape({ role: 'authenticated', sub: UID, session_id: SID, aud: 'authenticated', iss: ISSUER, exp: 4102444800, iat: 1 })}` }), options())).toEqual(invalid);
  });

  it('an expired token: 401 PGRST301 JWT expired (no leeway)', async () => {
    const r = await resolvePrincipal(h({ authorization: `Bearer ${await token({ iat: Math.floor(Date.now() / 1000) - 3601 })}` }), options());
    expect(r).toEqual({ ok: false, status: 401, code: 'PGRST301', message: 'JWT expired' });
  });

  it('a revoked session: 401 PGRST301 JWT session revoked; an unavailable or failing check: 503 PGRST000', async () => {
    const t = await token();
    expect(await resolvePrincipal(h({ authorization: `Bearer ${t}` }), options({ sessions: checker('revoked') }))).toEqual({ ok: false, status: 401, code: 'PGRST301', message: 'JWT session revoked' });
    expect(await resolvePrincipal(h({ authorization: `Bearer ${t}` }), options({ sessions: checker('unavailable') }))).toMatchObject({ ok: false, status: 503, code: 'PGRST000' });
    expect(await resolvePrincipal(h({ authorization: `Bearer ${t}` }), options({ sessions: checker('throw') }))).toMatchObject({ ok: false, status: 503, code: 'PGRST000' });
  });

  it('with the D1 session checker: active, then refused at once after a revocation and invalidate() in this isolate', async () => {
    const sqlite = createSqliteDriver();
    try {
      const now = new Date();
      const later = new Date(now.getTime() + 30 * 86_400_000).toISOString().replace('Z', '+00:00');
      sqlite.exec(`INSERT INTO auth_users (id, email, encrypted_password, created_at, updated_at) VALUES ('${UID}', '${EMAIL}', 'not-a-hash', '2026-12-01T00:00:00+00:00', '2026-12-01T00:00:00+00:00')`);
      sqlite.exec(`INSERT INTO auth_sessions (id, user_id, created_at, not_after) VALUES ('${SID}', '${UID}', '2026-12-01T00:00:00+00:00', '${later}')`);
      const sessions = d1SessionChecker(sqlite.driver);
      const headers = h({ authorization: `Bearer ${await token()}` });
      expect(await resolvePrincipal(headers, options({ sessions }))).toMatchObject({ ok: true, principal: { kind: 'user', uid: UID } });
      sqlite.exec(`UPDATE auth_sessions SET revoked_at = '2026-12-06T00:00:00+00:00' WHERE id = '${SID}'`);
      expect(await resolvePrincipal(headers, options({ sessions }))).toMatchObject({ ok: true });
      sessions.invalidate([SID]);
      expect(await resolvePrincipal(headers, options({ sessions }))).toEqual({ ok: false, status: 401, code: 'PGRST301', message: 'JWT session revoked' });
    } finally {
      sqlite.close();
    }
  });
});
