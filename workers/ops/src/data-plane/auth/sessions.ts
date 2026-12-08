// Sessions, the token grants, logout and bearer authentication (PHASE7_SPEC.md §4.9.2, §4.9.3, F7-15, F7-30).
//
// Rules
//   - A session lives 30 days (not_after), with no inactivity limit; refreshed_at is updated on every refresh.
//   - Refresh tokens are one-time: a successful refresh revokes the presented token and issues a child. A revoked
//     token presented within 10 s of its revocation, while its child is still unrevoked, returns a new access token
//     and the same child (its MAC recomputed). Any other reuse revokes the whole session and its refresh tokens
//     (and drops it from this isolate's session checker) and answers 400 refresh_token_already_used.
//   - Rotation is race-safe without transactions across requests: the child is inserted only while the parent has
//     no child (`INSERT … SELECT … WHERE NOT EXISTS`), so of two concurrent refreshes exactly one rotates and the
//     other takes the reuse path.
//   - Password grant: unknown and known addresses take one bcrypt compare each and give the identical answer;
//     limits by IP and by (e-mail, IP); no lockout. A hash of cost < 10 is replaced in the same batch as the session.
//     The session is created only while the stored hash is still the one the password was checked against (after
//     the rehash of the same batch) and the user is not deleted; the refresh token and last_sign_in_at depend on
//     that session row. Otherwise the answer is 400 invalid_credentials and nothing is written.
//   - Revocation (logout, password change, setPassword) revokes sessions and their refresh tokens in one batch and
//     calls sessions.invalidate() with the revoked ids.
//   - A route that changes state for the caller's session (PUT /user, logout) reads that session in D1, not in the
//     per-isolate cache (authenticateBearer with `fresh`), and its batch starts with a guard that aborts the batch
//     unless the session is still live when the batch runs; either refusal answers 403 session_not_found. The partner
//     account functions use the same read and guard for their staff caller (admin.ts callerSessionLive,
//     createUserAsCaller, setPartnerPasswordAsCaller) and answer either refusal with their own 401 body.

import { verifyAccessToken, signAccessToken, type AccessClaims } from '../../../../shared/src/auth/session-token';
import { POLICY_GUARD_TABLE, REFRESH_REUSE_GRACE_SEC, SESSION_LIFETIME_SEC } from '../../../../shared/src/data/constants';
import { sqlErrorShape } from '../../../../shared/src/data/driver';
import type { SqlResult, SqlStatement, SqlValue } from '../../../../shared/src/data/types';
import { authError, authJson, authNoContent, AuthHttpError, MSG } from './errors';
import { dummyCompare, hashPassword, needsRehash, verifyPassword } from './passwords';
import { allowAuth, authRateKeys, clientIp } from './rate-limit';
import type { AuthCall } from './router';
import { canonicalNow, epochSeconds, newRefreshToken, parseRefreshToken, refreshTokenFor, timestampSeconds, type NewRefreshToken } from './tokens';
import { normaliseEmail, userById, userByEmail, userJson, type AuthUserRow } from './users';

export type SessionAmr = 'password' | 'recovery' | 'otp';

export interface NewSession {
  sessionId: string;
  refresh: NewRefreshToken;
  statements: SqlStatement[];
  createdAt: string;
}

/**
 * The statements that create a session for a known user id and its first refresh token (statement 0 is the session
 * insert, statement 1 the refresh token). With `passwordHash`, the session is inserted only while the user is not
 * deleted and its stored encrypted_password equals that value (RETURNING id tells whether it was), and the refresh
 * token only once that session row exists.
 */
export async function newSessionStatements(
  userId: string,
  amr: SessionAmr,
  k: { secret: string; now: Date; uuid(): string; passwordHash?: string },
): Promise<NewSession> {
  const sessionId = k.uuid();
  const createdAt = canonicalNow(k.now);
  const notAfter = canonicalNow(new Date(k.now.getTime() + SESSION_LIFETIME_SEC * 1000));
  const refresh = await newRefreshToken(k.secret);
  const statements: SqlStatement[] = k.passwordHash === undefined
    ? [
      {
        sql: "INSERT INTO auth_sessions (id, user_id, created_at, refreshed_at, not_after, revoked_at, aal, amr) VALUES (?, ?, ?, NULL, ?, NULL, 'aal1', ?)",
        params: [sessionId, userId, createdAt, notAfter, amr],
      },
      refreshInsert(refresh, sessionId, userId, null, createdAt),
    ]
    : [
      {
        sql: "INSERT INTO auth_sessions (id, user_id, created_at, refreshed_at, not_after, revoked_at, aal, amr) SELECT ?, ?, ?, NULL, ?, NULL, 'aal1', ? "
          + 'WHERE EXISTS (SELECT 1 FROM auth_users WHERE id = ? AND encrypted_password = ? AND deleted_at IS NULL) RETURNING id',
        params: [sessionId, userId, createdAt, notAfter, amr, userId, k.passwordHash],
      },
      {
        sql: 'INSERT INTO auth_refresh_tokens (id, token_sha256, session_id, user_id, parent_id, revoked_at, created_at) '
          + 'SELECT ?, ?, s.id, s.user_id, NULL, NULL, ? FROM auth_sessions s WHERE s.id = ?',
        params: [refresh.id, refresh.sha256, createdAt, sessionId],
      },
    ];
  return { sessionId, refresh, createdAt, statements };
}

function refreshInsert(refresh: NewRefreshToken, sessionId: string, userId: string, parentId: string | null, createdAt: string): SqlStatement {
  return {
    sql: 'INSERT INTO auth_refresh_tokens (id, token_sha256, session_id, user_id, parent_id, revoked_at, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)',
    params: [refresh.id, refresh.sha256, sessionId, userId, parentId, createdAt],
  };
}

export interface SessionGrant {
  sessionId: string;
  amr: string;
  /** auth_sessions.created_at (the authentication time of the amr claim). */
  sessionCreatedAt: string;
  refreshToken: string;
}

/** Session JSON (§4.9.2): {access_token, token_type, expires_in, expires_at, refresh_token, user}. */
export async function sessionBody(user: AuthUserRow, g: SessionGrant, c: Pick<AuthCall, 'secret' | 'issuer'> & { now: Date }): Promise<Record<string, unknown>> {
  const iat = epochSeconds(c.now);
  const json = userJson(user);
  const { token, exp } = await signAccessToken({
    sub: user.id,
    email: user.email,
    sessionId: g.sessionId,
    appMetadata: json.app_metadata as Record<string, unknown>,
    userMetadata: json.user_metadata as Record<string, unknown>,
    amr: { method: g.amr, timestamp: timestampSeconds(g.sessionCreatedAt) ?? iat },
    iat,
  }, { secret: c.secret, issuer: c.issuer });
  return { access_token: token, token_type: 'bearer', expires_in: exp - iat, expires_at: exp, refresh_token: g.refreshToken, user: json };
}

// ----- Revocation -----

export type RevokeScope = { kind: 'all' } | { kind: 'only'; sessionId: string } | { kind: 'except'; sessionId: string };

/**
 * Revokes the user's sessions in scope (RETURNING the ids revoked now) and their refresh tokens. The first
 * statement's rows are the ids to hand to sessions.invalidate().
 */
export function revokeStatements(userId: string, now: string, scope: RevokeScope): SqlStatement[] {
  const sessionTerm = scope.kind === 'only' ? ' AND id = ?' : scope.kind === 'except' ? ' AND id <> ?' : '';
  const tokenTerm = scope.kind === 'only' ? ' AND session_id = ?' : scope.kind === 'except' ? ' AND session_id <> ?' : '';
  const extra: SqlValue[] = scope.kind === 'all' ? [] : [scope.sessionId];
  return [
    { sql: `UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL${sessionTerm} RETURNING id`, params: [now, userId, ...extra] },
    { sql: `UPDATE auth_refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL${tokenTerm}`, params: [now, userId, ...extra] },
  ];
}

/** Marks every unused one-time token (recovery, link) of the user as used (password changes). */
export function voidOneTimeTokensStatement(userId: string, now: string): SqlStatement {
  return { sql: 'UPDATE auth_one_time_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL', params: [now, userId] };
}

export function revokedIds(rows: ReadonlyArray<Record<string, SqlValue>> | undefined): string[] {
  return (rows ?? []).map((row) => row.id).filter((id): id is string => typeof id === 'string');
}

// ----- Live session of the caller (state-changing routes and the partner password function) -----

/** What the live-session checks use of a call: the driver, the clock and this isolate's session checker. */
export type LiveSessionCall = Pick<AuthCall, 'driver' | 'now' | 'sessions'>;

/** The session is live: not revoked, not past not_after, and its user not deleted (as d1SessionChecker's 'active'). */
const LIVE_SESSION_SQL = 'SELECT 1 FROM auth_sessions s JOIN auth_users u ON u.id = s.user_id '
  + 'WHERE s.id = ? AND s.user_id = ? AND s.revoked_at IS NULL AND s.not_after > ? AND u.deleted_at IS NULL';

/** True when the session is live in D1 now (a direct read, never the per-isolate cache); a D1 failure throws. */
export async function sessionLiveInD1(c: Pick<LiveSessionCall, 'driver' | 'now'>, sessionId: string, userId: string): Promise<boolean> {
  const result = await c.driver.all({ sql: `${LIVE_SESSION_SQL} LIMIT 1`, params: [sessionId, userId, canonicalNow(c.now())] });
  return result.rows.length > 0;
}

/**
 * Runs `statements` as one batch that applies only while the caller's session is live: a first statement inserts a
 * row into the guard table whose CHECK refuses it unless the session is live, which aborts the whole batch; the
 * last statement empties the guard table. Answers the results of `statements` (guard and cleanup removed), or null
 * when the session was not live, after dropping it from this isolate's session checker.
 */
export async function batchForLiveSession(c: LiveSessionCall, claims: Pick<AccessClaims, 'sessionId' | 'sub'>, statements: SqlStatement[]): Promise<SqlResult[] | null> {
  const guard: SqlStatement = {
    sql: `INSERT INTO ${POLICY_GUARD_TABLE} (ok) SELECT EXISTS (${LIVE_SESSION_SQL})`,
    params: [claims.sessionId, claims.sub, canonicalNow(c.now())],
  };
  let results: SqlResult[];
  try {
    results = await c.driver.batch([guard, ...statements, { sql: `DELETE FROM ${POLICY_GUARD_TABLE}`, params: [] }]);
  } catch (error) {
    if (sqlErrorShape(error).kind !== 'policy') throw error;
    c.sessions.invalidate([claims.sessionId]);
    return null;
  }
  return results.slice(1, 1 + statements.length);
}

// ----- Bearer authentication (/user, /logout) -----

const BEARER_RE = /^Bearer[ \t]+([^\s]+)[ \t]*$/i;

export type BearerAuth = { ok: true; claims: AccessClaims } | { ok: false; response: Response };

export function sessionNotFound(): Response {
  return authError(403, 'session_not_found', MSG.sessionNotFound);
}

/**
 * Access token of the Authorization header, verified and with an active session (§4.9.3 /user errors). With
 * `fresh`, the session is read in D1 directly instead of through the per-isolate session checker (routes that
 * change state); a session that is not live there is also dropped from this isolate's checker.
 */
export async function authenticateBearer(request: Request, c: AuthCall, o: { fresh?: boolean } = {}): Promise<BearerAuth> {
  const match = BEARER_RE.exec(request.headers.get('authorization') ?? '');
  if (!match) return { ok: false, response: authError(401, 'bad_jwt', MSG.badJwtMalformed) };
  const check = await verifyAccessToken(match[1], { secret: c.secret, issuer: c.issuer, nowSec: epochSeconds(c.now()) });
  if (!check.ok) return { ok: false, response: authError(401, 'bad_jwt', check.reason === 'expired' ? MSG.badJwtExpired : MSG.badJwtMalformed) };
  if (o.fresh) {
    if (await sessionLiveInD1(c, check.claims.sessionId, check.claims.sub)) return { ok: true, claims: check.claims };
    c.sessions.invalidate([check.claims.sessionId]);
    return { ok: false, response: sessionNotFound() };
  }
  const state = await c.sessions.check(check.claims.sessionId, check.claims.sub);
  if (state === 'unavailable') throw new Error('session check unavailable');
  if (state !== 'active') return { ok: false, response: sessionNotFound() };
  return { ok: true, claims: check.claims };
}

// ----- grant_type=password -----

export async function passwordGrant(request: Request, body: Record<string, unknown>, c: AuthCall): Promise<Response> {
  const ip = clientIp(request);
  if (!(await allowAuth(c.env.AUTH_RATE_LIMIT_IP, 'AUTH_RATE_LIMIT_IP', authRateKeys.ip(ip)))) {
    return authError(429, 'over_request_rate_limit', MSG.requestRateLimit);
  }
  const email = normaliseEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) return authError(400, 'validation_failed', MSG.missingEmailOrPhone);
  if (!(await allowAuth(c.env.AUTH_RATE_LIMIT_EMAIL, 'AUTH_RATE_LIMIT_EMAIL', authRateKeys.password(email, ip)))) {
    return authError(429, 'over_request_rate_limit', MSG.requestRateLimit);
  }

  const user = await userByEmail(c.driver, email);
  if (!user) {
    await dummyCompare(password);
    return authError(400, 'invalid_credentials', MSG.invalidCredentials);
  }
  if (!(await verifyPassword(password, user.encrypted_password))) return authError(400, 'invalid_credentials', MSG.invalidCredentials);

  const nowDate = c.now();
  const now = canonicalNow(nowDate);
  const statements: SqlStatement[] = [];
  if (needsRehash(user.encrypted_password)) {
    const rehashed = await hashPassword(password);
    statements.push({
      sql: 'UPDATE auth_users SET encrypted_password = ?, updated_at = ? WHERE id = ? AND encrypted_password = ? AND deleted_at IS NULL',
      params: [rehashed, now, user.id, user.encrypted_password],
    });
    user.encrypted_password = rehashed;
    user.updated_at = now;
  }
  // The session requires the hash the password was checked against (the rehashed value once the rehash above has
  // applied): a password change, setPassword or link consumption committed since the read leaves no session.
  const session = await newSessionStatements(user.id, 'password', { secret: c.secret, now: nowDate, uuid: c.uuid, passwordHash: user.encrypted_password });
  const sessionAt = statements.length;
  statements.push(...session.statements, {
    sql: 'UPDATE auth_users SET last_sign_in_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM auth_sessions WHERE id = ?)',
    params: [now, user.id, session.sessionId],
  });
  const results = await c.driver.batch(statements);
  if ((results[sessionAt]?.rows.length ?? 0) === 0) return authError(400, 'invalid_credentials', MSG.invalidCredentials);
  user.last_sign_in_at = now;
  return authJson(200, await sessionBody(user, {
    sessionId: session.sessionId, amr: 'password', sessionCreatedAt: session.createdAt, refreshToken: session.refresh.token,
  }, { ...c, now: nowDate }));
}

// ----- grant_type=refresh_token -----

interface RefreshRow {
  sessionId: string;
  userId: string;
  revokedAt: string | null;
  sessionAmr: string;
  sessionCreatedAt: string;
}

const REFRESH_LOOKUP_SQL = 'SELECT t.session_id AS session_id, t.user_id AS user_id, t.revoked_at AS revoked_at, '
  + 's.revoked_at AS session_revoked_at, s.not_after AS not_after, s.amr AS amr, s.created_at AS session_created_at, '
  + 'u.deleted_at AS deleted_at FROM auth_refresh_tokens t JOIN auth_sessions s ON s.id = t.session_id '
  + 'JOIN auth_users u ON u.id = t.user_id WHERE t.id = ? AND t.token_sha256 = ?';

async function lookupRefresh(c: AuthCall, id: string, sha256: string, nowMs: number): Promise<RefreshRow | null> {
  const result = await c.driver.all({ sql: REFRESH_LOOKUP_SQL, params: [id, sha256] });
  const row = result.rows[0];
  if (!row || row.session_revoked_at !== null || row.deleted_at !== null) return null;
  // A session without not_after has no end and is never active (`not_after > now` is false for NULL).
  const notAfter = typeof row.not_after === 'string' ? Date.parse(row.not_after) : Number.NaN;
  if (!Number.isFinite(notAfter) || notAfter <= nowMs) return null;
  return {
    sessionId: String(row.session_id),
    userId: String(row.user_id),
    revokedAt: typeof row.revoked_at === 'string' ? row.revoked_at : null,
    sessionAmr: typeof row.amr === 'string' ? row.amr : 'password',
    sessionCreatedAt: typeof row.session_created_at === 'string' ? row.session_created_at : canonicalNow(new Date(nowMs)),
  };
}

async function refreshAnswer(c: AuthCall, row: RefreshRow, refreshToken: string, nowDate: Date): Promise<Response> {
  const user = await userById(c.driver, row.userId);
  if (!user || user.deleted_at !== null) return authError(400, 'refresh_token_not_found', MSG.refreshNotFound);
  return authJson(200, await sessionBody(user, {
    sessionId: row.sessionId, amr: row.sessionAmr, sessionCreatedAt: row.sessionCreatedAt, refreshToken,
  }, { ...c, now: nowDate }));
}

export async function refreshGrant(body: Record<string, unknown>, c: AuthCall): Promise<Response> {
  const parsed = await parseRefreshToken(c.secret, body.refresh_token);
  if (!parsed) return authError(400, 'refresh_token_not_found', MSG.refreshNotFound);
  const nowDate = c.now();
  const nowMs = nowDate.getTime();
  const now = canonicalNow(nowDate);
  let row = await lookupRefresh(c, parsed.id, parsed.sha256, nowMs);
  if (!row) return authError(400, 'refresh_token_not_found', MSG.refreshNotFound);

  if (row.revokedAt === null) {
    const child = await newRefreshToken(c.secret);
    const results = await c.driver.batch([
      {
        sql: 'INSERT INTO auth_refresh_tokens (id, token_sha256, session_id, user_id, parent_id, revoked_at, created_at) '
          + 'SELECT ?, ?, ?, ?, ?, NULL, ? WHERE NOT EXISTS (SELECT 1 FROM auth_refresh_tokens WHERE parent_id = ?) '
          + 'AND EXISTS (SELECT 1 FROM auth_refresh_tokens p JOIN auth_sessions s ON s.id = p.session_id '
          + 'WHERE p.id = ? AND p.revoked_at IS NULL AND s.revoked_at IS NULL) RETURNING id',
        params: [child.id, child.sha256, row.sessionId, row.userId, parsed.id, now, parsed.id, parsed.id],
      },
      { sql: 'UPDATE auth_refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', params: [now, parsed.id] },
      { sql: 'UPDATE auth_sessions SET refreshed_at = ? WHERE id = ?', params: [now, row.sessionId] },
    ]);
    if ((results[0]?.rows.length ?? 0) > 0) return refreshAnswer(c, row, child.token, nowDate);
    // Another request rotated this token first: answer as a reuse of a revoked token.
    row = await lookupRefresh(c, parsed.id, parsed.sha256, nowMs);
    if (!row) return authError(400, 'refresh_token_not_found', MSG.refreshNotFound);
  }

  const revokedMs = row.revokedAt ? Date.parse(row.revokedAt) : Number.NaN;
  if (Number.isFinite(revokedMs) && nowMs - revokedMs <= REFRESH_REUSE_GRACE_SEC * 1000) {
    const children = await c.driver.all({
      sql: 'SELECT id, revoked_at FROM auth_refresh_tokens WHERE parent_id = ? ORDER BY created_at LIMIT 1',
      params: [parsed.id],
    });
    const child = children.rows[0];
    if (child && child.revoked_at === null && typeof child.id === 'string') {
      return refreshAnswer(c, row, await refreshTokenFor(c.secret, child.id), nowDate);
    }
  }

  const results = await c.driver.batch(revokeStatements(row.userId, now, { kind: 'only', sessionId: row.sessionId }));
  c.sessions.invalidate([row.sessionId, ...revokedIds(results[0]?.rows)]);
  return authError(400, 'refresh_token_already_used', MSG.refreshAlreadyUsed);
}

// ----- /logout -----

const LOGOUT_SCOPES = ['global', 'local', 'others'] as const;

export async function logout(request: Request, url: URL, c: AuthCall): Promise<Response> {
  const scope = url.searchParams.get('scope') ?? 'global';
  if (!(LOGOUT_SCOPES as readonly string[]).includes(scope)) throw new AuthHttpError(400, 'validation_failed', MSG.unsupportedLogoutScope);
  const auth = await authenticateBearer(request, c, { fresh: true });
  if (!auth.ok) return auth.response;
  const { sub, sessionId } = auth.claims;
  const now = canonicalNow(c.now());
  const revokeScope: RevokeScope = scope === 'global' ? { kind: 'all' } : scope === 'local' ? { kind: 'only', sessionId } : { kind: 'except', sessionId };
  const results = await batchForLiveSession(c, auth.claims, revokeStatements(sub, now, revokeScope));
  if (!results) return sessionNotFound();
  const ids = revokedIds(results[0]?.rows);
  c.sessions.invalidate(scope === 'others' ? ids : [...new Set([sessionId, ...ids])]);
  return authNoContent();
}
