// One-time tokens of hook S1 (b) and GET /auth/v1/verify (PHASE7_SPEC.md §4.9.3, F7-11, wire §1.7).
//
// Rules
//   - Sign-up never links an existing customer row. When the new account's address is the address of a customers
//     row without an account (and not a production_partners address), the sign-up batch issues a `link` token
//     (32 random bytes, SHA-256 stored, 24 h, redirect `<origin>/reset-password`) and its mail is sent after the
//     answer.
//   - Opening the link proves control of the mailbox, not that the mailbox holder registered the account (sign-up
//     is auto-confirmed and answers a session at once). The consumption therefore hands the account to the mailbox
//     holder, in the same batch that consumes the token: every customers row of that address that still has no
//     account is linked; every earlier session of the account and its refresh tokens are revoked (and dropped from
//     this isolate's session checker); every other unused one-time token of the account is voided; the stored
//     password is replaced by a value that no password matches. The new session lands on the stored redirect with
//     `type=recovery`, so the opener chooses the password of the account. Whoever registered the address without
//     holding the mailbox keeps no session and no usable password.
//   - /verify consumes a token once, in one batch: the first statement creates the session only from a token row
//     that is live at that point (`token_sha256 = ? AND token_type = ? AND used_at IS NULL AND expires_at > ?`, its
//     user not deleted); the second consumes the token only for the user of that new session (`used_at IS NULL`,
//     RETURNING user_id, redirect_to); every later statement depends on that new session row. So a token that is
//     unknown, used (by anything, in any instant), expired or of the other type creates no session, links,
//     revokes and changes nothing, and the answer is the error redirect.
//   - Success: 303 to the redirect stored with the token (checked again; else `${SITE_ORIGIN}/`) with the session
//     in the fragment and `type=recovery` (both token types: the opener sets a password next).
//   - Failure: 303 with the otp_expired error fragment to the first of these that passes the check: the query
//     `redirect_to`, the redirect stored with the token (a known token, whatever its state or type), else
//     `${SITE_ORIGIN}/`. So a used or expired link returns to the page it was requested for, which shows the error.

import { LINK_TOKEN_TTL_SEC, SESSION_LIFETIME_SEC } from '../../../../shared/src/data/constants';
import type { SqlStatement } from '../../../../shared/src/data/types';
import { authRedirect } from './errors';
import { unusablePasswordHash } from './passwords';
import { checkRedirect, fallbackRedirect, type RedirectContext } from './redirects';
import type { AuthCall } from './router';
import { revokedIds, sessionBody } from './sessions';
import { canonicalNow, isOneTimeTokenShape, newOneTimeToken, newRefreshToken, sha256Hex } from './tokens';
import { userById } from './users';

const ERROR_FRAGMENT = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';

/** The page a `link` token returns to: the app's set-password page (§4.9.3 sign-up row, BA7 WP7-5-R1). */
export const LINK_REDIRECT_PATH = '/reset-password';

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
        + 'WHERE NOT EXISTS (SELECT 1 FROM production_partners WHERE lower(email) = ? AND status = \'partner\') '
        + 'AND EXISTS (SELECT 1 FROM customers WHERE email IS NOT NULL AND lower(email) = ? AND user_id IS NULL) RETURNING id',
      params: [o.tokenId, o.userId, sha256, o.redirect, createdAt, expiresAt, o.email, o.email],
    },
  };
}

/** `<origin of the redirect>/auth/v1/verify?token=<t>&type=<type>`. */
export function verifyLink(redirect: string, token: string, type: 'recovery' | 'link'): string {
  return `${new URL(redirect).origin}/auth/v1/verify?token=${encodeURIComponent(token)}&type=${type}`;
}

/** The redirect stored with a token row of any state or type; null when there is none (or it cannot be read). */
async function storedRedirect(c: AuthCall, sha256: string): Promise<string | null> {
  try {
    const result = await c.driver.all({ sql: 'SELECT redirect_to FROM auth_one_time_tokens WHERE token_sha256 = ? LIMIT 1', params: [sha256] });
    const value = result.rows[0]?.redirect_to;
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

/** GET /auth/v1/verify?token=&type=recovery|link[&redirect_to=]. */
export async function handleVerify(_request: Request, url: URL, c: AuthCall): Promise<Response> {
  const rc: RedirectContext = { env: c.env, driver: c.driver, requestUrl: url, nowMs: c.now().getTime() };
  const type = url.searchParams.get('type');
  const token = url.searchParams.get('token');
  const sha256 = isOneTimeTokenShape(token) ? await sha256Hex(token) : null;

  const failure = async (): Promise<Response> => {
    const target = (await checkRedirect(url.searchParams.get('redirect_to'), rc))
      ?? (sha256 === null ? null : await checkRedirect(await storedRedirect(c, sha256), rc))
      ?? fallbackRedirect(c.env);
    return authRedirect(`${target}${ERROR_FRAGMENT}`);
  };

  if ((type !== 'recovery' && type !== 'link') || sha256 === null) return failure();

  const nowDate = c.now();
  const now = canonicalNow(nowDate);
  const notAfter = canonicalNow(new Date(nowDate.getTime() + SESSION_LIFETIME_SEC * 1000));
  const amr = type === 'recovery' ? 'recovery' : 'otp';
  const sessionId = c.uuid();
  const refresh = await newRefreshToken(c.secret);
  // The batch is one transaction. Statement 0 creates the session only from a live token row of this type (unused,
  // unexpired, its user not deleted); statement 1 then consumes that token for the user of the new session. Every
  // later statement depends on the new session row (`owner`), so a token that is not live when the batch runs
  // creates no session and links, revokes and changes nothing, whatever wrote its used_at and whenever.
  const owner = 'SELECT user_id FROM auth_sessions WHERE id = ?';
  const statements: SqlStatement[] = [
    {
      sql: "INSERT INTO auth_sessions (id, user_id, created_at, refreshed_at, not_after, revoked_at, aal, amr) SELECT ?, t.user_id, ?, NULL, ?, NULL, 'aal1', ? "
        + 'FROM auth_one_time_tokens t WHERE t.token_sha256 = ? AND t.token_type = ? AND t.used_at IS NULL AND t.expires_at > ? '
        + 'AND t.user_id IN (SELECT id FROM auth_users WHERE deleted_at IS NULL) RETURNING id',
      params: [sessionId, now, notAfter, amr, sha256, type, now],
    },
    {
      sql: 'UPDATE auth_one_time_tokens SET used_at = ? WHERE token_sha256 = ? AND token_type = ? AND used_at IS NULL AND expires_at > ? '
        + `AND user_id = (${owner}) RETURNING user_id, redirect_to`,
      params: [now, sha256, type, now, sessionId],
    },
    {
      sql: 'INSERT INTO auth_refresh_tokens (id, token_sha256, session_id, user_id, parent_id, revoked_at, created_at) '
        + 'SELECT ?, ?, s.id, s.user_id, NULL, NULL, ? FROM auth_sessions s WHERE s.id = ?',
      params: [refresh.id, refresh.sha256, now, sessionId],
    },
    {
      sql: `UPDATE auth_users SET last_sign_in_at = ? WHERE id = (${owner})`,
      params: [now, sessionId],
    },
  ];
  let revokeAt = -1;
  if (type === 'link') {
    statements.push({
      sql: `UPDATE customers SET user_id = (${owner}), updated_at = ? WHERE user_id IS NULL AND email IS NOT NULL `
        + 'AND lower(email) = (SELECT lower(u.email) FROM auth_users u JOIN auth_sessions s ON s.user_id = u.id WHERE s.id = ?)',
      params: [sessionId, now, sessionId],
    });
    // The account passes to the holder of the mailbox: every earlier session (and its refresh tokens), the other
    // one-time tokens and the password set at registration stop working; only the new session stays.
    revokeAt = statements.length;
    statements.push(
      {
        sql: `UPDATE auth_sessions SET revoked_at = ? WHERE revoked_at IS NULL AND id <> ? AND user_id = (${owner}) RETURNING id`,
        params: [now, sessionId, sessionId],
      },
      {
        sql: `UPDATE auth_refresh_tokens SET revoked_at = ? WHERE revoked_at IS NULL AND session_id <> ? AND user_id = (${owner})`,
        params: [now, sessionId, sessionId],
      },
      {
        sql: `UPDATE auth_one_time_tokens SET used_at = ? WHERE used_at IS NULL AND user_id = (${owner})`,
        params: [now, sessionId],
      },
      {
        sql: `UPDATE auth_users SET encrypted_password = ?, updated_at = ? WHERE id = (${owner})`,
        params: [unusablePasswordHash(), now, sessionId],
      },
    );
  }

  const results = await c.driver.batch(statements);
  if (revokeAt >= 0) {
    const ids = revokedIds(results[revokeAt]?.rows);
    if (ids.length) c.sessions.invalidate(ids);
  }
  const row = results[1]?.rows[0];
  if ((results[0]?.rows.length ?? 0) === 0 || !row || typeof row.user_id !== 'string') return failure();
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
    'type=recovery',
  ].join('&');
  return authRedirect(`${target}#${fragment}`);
}
