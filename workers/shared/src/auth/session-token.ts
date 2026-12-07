// Access tokens of the data plane and the cached session check (PHASE7_SPEC.md §4.9.2, §4.9.6, D7-9).
//
// Rules
//   - Access tokens are HS256 JWTs signed with AUTH_JWT_SECRET; the header is {"alg":"HS256","typ":"JWT"} without a
//     kid, the parts are base64url without padding (jose). Only HS256 is accepted on verification; the algorithm is
//     never taken from the token.
//   - A token is valid when the signature matches, `iss` is the issuer (`${SITE_ORIGIN}/auth/v1`), `aud` is
//     `authenticated`, `role` is `authenticated`, `sub` and `session_id` are UUIDs and `exp` is after now (no
//     leeway). A valid token is accepted only while its session is active (SessionChecker).
//   - Session check: active = an auth_sessions row with revoked_at NULL and not_after in the future whose user has
//     deleted_at NULL (a NULL not_after is not in the future: such a session is refused). 'active' and 'revoked'
//     answers are cached per isolate, keyed by session id, for
//     min(ttlMs, time left until not_after) (BA7-4), the TTL counted from the start of the read; 'unavailable' is
//     never cached; invalidate() drops entries at once, also over a check that is still running.
//   - Only settled answers are shared between requests. A check that misses the cache runs its own read and awaits
//     only that read, never a read another request started: in workerd a pending read belongs to the request that
//     started it, and awaiting it from another request can hang or be cancelled with it. Reads of one session may
//     overlap; an answer never replaces a cached answer whose read started later.
//   - One checker per isolate: the ops data-plane app builds one and hands it to the auth surface, the principal
//     resolution and the function handlers; the site builds its own (site/src/auth/supabase-jwt.ts).
// SessionChecker and SessionState are defined in data/types.ts and re-exported here and by data/principal.ts (BA7-3).

import { compactVerify, errors as joseErrors, SignJWT } from 'jose';
import { ACCESS_TOKEN_TTL_SEC, SESSION_CACHE_MAX_ENTRIES, SESSION_CACHE_TTL_MS } from '../data/constants';
import type { SessionChecker, SessionState, SqlDriver, SqlStatement, SqlValue } from '../data/types';

export type { SessionChecker, SessionState } from '../data/types';

export interface AccessClaims { sub: string; email: string | null; sessionId: string; exp: number; iat: number }

export type AccessCheck = { ok: true; claims: AccessClaims } | { ok: false; reason: 'malformed' | 'signature' | 'claims' | 'expired' };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMPACT_JWS_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const encoder = new TextEncoder();

function hmacKey(secret: string): Uint8Array {
  return encoder.encode(secret);
}

function hasAudience(aud: unknown, wanted: string): boolean {
  return aud === wanted || (Array.isArray(aud) && aud.includes(wanted));
}

function finiteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** HS256 with `secret`; `iss` = issuer, `aud` = authenticated, `exp` > nowSec (no leeway), `sub` and `session_id` UUIDs. */
export async function verifyAccessToken(token: string, o: { secret: string; issuer: string; nowSec: number }): Promise<AccessCheck> {
  if (typeof token !== 'string' || !COMPACT_JWS_RE.test(token)) return { ok: false, reason: 'malformed' };
  if (!o.secret) return { ok: false, reason: 'signature' };
  let payloadBytes: Uint8Array;
  try {
    const verified = await compactVerify(token, hmacKey(o.secret), { algorithms: ['HS256'] });
    payloadBytes = verified.payload;
  } catch (error) {
    if (error instanceof joseErrors.JWSSignatureVerificationFailed) return { ok: false, reason: 'signature' };
    return { ok: false, reason: 'malformed' };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(payloadBytes));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, reason: 'malformed' };
  const c = payload as Record<string, unknown>;
  if (c.iss !== o.issuer || !hasAudience(c.aud, 'authenticated') || c.role !== 'authenticated') return { ok: false, reason: 'claims' };
  if (typeof c.sub !== 'string' || !UUID_RE.test(c.sub)) return { ok: false, reason: 'claims' };
  if (typeof c.session_id !== 'string' || !UUID_RE.test(c.session_id)) return { ok: false, reason: 'claims' };
  if (!finiteNumber(c.exp) || !finiteNumber(c.iat)) return { ok: false, reason: 'claims' };
  if (c.exp <= o.nowSec) return { ok: false, reason: 'expired' };
  const email = typeof c.email === 'string' && c.email ? c.email : null;
  return { ok: true, claims: { sub: c.sub.toLowerCase(), email, sessionId: c.session_id.toLowerCase(), exp: c.exp, iat: c.iat } };
}

export interface AccessTokenInput {
  sub: string;
  email: string;
  sessionId: string;
  appMetadata: Record<string, unknown>;
  userMetadata: Record<string, unknown>;
  /** How the session was authenticated (auth_sessions.amr) and when (seconds since the epoch). */
  amr: { method: string; timestamp: number };
  /** Issue time, seconds since the epoch. */
  iat: number;
}

/**
 * Signs an access token with the claim set of §4.9.2 (the shape of a GoTrue token, wire §1.5): `exp` = `iat` +
 * 3,600 s. The payload keys are written in a fixed order.
 */
export async function signAccessToken(input: AccessTokenInput, o: { secret: string; issuer: string }): Promise<{ token: string; exp: number }> {
  if (!o.secret) throw new Error('signAccessToken: no signing secret');
  const exp = input.iat + ACCESS_TOKEN_TTL_SEC;
  const payload = {
    iss: o.issuer,
    sub: input.sub,
    aud: 'authenticated',
    exp,
    iat: input.iat,
    email: input.email,
    phone: '',
    app_metadata: input.appMetadata,
    user_metadata: input.userMetadata,
    role: 'authenticated',
    aal: 'aal1',
    amr: [{ method: input.amr.method, timestamp: input.amr.timestamp }],
    session_id: input.sessionId,
    is_anonymous: false,
  };
  const token = await new SignJWT(payload).setProtectedHeader({ alg: 'HS256', typ: 'JWT' }).sign(hmacKey(o.secret));
  return { token, exp };
}

// ----- Session checker -----

type Query = (stmt: SqlStatement) => Promise<Array<Record<string, SqlValue>>>;

function isD1(db: D1Database | SqlDriver): db is D1Database {
  return typeof (db as D1Database).prepare === 'function';
}

function queryOf(db: D1Database | SqlDriver): Query {
  if (isD1(db)) {
    return async (stmt) => {
      const result = await db.prepare(stmt.sql).bind(...stmt.params).all<Record<string, SqlValue>>();
      return result.results ?? [];
    };
  }
  return async (stmt) => (await db.all(stmt)).rows;
}

const SESSION_SQL = 'SELECT s.not_after AS not_after, s.revoked_at AS revoked_at, u.deleted_at AS deleted_at '
  + 'FROM auth_sessions s JOIN auth_users u ON u.id = s.user_id WHERE s.id = ? AND s.user_id = ?';

/** A settled answer. `read` is the number of the read it came from (reads are numbered in the order they start). */
interface CacheEntry { uid: string; state: 'active' | 'revoked'; expiresMs: number; read: number }

/**
 * active = auth_sessions row with revoked_at IS NULL and not_after > now, joined to auth_users with deleted_at IS NULL.
 * An 'active' or 'revoked' answer is cached per isolate, keyed by session id, for min(ttlMs, time left until the
 * session's not_after) (BA7-4: check() takes no token `exp`; a token's own expiry is refused by verifyAccessToken
 * before the check, so the session end is the bound that matters), the TTL counted from the start of the read;
 * 'unavailable' is never cached; invalidate() drops entries at once. `nowMs` is a test seam (default Date.now, BA7-4).
 * Only settled answers are shared: a cache miss runs its own read and awaits only that read, never a read started by
 * another call (another request may have started it, and a pending read belongs to the request that started it).
 * One checker per isolate: the ops data-plane app builds one and hands it to handleAuth, resolvePrincipal and the
 * function handlers (FnContext.sessions, BA7-2), which build the auth core from it; the site builds its own.
 */
export function d1SessionChecker(
  db: D1Database | SqlDriver,
  o?: { ttlMs?: number /* 60,000 */; maxEntries?: number /* 1,000 */; nowMs?: () => number },
): SessionChecker {
  const query = queryOf(db);
  const ttlMs = o?.ttlMs ?? SESSION_CACHE_TTL_MS;
  const maxEntries = Math.max(1, o?.maxEntries ?? SESSION_CACHE_MAX_ENTRIES);
  const nowMs = o?.nowMs ?? Date.now;
  const cache = new Map<string, CacheEntry>();
  // Every read gets the next number when it starts.
  let reads = 0;
  // The number of the last read started before the latest invalidate(): such a read never caches its answer (it may
  // have read the row before the revocation was written).
  let invalidatedThrough = 0;

  const remember = (sessionId: string, entry: CacheEntry, now: number): void => {
    if (entry.read <= invalidatedThrough || entry.expiresMs <= now) return;
    // Reads of one session can overlap and settle in any order: an older read never replaces a newer answer.
    const current = cache.get(sessionId);
    if (current && current.read > entry.read) return;
    cache.delete(sessionId);
    while (cache.size >= maxEntries) {
      const oldest = cache.keys().next();
      if (oldest.done) break;
      cache.delete(oldest.value);
    }
    cache.set(sessionId, entry);
  };

  const load = async (sessionId: string, uid: string): Promise<SessionState> => {
    const read = ++reads;
    // The TTL counts from the start of the read, so a cached answer is never older than ttlMs however long the read took.
    const startedMs = nowMs();
    let rows: Array<Record<string, SqlValue>>;
    try {
      rows = await query({ sql: SESSION_SQL, params: [sessionId, uid] });
    } catch {
      return 'unavailable';
    }
    const now = nowMs();
    const row = rows[0];
    let state: 'active' | 'revoked' = 'revoked';
    let expiresMs = startedMs + ttlMs;
    // `not_after > now` is false for a NULL not_after (as in SQL): a session without an end is never active.
    if (row && row.revoked_at === null && row.deleted_at === null && typeof row.not_after === 'string') {
      const notAfterMs = Date.parse(row.not_after);
      if (Number.isFinite(notAfterMs) && notAfterMs > now) {
        state = 'active';
        expiresMs = Math.min(expiresMs, notAfterMs);
      }
    }
    remember(sessionId, { uid, state, expiresMs, read }, now);
    return state;
  };

  return {
    async check(sessionId: string, uid: string): Promise<SessionState> {
      const cached = cache.get(sessionId);
      if (cached) {
        if (cached.expiresMs <= nowMs()) cache.delete(sessionId);
        else if (cached.uid === uid) return cached.state;
      }
      // No pending read is shared: this call awaits only the read it starts here.
      return load(sessionId, uid);
    },
    invalidate(sessionIds: readonly string[]): void {
      if (!sessionIds.length) return;
      invalidatedThrough = reads;
      for (const id of sessionIds) cache.delete(id);
    },
  };
}
