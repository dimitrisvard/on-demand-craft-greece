// Auth admin core used in-process by the partner functions (PHASE7_SPEC.md §4.9.5, F7-19). There is no admin HTTP
// API: /auth/v1/admin/* answers 403 to every caller (router.ts).
//
// Rules
//   - findUserByEmail compares the trimmed, lower-case address and ignores deleted users.
//   - isPartnerOnlyUser: the user has at least one user_roles row, every role is partner_seller or supplier, and
//     the user has no user_tenant_roles row. The partner functions act only on such users, so no staff, admin or
//     customer account can be changed through a partner row.
//   - createUser: a confirmed user with the partner_seller role and no customer row, in one batch; it never reuses
//     or changes an existing account (any row with the address, deleted or not, refuses with user_already_exists).
//   - setPassword: cost-10 hash; in the same batch every session and refresh token of the user is revoked and every
//     unused one-time token marked used; the revoked sessions are dropped from the isolate's session checker.
//   - Both writers apply the password policy of §4.9.4. Failures are AuthAdminError with a GoTrue code; a database
//     failure propagates as thrown by the driver (the caller answers 503).

import type { SessionChecker, SqlDriver } from '../../../../shared/src/data/types';
import { hashPassword, passwordProblem } from './passwords';
import { revokedIds, revokeStatements, voidOneTimeTokensStatement } from './sessions';
import { canonicalNow } from './tokens';
import { DEFAULT_APP_METADATA, emailTaken, isValidEmail, normaliseEmail, userByEmail } from './users';
import { MSG } from './errors';

export interface AuthCore { db: SqlDriver; now(): Date; uuid(): string; sessions: SessionChecker }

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
  const [roles, tenantRoles] = await core.db.batch([
    { sql: 'SELECT role FROM user_roles WHERE user_id = ?', params: [userId] },
    { sql: 'SELECT count(*) AS n FROM user_tenant_roles WHERE user_id = ?', params: [userId] },
  ]);
  const names = (roles?.rows ?? []).map((row) => row.role);
  if (names.length === 0 || !names.every((role) => typeof role === 'string' && PARTNER_ONLY_ROLES.includes(role))) return false;
  return Number(tenantRoles?.rows[0]?.n ?? 1) === 0;
}

/** Confirmed user, no customer row, user_roles partner_seller. */
export async function createUser(core: AuthCore, o: { email: string; password: string; role: 'partner_seller' }): Promise<{ id: string }> {
  const email = normaliseEmail(o.email);
  if (!isValidEmail(email)) throw new AuthAdminError('validation_failed', MSG.invalidEmail);
  checkPassword(o.password);
  if (await emailTaken(core.db, email)) throw new AuthAdminError('user_already_exists', MSG.userAlreadyExists);
  const hash = await hashPassword(o.password);
  const id = core.uuid();
  const now = canonicalNow(core.now());
  try {
    await core.db.batch([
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
  } catch (error) {
    if (await emailTaken(core.db, email).catch(() => false)) throw new AuthAdminError('user_already_exists', MSG.userAlreadyExists);
    throw error;
  }
  return { id };
}

/**
 * Cost 10; in the same batch every session and refresh token of the user revoked and unused one-time tokens marked
 * used; core.sessions.invalidate(<those ids>).
 */
export async function setPassword(core: AuthCore, userId: string, password: string): Promise<void> {
  checkPassword(password);
  const hash = await hashPassword(password);
  const now = canonicalNow(core.now());
  const results = await core.db.batch([
    { sql: 'UPDATE auth_users SET encrypted_password = ?, updated_at = ? WHERE id = ? RETURNING id', params: [hash, now, userId] },
    ...revokeStatements(userId, now, { kind: 'all' }),
    voidOneTimeTokensStatement(userId, now),
  ]);
  const ids = revokedIds(results[1]?.rows);
  if (ids.length) core.sessions.invalidate(ids);
  if ((results[0]?.rows.length ?? 0) === 0) throw new AuthAdminError('user_not_found', 'User not found');
}
