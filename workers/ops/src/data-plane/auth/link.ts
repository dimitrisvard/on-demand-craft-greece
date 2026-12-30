// One-time tokens of hook S1 (b), and the page and the button behind the links for a new password and for confirming an
// address: GET and POST /auth/v1/verify (PHASE7_SPEC.md §4.9.3, F7-11, DV7-32).
//
//   GET  /auth/v1/verify?token=&type=recovery|link&lang=   the page behind the link (verify-page.ts). It says what became
//                              of the link and changes nothing, however often a mail filter fetches it; HEAD without a body
//   POST /auth/v1/verify       token=&type=&lang= (the button of that page): uses the link up and signs in
//
// Rules
//   - Sign-up never links an existing customer row. When the new account's address is the address of a customers
//     row without an account (and not a production_partners address), the sign-up batch issues a `link` token
//     (32 random bytes, SHA-256 stored, 24 h, redirect `<origin>/reset-password`) and its mail is sent after the
//     answer.
//   - Whoever presses the button of a mailed link has the mailbox, but need not be the one who registered the account
//     (sign-up is auto-confirmed and answers a session at once). The consumption therefore hands the account to the
//     mailbox holder, in the same batch that consumes the token: every customers row of that address that still has no
//     account is linked; every earlier session of the account and its refresh tokens are revoked (and dropped from
//     this isolate's session checker); every other unused one-time token of the account is voided; the stored
//     password is replaced by a value that no password matches. The new session lands on the stored redirect with
//     `type=recovery`, so the opener chooses the password of the account. Whoever registered the address without
//     holding the mailbox keeps no session and no usable password.
//   - The button consumes a token once, in one batch: the first statement creates the session only from a token row
//     that is live at that point (`token_sha256 = ? AND token_type = ? AND used_at IS NULL AND expires_at > ?`, its
//     user not deleted); the second consumes the token only for the user of that new session (`used_at IS NULL`,
//     RETURNING user_id, redirect_to); every later statement depends on that new session row. So a token that is
//     unknown, used (by anything, in any instant), expired or of the other type creates no session, links,
//     revokes and changes nothing, and the answer is the page that says so.
//   - Success: 303 to the redirect stored with the token (checked again; else `${SITE_ORIGIN}/`) with the session
//     in the fragment and `type=recovery` (both token types: the opener sets a password next). No address of the
//     request reaches it.
//   - A POST another site started is refused (crossSite, access.ts), and the button counts against the limit per IP.
//   - The address is the one of the mails before 30 December 2026, which had no `lang` and were used up by opening them:
//     those links open the same page. A link cut behind the secret works too: the row knows the kind.
//   - Who holds the secret learns whether it was used or is too old, and nothing about the account. Log lines carry
//     the step and the error class only.

import { LINK_TOKEN_TTL_SEC, SESSION_LIFETIME_SEC } from '../../../../shared/src/data/constants';
import type { SqlStatement } from '../../../../shared/src/data/types';
import { formatLogLine } from '../../../../shared/src/http/log';
import { customerLanguage, languageOf } from '../../../../shared/src/mail/customer-messages.js';
import { LOG_PREFIX } from '../../env';
import { accessEnabled, crossSite } from './access';
import { authRedirect } from './errors';
import { redirectLanguage } from './mail';
import { unusablePasswordHash } from './passwords';
import { allowAuth, authRateKeys, clientIp } from './rate-limit';
import { checkRedirect, fallbackRedirect, siteOrigin } from './redirects';
import type { AuthCall } from './router';
import { revokedIds, sessionBody } from './sessions';
import { canonicalNow, isOneTimeTokenShape, newOneTimeToken, newRefreshToken, sha256Hex } from './tokens';
import { userById } from './users';
import { verifyPage, type VerifyType } from './verify-page';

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

/**
 * `<origin of the redirect>/auth/v1/verify?token=<t>&type=<type>&lang=<language>`. The secret stands first: a mail program
 * that cuts the address at '&', or writes it as '&amp;', then harms nothing the row does not know (as accessPath).
 */
export function verifyLink(redirect: string, token: string, type: VerifyType, language: unknown): string {
  return `${new URL(redirect).origin}/auth/v1/verify?token=${encodeURIComponent(token)}&type=${type}&lang=${customerLanguage(language)}`;
}

const isVerifyType = (value: unknown): value is VerifyType => value === 'recovery' || value === 'link';

interface TokenRow { state: 'live' | 'used' | 'expired'; type: VerifyType; redirect: string | null }

/** The link of a secret, or null. For the words of the page, never for a decision (the batch of openVerifyLink decides). */
async function tokenRow(c: AuthCall, token: string): Promise<TokenRow | null> {
  const { rows } = await c.driver.all({
    sql: "SELECT CASE WHEN used_at IS NOT NULL THEN 'used' WHEN expires_at > ? THEN 'live' ELSE 'expired' END AS state, token_type, redirect_to "
      + 'FROM auth_one_time_tokens WHERE token_sha256 = ?',
    params: [canonicalNow(c.now()), await sha256Hex(token)],
  });
  const row = rows[0];
  if (!row || !isVerifyType(row.token_type)) return null;
  return { state: row.state as TokenRow['state'], type: row.token_type, redirect: typeof row.redirect_to === 'string' ? row.redirect_to : null };
}

/** The first language of the browser: for a link whose own language was cut off, or of an older mail. */
const browserLanguage = (request: Request): string | null => languageOf((request.headers.get('accept-language') ?? '').split(/[,;]/)[0]);

/**
 * The page for a link: `asked` holds the parameters as they came. The row names the kind when the address does not (any
 * more). A look-up that fails shows the button when the address names the kind; the POST decides then.
 */
async function pageOf(request: Request, asked: URLSearchParams, c: AuthCall, after: 'open' | 'refused'): Promise<Response> {
  const token = asked.get('token');
  const type = asked.get('type');
  const named = isVerifyType(type) ? type : null;
  const portalLinks = async (kind: VerifyType): Promise<boolean> => kind === 'link' && await accessEnabled(c);
  if (!isOneTimeTokenShape(token)) {
    const kind = named ?? 'recovery';
    return verifyPage('missing', { type: kind, language: languageOf(asked.get('lang')) ?? browserLanguage(request), portalLinks: await portalLinks(kind) });
  }
  let found: TokenRow | null = null;
  try {
    found = await tokenRow(c, token);
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'auth link state failed', { error: error instanceof Error ? error.name : 'unknown' }));
    if (after === 'open') {
      if (!named) throw error;
      found = { state: 'live', type: named, redirect: null };
    }
  }
  const kind = named ?? found?.type ?? 'recovery';
  const language = languageOf(asked.get('lang')) ?? (found?.redirect ? redirectLanguage(found.redirect) : null) ?? browserLanguage(request);
  // A link that names the other kind than its row is not one of ours.
  const state = found?.type === kind ? found.state : 'expired';
  if (state === 'live' && after === 'open') return verifyPage('open', { type: kind, language, token, site: siteOrigin(c.env) });
  return verifyPage(state === 'used' ? 'used' : 'expired', { type: kind, language, portalLinks: await portalLinks(kind) });
}

/** GET and HEAD /auth/v1/verify: the page behind a link. */
export async function verifyPageRoute(request: Request, url: URL, c: AuthCall): Promise<Response> {
  const page = await pageOf(request, url.searchParams, c, 'open');
  return request.method === 'HEAD' ? new Response(null, page) : page;
}

/** POST /auth/v1/verify: the button of the page. */
export async function openVerifyLink(request: Request, url: URL, bodyText: string, c: AuthCall): Promise<Response> {
  const form = new URLSearchParams(bodyText);
  const type = form.get('type');
  const token = form.get('token');
  const language = form.get('lang');
  if (!(await allowAuth(c.env.AUTH_RATE_LIMIT_IP, 'AUTH_RATE_LIMIT_IP', authRateKeys.ip(clientIp(request))))) {
    return verifyPage('busy', { type: 'recovery', language });
  }
  if (crossSite(request, url) || !isVerifyType(type) || !isOneTimeTokenShape(token)) {
    return verifyPage('expired', { type: isVerifyType(type) ? type : 'recovery', language });
  }
  const refused = (): Promise<Response> => pageOf(request, form, c, 'refused');

  const sha256 = await sha256Hex(token);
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
  if ((results[0]?.rows.length ?? 0) === 0 || !row || typeof row.user_id !== 'string') return refused();
  const user = await userById(c.driver, row.user_id);
  if (!user || user.deleted_at !== null) return refused();

  const stored = typeof row.redirect_to === 'string' ? row.redirect_to : null;
  const target = (await checkRedirect(stored, { env: c.env, driver: c.driver, requestUrl: url, nowMs: nowDate.getTime() })) ?? fallbackRedirect(c.env);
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
