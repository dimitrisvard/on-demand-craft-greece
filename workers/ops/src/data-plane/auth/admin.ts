// Auth admin core used in-process by the partner functions (PHASE7_SPEC.md §4.9.5, F7-19). There is no admin HTTP
// API: /auth/v1/admin/* answers 403 to every caller (router.ts).
//
// Rules
//   - findUserByEmail compares the trimmed, lower-case address and ignores deleted users.
//   - isPartnerOnlyUser: the user has at least one user_roles row, every role is partner_seller or supplier, and
//     the user has no user_tenant_roles row. The partner functions act only on such users, so no staff, admin or
//     customer account can be changed through a partner row. The rule is one SQL condition (PARTNER_ONLY_SQL),
//     used by the read and by the guard of setPartnerPasswordAsCaller.
//   - createUser: a confirmed user with the partner_seller role and no customer row, in one batch; it never reuses
//     or changes an existing account (any row with the address, deleted or not, refuses with user_already_exists).
//   - setPassword: cost-10 hash; in the same batch every session and refresh token of the user is revoked and every
//     unused one-time token marked used; the revoked sessions are dropped from the isolate's session checker.
//   - setPasswordAsCaller / createUserAsCaller: setPassword / createUser on behalf of a signed-in caller, whose batch
//     applies only while the caller's session is still live when it runs (batchForLiveSession, as PUT
//     /auth/v1/user); callerSessionLive reads that session in D1, never in the per-isolate cache. A session that is
//     not live is dropped from the checker.
//   - setPartnerPasswordAsCaller: setPasswordAsCaller whose batch also applies only while the target is still
//     partner-only when it runs (a second guard statement in the guard table's form), so a role granted after the
//     function's isPartnerOnlyUser read refuses the whole batch, the revocation included.
//   - Every writer applies the password policy of §4.9.4. Failures are AuthAdminError with a GoTrue code; a database
//     failure propagates as thrown by the driver (the caller answers 503).

import type { AccessClaims } from '../../../../shared/src/auth/session-token';
import { POLICY_GUARD_TABLE } from '../../../../shared/src/data/constants';
import type { SessionChecker, SqlDriver, SqlResult, SqlStatement, SqlValue } from '../../../../shared/src/data/types';
import { hashPassword, passwordProblem } from './passwords';
import { batchForLiveSession, revokedIds, revokeStatements, sessionLiveInD1, voidOneTimeTokensStatement, type LiveSessionCall } from './sessions';
import { canonicalNow } from './tokens';
import { DEFAULT_APP_METADATA, emailTaken, isValidEmail, normaliseEmail, userByEmail } from './users';
import { MSG } from './errors';

export interface AuthCore { db: SqlDriver; now(): Date; uuid(): string; sessions: SessionChecker }

/** The signed-in caller of an admin operation: the session and user of its access token. */
export type CallerSession = Pick<AccessClaims, 'sessionId' | 'sub'>;

export type AuthAdminErrorCode = 'user_already_exists' | 'user_not_found' | 'weak_password' | 'validation_failed';

/** A refused admin operation; `status` is the HTTP status GoTrue uses for the code. */
export class AuthAdminError extends Error {
  readonly code: AuthAdminErrorCode;
  readonly status: number;
  constructor(code: AuthAdminErrorCode, message: string) {
    super(message);
    this.name = 'AuthAdminError';
    this.code = code;
    this.status = code === 'user_already_exists' ? 422 : code === 'user_not_found' ? 404 : code === 'weak_password' ? 422 : 400;
  }
}

const PARTNER_ONLY_ROLES: readonly string[] = ['partner_seller', 'supplier'];

/**
 * The partner-only rule as one SQL condition on a user id (the parameters of partnerOnlyParams): at least one
 * user_roles row, none outside PARTNER_ONLY_ROLES, and no user_tenant_roles row.
 */
const PARTNER_ONLY_SQL = 'EXISTS (SELECT 1 FROM user_roles WHERE user_id = ?) '
  + `AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = ? AND role NOT IN (${PARTNER_ONLY_ROLES.map(() => '?').join(', ')})) `
  + 'AND NOT EXISTS (SELECT 1 FROM user_tenant_roles WHERE user_id = ?)';

function partnerOnlyParams(userId: string): SqlValue[] {
  return [userId, userId, ...PARTNER_ONLY_ROLES, userId];
}

function checkPassword(password: unknown): void {
  const problem = passwordProblem(password);
  if (problem) throw new AuthAdminError(problem.code, problem.message);
}

export async function findUserByEmail(core: AuthCore, email: string): Promise<{ id: string; email: string } | null> {
  const normalised = normaliseEmail(email);
  if (!normalised) return null;
  const user = await userByEmail(core.db, normalised);
  return user ? { id: user.id, email: user.email } : null;
}

/** user_roles non-empty and a subset of {partner_seller, supplier}, and no user_tenant_roles row. */
export async function isPartnerOnlyUser(core: AuthCore, userId: string): Promise<boolean> {
  const result = await core.db.all({ sql: `SELECT (${PARTNER_ONLY_SQL}) AS ok`, params: partnerOnlyParams(userId) });
  return Number(result.rows[0]?.ok ?? 0) === 1;
}

/** A guard statement that aborts its batch unless the user is partner-only when the batch runs. */
function partnerOnlyGuard(userId: string): SqlStatement {
  return { sql: `INSERT INTO ${POLICY_GUARD_TABLE} (ok) SELECT (${PARTNER_ONLY_SQL})`, params: partnerOnlyParams(userId) };
}

/** Runs an admin write as one batch; null when the batch did not apply (nothing written). */
type AdminBatch = (statements: SqlStatement[]) => Promise<SqlResult[] | null>;

/** The account write of createUser with the batch run by `run`; null when `run` did not apply it. */
async function insertUser(core: AuthCore, o: { email: string; password: string; role: 'partner_seller' }, run: AdminBatch): Promise<{ id: string } | null> {
  const email = normaliseEmail(o.email);
  if (!isValidEmail(email)) throw new AuthAdminError('validation_failed', MSG.invalidEmail);
  checkPassword(o.password);
  if (await emailTaken(core.db, email)) throw new AuthAdminError('user_already_exists', MSG.userAlreadyExists);
  const hash = await hashPassword(o.password);
  const id = core.uuid();
  const now = canonicalNow(core.now());
  try {
    const results = await run([
      {
        sql: 'INSERT INTO auth_users (id, email, encrypted_password, email_confirmed_at, confirmed_at, last_sign_in_at, created_at, updated_at, '
          + 'raw_app_meta_data, raw_user_meta_data, deleted_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, NULL)',
        params: [id, email, hash, now, now, now, now, DEFAULT_APP_METADATA, '{}'],
      },
      {
        sql: 'INSERT INTO user_roles (id, user_id, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
        params: [core.uuid(), id, o.role, now],
      },
    ]);
    if (results === null) return null;
  } catch (error) {
    if (await emailTaken(core.db, email).catch(() => false)) throw new AuthAdminError('user_already_exists', MSG.userAlreadyExists);
    throw error;
  }
  return { id };
}

/** Confirmed user, no customer row, user_roles partner_seller. */
export async function createUser(core: AuthCore, o: { email: string; password: string; role: 'partner_seller' }): Promise<{ id: string }> {
  const created = await insertUser(core, o, (statements) => core.db.batch(statements));
  if (created === null) throw new Error('account batch not applied');
  return created;
}

/** The live-session checks of sessions.ts over the auth core's driver, clock and session checker. */
function liveSessionCall(core: AuthCore): LiveSessionCall {
  return { driver: core.db, now: () => core.now(), sessions: core.sessions };
}

/**
 * True when the caller's session is live in D1 now (a direct read, never the per-isolate cache); a session that is
 * not live is dropped from core.sessions. A D1 failure throws.
 */
export async function callerSessionLive(core: AuthCore, caller: CallerSession): Promise<boolean> {
  if (await sessionLiveInD1(liveSessionCall(core), caller.sessionId, caller.sub)) return true;
  core.sessions.invalidate([caller.sessionId]);
  return false;
}

/** setPassword with the batch run by `run`; false when `run` did not apply it. */
async function writePassword(core: AuthCore, userId: string, password: string, run: AdminBatch): Promise<boolean> {
  checkPassword(password);
  const hash = await hashPassword(password);
  const now = canonicalNow(core.now());
  const results = await run([
    { sql: 'UPDATE auth_users SET encrypted_password = ?, updated_at = ? WHERE id = ? RETURNING id', params: [hash, now, userId] },
    ...revokeStatements(userId, now, { kind: 'all' }),
    voidOneTimeTokensStatement(userId, now),
  ]);
  if (results === null) return false;
  const ids = revokedIds(results[1]?.rows);
  if (ids.length) core.sessions.invalidate(ids);
  if ((results[0]?.rows.length ?? 0) === 0) throw new AuthAdminError('user_not_found', 'User not found');
  return true;
}

/**
 * Cost 10; in the same batch every session and refresh token of the user revoked and unused one-time tokens marked
 * used; core.sessions.invalidate(<those ids>).
 */
export async function setPassword(core: AuthCore, userId: string, password: string): Promise<void> {
  await writePassword(core, userId, password, (statements) => core.db.batch(statements));
}

/**
 * setPassword on behalf of a signed-in caller: the same batch, applied only while the caller's session is still live
 * when it runs (batchForLiveSession). false when it is not: nothing is written, and the caller's session is dropped
 * from core.sessions.
 */
export async function setPasswordAsCaller(core: AuthCore, caller: CallerSession, userId: string, password: string): Promise<boolean> {
  return writePassword(core, userId, password, (statements) => batchForLiveSession(liveSessionCall(core), caller, statements));
}

/** What setPartnerPasswordAsCaller did: the password was set, or which condition refused the batch (nothing written). */
export type PartnerPasswordOutcome = 'updated' | 'session_not_live' | 'not_partner_only';

/**
 * setPasswordAsCaller for a partner-only account: the same batch, applied only while the caller's session is live
 * and the target is still partner-only when it runs (one guard statement each, the caller's session first). When
 * the batch is refused, the caller's session is read again in D1: not live answers 'session_not_live', else
 * 'not_partner_only'. batchForLiveSession drops the caller's session from core.sessions on either refusal, so the
 * next check of that session reads D1.
 */
export async function setPartnerPasswordAsCaller(core: AuthCore, caller: CallerSession, userId: string, password: string): Promise<PartnerPasswordOutcome> {
  const live = liveSessionCall(core);
  const applied = await writePassword(core, userId, password, async (statements) => {
    const results = await batchForLiveSession(live, caller, [partnerOnlyGuard(userId), ...statements]);
    return results === null ? null : results.slice(1);
  });
  if (applied) return 'updated';
  return (await sessionLiveInD1(live, caller.sessionId, caller.sub)) ? 'not_partner_only' : 'session_not_live';
}

/**
 * createUser on behalf of a signed-in caller: the same batch, applied only while the caller's session is still live
 * when it runs (batchForLiveSession). null when it is not: nothing is written, and the caller's session is dropped
 * from core.sessions.
 */
export async function createUserAsCaller(
  core: AuthCore,
  caller: CallerSession,
  o: { email: string; password: string; role: 'partner_seller' },
): Promise<{ id: string } | null> {
  return insertUser(core, o, (statements) => batchForLiveSession(liveSessionCall(core), caller, statements));
}
