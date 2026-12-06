// One-time tokens of hook S1 (b) and GET /auth/v1/verify (PHASE7_SPEC.md §4.9.3, F7-11, wire §1.7).
//
// Rules
//   - Sign-up never links an existing customer row. When the new account's address is the address of a customers
//     row without an account (and not a production_partners address), the sign-up batch issues a `link` token
//     (32 random bytes, SHA-256 stored, 24 h) and its mail is sent after the answer. Opening the link links every
//     customers row of that address that still has no account, in the same batch that consumes the token and
//     creates the session.
//   - /verify consumes a token once: `UPDATE … SET used_at = ? WHERE token_sha256 = ? AND token_type = ? AND
//     used_at IS NULL AND expires_at > ? RETURNING user_id, redirect_to`; the session, its refresh token and (for
//     `link`) the customer link are written in the same batch and depend on that consumption, so a token that is
//     unknown, used, expired or of the other type writes nothing.
//   - Success: 303 to the redirect stored with the token (checked again; else `${SITE_ORIGIN}/`) with the session
//     in the fragment and `type=recovery` (recovery) or `type=signup` (link). Failure: 303 to the query
//     `redirect_to` when it passes the check (else `${SITE_ORIGIN}/`) with the otp_expired error fragment.

import { LINK_TOKEN_TTL_SEC, SESSION_LIFETIME_SEC } from '../../../../shared/src/data/constants';
import type { SqlStatement } from '../../../../shared/src/data/types';
import { authRedirect } from './errors';
import { checkRedirect, fallbackRedirect, type RedirectContext } from './redirects';
import type { AuthCall } from './router';
import { sessionBody } from './sessions';
import { canonicalNow, isOneTimeTokenShape, newOneTimeToken, newRefreshToken, sha256Hex } from './tokens';
import { userById } from './users';

const ERROR_FRAGMENT = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';

export interface LinkTokenIssue { statement: SqlStatement; token: string; tokenId: string }

/**
 * The S1 (b) statement: a `link` token for a new user whose address is the address of a customers row without an
 * account and not a production_partners address. RETURNING id tells whether the token was issued.
 */
export async function linkTokenStatement(o: { tokenId: string; userId: string; email: string; redirect: string; now: Date }): Promise<LinkTokenIssue> {
  const { token, sha256 } = await newOneTimeToken();
  const createdAt = canonicalNow(o.now);
  const expiresAt = canonicalNow(new Date(o.now.getTime() + LINK_TOKEN_TTL_SEC * 1000));
  return {
    token,
    tokenId: o.tokenId,
    statement: {
      sql: 'INSERT INTO auth_one_time_tokens (id, user_id, token_type, token_sha256, redirect_to, created_at, expires_at, used_at) '
        + "SELECT ?, ?, 'link', ?, ?, ?, ?, NULL "
        + 'WHERE NOT EXISTS (SELECT 1 FROM production_partners WHERE lower(email) = ?) '
        + 'AND EXISTS (SELECT 1 FROM customers WHERE email IS NOT NULL AND lower(email) = ? AND user_id IS NULL) RETURNING id',
      params: [o.tokenId, o.userId, sha256, o.redirect, createdAt, expiresAt, o.email, o.email],
    },
  };
}

/** `<origin of the redirect>/auth/v1/verify?token=<t>&type=<type>`. */
export function verifyLink(redirect: string, token: string, type: 'recovery' | 'link'): string {
  return `${new URL(redirect).origin}/auth/v1/verify?token=${encodeURIComponent(token)}&type=${type}`;
}

/** GET /auth/v1/verify?token=&type=recovery|link[&redirect_to=]. */
export async function handleVerify(_request: Request, url: URL, c: AuthCall): Promise<Response> {
  const rc: RedirectContext = { env: c.env, driver: c.driver, requestUrl: url, nowMs: c.now().getTime() };
  const failure = async (): Promise<Response> => {
    const target = (await checkRedirect(url.searchParams.get('redirect_to'), rc)) ?? fallbackRedirect(c.env);
    return authRedirect(`${target}${ERROR_FRAGMENT}`);
  };

  const type = url.searchParams.get('type');
  const token = url.searchParams.get('token');
  if ((type !== 'recovery' && type !== 'link') || !isOneTimeTokenShape(token)) return failure();

  const nowDate = c.now();
  const now = canonicalNow(nowDate);
  const notAfter = canonicalNow(new Date(nowDate.getTime() + SESSION_LIFETIME_SEC * 1000));
  const sha256 = await sha256Hex(token);
  const amr = type === 'recovery' ? 'recovery' : 'otp';
  const sessionId = c.uuid();
  const refresh = await newRefreshToken(c.secret);
  // Every statement after the first depends on this request's consumption (token_sha256 and used_at = now). The
  // session insert also requires that no session of this user was created at the same instant with the same amr,
  // so a second consumption attempt in the same millisecond creates nothing.
  const consumed = 'SELECT user_id FROM auth_one_time_tokens WHERE token_sha256 = ? AND used_at = ?';
  const statements: SqlStatement[] = [
    {
      sql: 'UPDATE auth_one_time_tokens SET used_at = ? WHERE token_sha256 = ? AND token_type = ? AND used_at IS NULL AND expires_at > ? '
        + 'AND user_id IN (SELECT id FROM auth_users WHERE deleted_at IS NULL) RETURNING user_id, redirect_to',
      params: [now, sha256, type, now],
    },
  ];
  if (type === 'link') {
    statements.push({
      sql: `UPDATE customers SET user_id = (${consumed}), updated_at = ? WHERE user_id IS NULL AND email IS NOT NULL `
        + 'AND lower(email) = (SELECT lower(u.email) FROM auth_users u JOIN auth_one_time_tokens t ON t.user_id = u.id '
        + 'WHERE t.token_sha256 = ? AND t.used_at = ?)',
      params: [sha256, now, now, sha256, now],
    });
  }
  statements.push(
    {
      sql: "INSERT INTO auth_sessions (id, user_id, created_at, refreshed_at, not_after, revoked_at, aal, amr) SELECT ?, t.user_id, ?, NULL, ?, NULL, 'aal1', ? "
        + 'FROM auth_one_time_tokens t WHERE t.token_sha256 = ? AND t.used_at = ? '
        + 'AND NOT EXISTS (SELECT 1 FROM auth_sessions s WHERE s.user_id = t.user_id AND s.created_at = ? AND s.amr = ?)',
      params: [sessionId, now, notAfter, amr, sha256, now, now, amr],
    },
    {
      sql: 'INSERT INTO auth_refresh_tokens (id, token_sha256, session_id, user_id, parent_id, revoked_at, created_at) '
        + 'SELECT ?, ?, s.id, s.user_id, NULL, NULL, ? FROM auth_sessions s WHERE s.id = ?',
      params: [refresh.id, refresh.sha256, now, sessionId],
    },
    {
      sql: `UPDATE auth_users SET last_sign_in_at = ? WHERE id = (${consumed})`,
      params: [now, sha256, now],
    },
  );

  const results = await c.driver.batch(statements);
  const row = results[0]?.rows[0];
  if (!row || typeof row.user_id !== 'string') return failure();
  const user = await userById(c.driver, row.user_id);
  if (!user || user.deleted_at !== null) return failure();

  const stored = typeof row.redirect_to === 'string' ? row.redirect_to : null;
  const target = (await checkRedirect(stored, rc)) ?? fallbackRedirect(c.env);
  const session = await sessionBody(user, { sessionId, amr, sessionCreatedAt: now, refreshToken: refresh.token }, { ...c, now: nowDate });
  const fragment = [
    `access_token=${session.access_token as string}`,
    `expires_at=${session.expires_at as number}`,
    `expires_in=${session.expires_in as number}`,
    `refresh_token=${encodeURIComponent(refresh.token)}`,
    'token_type=bearer',
    `type=${type === 'recovery' ? 'recovery' : 'signup'}`,
  ].join('&');
  return authRedirect(`${target}#${fragment}`);
}
