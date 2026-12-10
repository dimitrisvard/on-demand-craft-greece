// Principal of a data-plane request: service (in-process only), anon or a verified user (PHASE7_SPEC.md §4.5, F7-5).
//
// Resolution order
//   1. In-process only (`inProcessServiceKey` set): the F7-5 rule (key of at least 32 characters, constant-time equal
//      `apikey`, `Authorization` absent or `Bearer <the same key>`) gives the service principal. A user bearer next to
//      the service apikey continues at 3, as PostgREST takes the role from the bearer. The public plane never passes
//      a key, so it never grants service, whatever the request carries.
//   2. No `Authorization`, a bearer equal to the `apikey` value, a bearer that is not three base64url segments, or a
//      JWT whose payload `role` is not `authenticated` → anon (the public anon key, a legacy anon JWT, an API key).
//   3. A JWT with `role: 'authenticated'` → HS256 with AUTH_JWT_SECRET (missing secret → 503 PGRST000), `iss` = the
//      issuer, `aud` = authenticated, `exp` > now (no leeway), `sub` and `session_id` UUIDs; then the session must
//      be active (SessionChecker, cached per isolate). Bad signature or claims → 401 PGRST301 `invalid JWT`; expired
//      → 401 PGRST301 `JWT expired`; revoked session → 401 PGRST301 `JWT session revoked`; session check unavailable
//      → 503 PGRST000.
// The result carries no token, claim value or header; callers log the outcome only.

import { verifyAccessToken } from '../auth/session-token';
import { isServiceRequest } from './inprocess';
import type { DataPrincipal, SessionChecker, SessionState } from './types';

// §4.5 declares these here; they live in types.ts so the auth package shares them without importing this module (BA7-3).
export type { SessionChecker, SessionState } from './types';

export interface ResolveOptions {
  jwtSecret: string | undefined;
  issuer: string;
  sessions: SessionChecker;
  /** undefined on the public plane (F7-5). */
  inProcessServiceKey: string | undefined;
}

export type ResolveResult =
  | { ok: true; principal: DataPrincipal }
  | { ok: false; status: 401 | 503; code: 'PGRST301' | 'PGRST000'; message: string };

const ANON: ResolveResult = Object.freeze({ ok: true, principal: Object.freeze({ kind: 'anon' }) as DataPrincipal }) as ResolveResult;
const SERVICE: ResolveResult = Object.freeze({ ok: true, principal: Object.freeze({ kind: 'service' }) as DataPrincipal }) as ResolveResult;

const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function refused(message: string): ResolveResult {
  return { ok: false, status: 401, code: 'PGRST301', message };
}

function unavailable(): ResolveResult {
  return { ok: false, status: 503, code: 'PGRST000', message: 'Database temporarily unavailable' };
}

/** The bearer of `Authorization: Bearer <token>`, or null for a missing or other header. */
function bearerOf(headers: Headers): string | null {
  const value = headers.get('authorization');
  if (value === null) return null;
  const match = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(value);
  return match ? match[1] : null;
}

/** The `role` claim of an unverified JWT payload, or null when the payload is not a JSON object. */
function unverifiedRole(token: string): unknown {
  const segment = token.split('.')[1];
  try {
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (segment.length % 4)) % 4);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const payload = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes)) as unknown;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return (payload as Record<string, unknown>).role ?? null;
  } catch {
    return null;
  }
}

/**
 * True when the request carries a bearer that step 3 has to verify (a JWT whose unverified payload says
 * `role: authenticated`, other than the apikey value); false for every bearer that resolves to anon (step 2).
 * The site uses it to forward user-bearer work to ops when it cannot verify locally (§4.13, F7-14).
 */
export function hasUserBearer(headers: Headers): boolean {
  const token = bearerOf(headers);
  if (token === null || token === headers.get('apikey') || !JWT_SHAPE.test(token)) return false;
  return unverifiedRole(token) === 'authenticated';
}

export async function resolvePrincipal(headers: Headers, o: ResolveOptions): Promise<ResolveResult> {
  if (o.inProcessServiceKey !== undefined && isServiceRequest(headers, o.inProcessServiceKey)) return SERVICE;
  if (!hasUserBearer(headers)) return ANON;
  const token = bearerOf(headers) as string;
  if (!o.jwtSecret) return unavailable();
  const check = await verifyAccessToken(token, { secret: o.jwtSecret, issuer: o.issuer, nowSec: Math.floor(Date.now() / 1000) });
  if (!check.ok) return refused(check.reason === 'expired' ? 'JWT expired' : 'invalid JWT');
  let state: SessionState;
  try {
    state = await o.sessions.check(check.claims.sessionId, check.claims.sub);
  } catch {
    return unavailable();
  }
  if (state === 'unavailable') return unavailable();
  if (state !== 'active') return refused('JWT session revoked');
  return { ok: true, principal: { kind: 'user', uid: check.claims.sub, email: check.claims.email, sessionId: check.claims.sessionId } };
}
