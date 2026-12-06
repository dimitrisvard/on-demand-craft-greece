// Local verification of the data plane's access tokens and the cached session check (PHASE7_SPEC.md §4.9.6).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-5 implements the bodies.
// SessionChecker and SessionState live in data/types.ts and are re-exported here and by data/principal.ts (BA7-3).

import type { SessionChecker, SqlDriver } from '../data/types';

export type { SessionChecker, SessionState } from '../data/types';

export interface AccessClaims { sub: string; email: string | null; sessionId: string; exp: number; iat: number }

export type AccessCheck = { ok: true; claims: AccessClaims } | { ok: false; reason: 'malformed' | 'signature' | 'claims' | 'expired' };

/** HS256 with `secret`; `iss` = issuer, `aud` = authenticated, `exp` > nowSec (no leeway), `sub` and `session_id` UUIDs. */
export async function verifyAccessToken(token: string, o: { secret: string; issuer: string; nowSec: number }): Promise<AccessCheck> {
  throw new Error('not implemented: WP7-5');
}

/**
 * active = auth_sessions row with revoked_at IS NULL and not_after > now, joined to auth_users with deleted_at IS NULL.
 * An 'active' or 'revoked' answer is cached per isolate, keyed by session id, for min(ttlMs, time left until the
 * session's not_after) (BA7-4: check() takes no token `exp`; a token's own expiry is refused by verifyAccessToken
 * before the check, so the session end is the bound that matters); 'unavailable' is never cached; invalidate() drops
 * entries at once. `nowMs` is a test seam (default Date.now, BA7-4).
 * One checker per isolate: the ops data-plane app builds one and hands it to handleAuth, resolvePrincipal and the
 * function handlers (FnContext.sessions, BA7-2), which build the auth core from it; the site builds its own.
 */
export function d1SessionChecker(
  db: D1Database | SqlDriver,
  o?: { ttlMs?: number /* 60,000 */; maxEntries?: number /* 1,000 */; nowMs?: () => number },
): SessionChecker {
  throw new Error('not implemented: WP7-5');
}
