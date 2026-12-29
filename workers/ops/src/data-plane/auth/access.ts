// Sign-in by a link in a mail (roadmap WP 2.1), only while the flag quote.no_account is on (otherwise 404, as before):
//
//   GET  /auth/v1/access?token=&lang=   the page behind the link (access-page.ts). It says what became of the link and
//                                   changes nothing, however often a mail filter fetches it; HEAD answers without a body
//   POST /auth/v1/access            token=<secret>&lang=: uses the link up, starts a normal session, 303 to the portal
//   POST /auth/v1/access/request    {email, language, order?} (login page) or a form (link page): mails a new link
//
// Opening a link proves control of the mailbox. The POST does everything in one batch:
//   1. an account for the address when there is none (a password that nothing matches, role customer)
//   2. the session, only from a live link and only for an account that is not deleted and holds no staff, admin,
//      partner or tenant role (privilegedAddressSql); every later statement depends on this session row, so a link
//      that is not live, or belongs to such an account, changes nothing
//   3. the link is used up
//   4. sign-up needs no proof of the mailbox, so somebody else may have registered the address. The first time an
//      account's mailbox is proven by a link, every other session, one-time token and the password stop working. Proven
//      = an earlier session of kind 'otp': one started by a link (here or auth/link.ts), or a password recovery that was
//      finished with a new password (router.ts, updateUser). A recovery link that was only opened proves nothing about
//      the password that is stored. Later links leave the password and other sessions alone. Accounts whose password is
//      older than this rule lose it as well, so the page says it before the button (access-page.ts, first_link).
//   5. customers rows of the address without an account are linked; an account without a customers row gets one;
//      (names and company of its newest request); requests with this contact address and no customer are attached to the account's oldest customers row
//
// Rules
//   - The landing address is built here: a fixed portal path, or the request or order (roadmap WP 8.1, while
//     portal.customer_area is on) of the link when it belongs to the account. Of the request body only an order id can
//     reach it, and only the account that owns the order lands there.
//   - POSTs from other sites are refused (Sec-Fetch-Site, Origin), so no other site can sign a visitor in to an
//     account of its choice. The page sends no referrer, so browsers send Origin "null"; Sec-Fetch-Site decides then.
//   - /access/request answers the same for every address (200), after the same work; the look-up and the mail follow
//     the answer. Limits: per IP and per address (429 for every address alike), and per address 60 s between two mails
//     and 5 a day (silent). A mail goes only to an address with an account, a customers row or a request.
//     What only the quote tool for AI assistants left does not count until we answered it (knownAddressSql).
//   - Who holds the secret of a link learns whether it was used or is too old, and nothing about its address: a link of
//     somebody who must sign in with a password reads as no longer valid.
//   - Log lines carry the step and the error class only, never the address of the page.

import { CUSTOMER_AREA_FLAG, orderOfPath, orderPath } from '../../../../shared/src/business/customer-area';
import { SESSION_LIFETIME_SEC } from '../../../../shared/src/data/constants';
import type { SqlStatement } from '../../../../shared/src/data/types';
import { fromAssistantSql } from '../../../../shared/src/business/assistant-quote';
import { formatLogLine } from '../../../../shared/src/http/log';
import { customerLanguage, languageOf } from '../../../../shared/src/mail/customer-messages.js';
import { readFlag } from '../../agents/flags';
import { LOG_PREFIX } from '../../env';
import { accessLinkState, createAccessLink, privilegedAddressSql } from './access-link';
import { accessPage, PORTAL_PATH } from './access-page';
import { authError, authJson, authRedirect, MSG } from './errors';
import { afterAnswer, mailFrom, portalLinkMail, sendAuthMail } from './mail';
import { unusablePasswordHash } from './passwords';
import { allowAuth, authRateKeys, clientIp } from './rate-limit';
import { checkRedirect, fallbackRedirect } from './redirects';
import type { AuthCall } from './router';
import { revokedIds, sessionBody } from './sessions';
import { canonicalNow, isOneTimeTokenShape, newRefreshToken, sha256Hex } from './tokens';
import { DEFAULT_APP_METADATA, isValidEmail, normaliseEmail, userById } from './users';

/** Requested links of one address: seconds between two, and how many in 24 hours. */
export const REQUEST_LIMIT = { gapSeconds: 60, perDay: 5 } as const;

/** True while links are in use. Off = every route here answers as an unknown path. */
export async function accessEnabled(c: AuthCall): Promise<boolean> {
  return (await readFlag(c.env, 'quote.no_account')).enabled;
}

const notFound = (): Response => authError(404, 'not_found', MSG.notFound);

/** A POST that another site started (see the header). */
export function crossSite(request: Request, url: URL): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin') return true;
  const origin = request.headers.get('origin');
  return origin !== null && origin !== 'null' && origin !== url.origin;
}

/** The page for a secret: what became of its link. A look-up that fails shows the button; the POST decides then. */
async function pageOf(token: string, lang: string | null, c: AuthCall, after: 'open' | 'refused'): Promise<Response> {
  let found: Awaited<ReturnType<typeof accessLinkState>>;
  try {
    found = await accessLinkState(c, token, 'portal');
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'auth access state failed', { error: error instanceof Error ? error.name : 'unknown' }));
    found = { state: after === 'open' ? 'live' : 'unknown', language: null };
  }
  const language = languageOf(lang) ?? found.language;
  if (found.state === 'live' && after === 'open') return accessPage('open', language, token);
  return accessPage(found.state === 'used' ? 'used' : 'expired', language);
}

export async function accessPageRoute(request: Request, url: URL, c: AuthCall): Promise<Response> {
  if (!(await accessEnabled(c))) return notFound();
  const lang = url.searchParams.get('lang');
  const token = url.searchParams.get('token');
  const page = isOneTimeTokenShape(token) ? await pageOf(token, lang, c, 'open') : accessPage('missing', lang);
  return request.method === 'HEAD' ? new Response(null, page) : page;
}

/** The statements that use a link up (header, 1 to 5). Exported for the tests of the SQL. */
export function openStatements(o: {
  sha256: string; now: string; notAfter: string; sessionId: string; refresh: { id: string; sha256: string };
  userId: string; roleId: string; customerId: string;
}): SqlStatement[] {
  const live = "l.token_sha256 = ? AND l.purpose = 'portal' AND l.used_at IS NULL AND l.expires_at > ?";
  const owner = '(SELECT s.user_id FROM auth_sessions s WHERE s.id = ?)';
  const address = '(SELECT lower(u.email) FROM auth_users u JOIN auth_sessions s ON s.user_id = u.id WHERE s.id = ?)';
  const firstProof = `NOT EXISTS (SELECT 1 FROM auth_sessions p WHERE p.user_id = ${owner} AND p.amr = 'otp' AND p.id <> ?)`;
  // A value of the newest request with the account's address (u.email) and no customer.
  const newest = (value: string): string =>
    `(SELECT ${value} FROM rfqs r WHERE r.customer_id IS NULL AND lower(trim(r.contact_email)) = lower(u.email) ORDER BY r.created_at DESC, r.id LIMIT 1)`;
  const { sha256, now, sessionId } = o;
  return [
    {
      sql: 'INSERT INTO auth_users (id, email, encrypted_password, email_confirmed_at, confirmed_at, last_sign_in_at, created_at, updated_at, '
        + 'raw_app_meta_data, raw_user_meta_data, deleted_at) '
        + "SELECT ?, l.email, ?, ?, ?, ?, ?, ?, ?, '{}', NULL FROM customer_access_links l WHERE " + live
        + ` AND NOT ${privilegedAddressSql('l.email')} AND NOT EXISTS (SELECT 1 FROM auth_users x WHERE lower(x.email) = l.email) ON CONFLICT DO NOTHING`,
      params: [o.userId, unusablePasswordHash(), now, now, now, now, now, DEFAULT_APP_METADATA, sha256, now],
    },
    {
      sql: "INSERT INTO auth_sessions (id, user_id, created_at, refreshed_at, not_after, revoked_at, aal, amr) SELECT ?, u.id, ?, NULL, ?, NULL, 'aal1', 'otp' "
        + `FROM customer_access_links l JOIN auth_users u ON lower(u.email) = l.email WHERE ${live} AND NOT ${privilegedAddressSql('l.email')} `
        + 'ORDER BY u.created_at LIMIT 1 RETURNING id, user_id',
      params: [sessionId, now, o.notAfter, sha256, now],
    },
    {
      sql: 'UPDATE customer_access_links SET used_at = ? WHERE token_sha256 = ? AND used_at IS NULL AND EXISTS (SELECT 1 FROM auth_sessions WHERE id = ?) '
        + 'RETURNING subject_type, subject_id',
      params: [now, sha256, sessionId],
    },
    {
      sql: `UPDATE auth_sessions SET revoked_at = ? WHERE revoked_at IS NULL AND id <> ? AND user_id = ${owner} AND ${firstProof} RETURNING id`,
      params: [now, sessionId, sessionId, sessionId, sessionId],
    },
    {
      sql: `UPDATE auth_refresh_tokens SET revoked_at = ? WHERE revoked_at IS NULL AND session_id <> ? AND user_id = ${owner} AND ${firstProof}`,
      params: [now, sessionId, sessionId, sessionId, sessionId],
    },
    {
      sql: `UPDATE auth_one_time_tokens SET used_at = ? WHERE used_at IS NULL AND user_id = ${owner} AND ${firstProof}`,
      params: [now, sessionId, sessionId, sessionId],
    },
    {
      sql: `UPDATE auth_users SET encrypted_password = ?, updated_at = ? WHERE id = ${owner} AND ${firstProof}`,
      params: [unusablePasswordHash(), now, sessionId, sessionId, sessionId],
    },
    {
      sql: 'INSERT INTO auth_refresh_tokens (id, token_sha256, session_id, user_id, parent_id, revoked_at, created_at) '
        + 'SELECT ?, ?, s.id, s.user_id, NULL, NULL, ? FROM auth_sessions s WHERE s.id = ?',
      params: [o.refresh.id, o.refresh.sha256, now, sessionId],
    },
    { sql: `UPDATE auth_users SET last_sign_in_at = ? WHERE id = ${owner}`, params: [now, sessionId] },
    {
      sql: "INSERT INTO user_roles (id, user_id, role, created_at) SELECT ?, s.user_id, 'customer', ? FROM auth_sessions s WHERE s.id = ? ON CONFLICT DO NOTHING",
      params: [o.roleId, now, sessionId],
    },
    {
      sql: `UPDATE customers SET user_id = ${owner}, updated_at = ? WHERE user_id IS NULL AND email IS NOT NULL AND lower(email) = ${address}`,
      params: [sessionId, now, sessionId],
    },
    {
      // The address stays free (NULL) when the customers row that has it belongs to another account.
      sql: 'INSERT INTO customers (id, user_id, email, first_name, last_name, contact_name, company_name, status, created_at, updated_at) '
        + 'SELECT ?, u.id, CASE WHEN EXISTS (SELECT 1 FROM customers c WHERE c.email IS NOT NULL AND lower(c.email) = lower(u.email)) THEN NULL ELSE lower(u.email) END, '
        + `${newest('r.contact_first_name')}, ${newest('r.contact_last_name')}, `
        + `${newest("nullif(trim(coalesce(r.contact_first_name, '') || ' ' || coalesce(r.contact_last_name, '')), '')")}, `
        + `coalesce(${newest('r.company_name')}, lower(u.email)), 'active', ?, ? `
        + 'FROM auth_users u JOIN auth_sessions s ON s.user_id = u.id WHERE s.id = ? AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.user_id = u.id)',
      params: [o.customerId, now, now, sessionId],
    },
    {
      sql: `UPDATE rfqs SET customer_id = (SELECT c.id FROM customers c WHERE c.user_id = ${owner} ORDER BY (c.created_at IS NULL), c.created_at, c.id LIMIT 1), updated_at = ? `
        + `WHERE customer_id IS NULL AND lower(trim(contact_email)) = ${address}`,
      params: [sessionId, now, sessionId],
    },
  ];
}

/** The portal page to open: the request or order of the link when the account owns it, else the list of requests. */
async function landingPath(c: AuthCall, userId: string, link: { subject_type?: unknown; subject_id?: unknown }): Promise<string> {
  if (typeof link.subject_id !== 'string') return PORTAL_PATH;
  if (link.subject_type === 'order') {
    if (!(await readFlag(c.env, CUSTOMER_AREA_FLAG)).enabled) return PORTAL_PATH;
    const own = await c.driver.all({
      sql: 'SELECT o.id FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = ? AND c.user_id = ? LIMIT 1',
      params: [link.subject_id, userId],
    });
    return own.rows.length > 0 ? orderPath(link.subject_id) : PORTAL_PATH;
  }
  if (link.subject_type !== 'rfq') return PORTAL_PATH;
  const found = await c.driver.all({
    sql: 'SELECT r.id FROM rfqs r JOIN customers c ON c.id = r.customer_id WHERE r.id = ? AND c.user_id = ? LIMIT 1',
    params: [link.subject_id, userId],
  });
  const id = found.rows[0]?.id;
  return typeof id === 'string' ? `/customer/quotes/${encodeURIComponent(id)}` : PORTAL_PATH;
}

export async function openAccessLink(request: Request, url: URL, bodyText: string, c: AuthCall): Promise<Response> {
  if (!(await accessEnabled(c))) return notFound();
  const form = new URLSearchParams(bodyText);
  const lang = form.get('lang');
  if (!(await allowAuth(c.env.AUTH_RATE_LIMIT_IP, 'AUTH_RATE_LIMIT_IP', authRateKeys.ip(clientIp(request))))) return accessPage('busy', lang);
  const token = form.get('token');
  if (crossSite(request, url) || !isOneTimeTokenShape(token)) return accessPage('expired', lang);

  const nowDate = c.now();
  const now = canonicalNow(nowDate);
  const sessionId = c.uuid();
  const refresh = await newRefreshToken(c.secret);
  const results = await c.driver.batch(openStatements({
    sha256: await sha256Hex(token), now, notAfter: canonicalNow(new Date(nowDate.getTime() + SESSION_LIFETIME_SEC * 1000)),
    sessionId, refresh, userId: c.uuid(), roleId: c.uuid(), customerId: c.uuid(),
  }));
  const userId = results[1]?.rows[0]?.user_id;
  if (typeof userId !== 'string') return pageOf(token, lang, c, 'refused');
  const revoked = revokedIds(results[3]?.rows);
  if (revoked.length) c.sessions.invalidate(revoked);
  const user = await userById(c.driver, userId);
  if (!user || user.deleted_at !== null) return accessPage('expired', lang);

  const session = await sessionBody(user, { sessionId, amr: 'otp', sessionCreatedAt: now, refreshToken: refresh.token }, { ...c, now: nowDate });
  // The host of this page when it is one of ours, else the site; the path is never taken from the request.
  const base = (await checkRedirect(`${url.origin}/`, { env: c.env, driver: c.driver, requestUrl: url, nowMs: nowDate.getTime() })) ?? fallbackRedirect(c.env);
  const path = await landingPath(c, userId, results[2]?.rows[0] ?? {});
  const fragment = [
    `access_token=${session.access_token as string}`,
    `expires_at=${session.expires_at as number}`,
    `expires_in=${session.expires_in as number}`,
    `refresh_token=${encodeURIComponent(refresh.token)}`,
    'token_type=bearer',
    'type=magiclink',
  ].join('&');
  return authRedirect(`${new URL(path, base).href}#${fragment}`);
}

/**
 * SQL condition: we know the address (bound three times, lower-case). A stranger can name any address to the quote tool
 * for AI assistants, so its requests count only once we have quoted them, and the customers row such a request made
 * (same instant, no account) never counts by itself.
 */
function knownAddressSql(): string {
  const answered = "(r.status IN ('sent', 'received', 'approved') OR EXISTS (SELECT 1 FROM quote_workflows q WHERE q.rfq_id = r.id AND q.sent_at IS NOT NULL))";
  const madeByTool = `(c.user_id IS NULL AND EXISTS (SELECT 1 FROM rfqs r WHERE r.customer_id = c.id AND r.created_at = c.created_at AND ${fromAssistantSql('r')}))`;
  return '(EXISTS (SELECT 1 FROM auth_users WHERE lower(email) = ? AND deleted_at IS NULL) '
    + `OR EXISTS (SELECT 1 FROM customers c WHERE c.email IS NOT NULL AND lower(c.email) = ? AND NOT ${madeByTool}) `
    + `OR EXISTS (SELECT 1 FROM rfqs r WHERE lower(trim(r.contact_email)) = ? AND (${answered} OR NOT ${fromAssistantSql('r')})))`;
}

/** Creates and mails a requested link; every outcome is silent. */
async function mailPortalLink(email: string, language: string, order: string | null, c: AuthCall): Promise<void> {
  await afterAnswer();
  try {
    const from = mailFrom(c.env);
    if (!from) return;
    const known = await c.driver.all({
      sql: `SELECT 1 AS ok WHERE ${knownAddressSql()}`,
      params: [email, email, email],
    });
    if (known.rows.length === 0) return;
    const link = await createAccessLink(c, { email, purpose: 'portal', language, ...(order ? { subject: { type: 'order', id: order } } : {}) }, REQUEST_LIMIT);
    if (link) await sendAuthMail(c.mailer, 'portal', portalLinkMail({ from, to: email, link: link.url, tokenId: link.id, language }));
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'auth portal link failed', { error: error instanceof Error ? error.name : 'unknown' }));
  }
}

export async function requestAccessLink(request: Request, url: URL, body: Record<string, unknown>, isForm: boolean, c: AuthCall): Promise<Response> {
  if (!(await accessEnabled(c))) return notFound();
  const language = customerLanguage(isForm ? body.lang : body.language);
  const busy = (): Response => (isForm ? accessPage('busy', language) : authError(429, 'over_email_send_rate_limit', MSG.emailRateLimit));
  if (!(await allowAuth(c.env.AUTH_RATE_LIMIT_IP, 'AUTH_RATE_LIMIT_IP', authRateKeys.ip(clientIp(request))))) return busy();
  const email = normaliseEmail(body.email);
  if (email && !(await allowAuth(c.env.AUTH_RATE_LIMIT_EMAIL, 'AUTH_RATE_LIMIT_EMAIL', authRateKeys.mail(email)))) return busy();
  const order = !isForm && typeof body.order === 'string' ? orderOfPath(orderPath(body.order)) : null;
  if (isValidEmail(email) && !crossSite(request, url)) c.ctx.waitUntil(mailPortalLink(email, language, order, c));
  return isForm ? accessPage('sent', language) : authJson(200, {});
}
