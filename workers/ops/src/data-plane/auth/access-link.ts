// Links in mails that open a page without a password (roadmap WP 2.1): the one place that creates, checks and uses up
// the rows of customer_access_links. Every package that puts such a link in a mail calls createAccessLink().
//
//   const link = await createAccessLink({ env, driver }, { email, purpose: 'portal', subject: { type: 'rfq', id }, language });
//   if (link) mail(link.url);      // null = write the mail without the link
//
// Purposes (ACCESS_PURPOSES): one entry per kind of link: how long it lives, which flag must be on, who may never get
// one, and the page it opens. A new purpose adds an entry and its own page; that page checks the token with
// readAccessLink() and uses it up with consumeAccessLink(). Only 'portal' links start a session (access.ts).
//
// Rules
//   - The secret of a link is 32 random bytes. D1 holds its SHA-256 only, and no log line or error of ours names it.
//   - The link carries the secret as the query parameter 'token', the first one of the address (accessPath). Until December
//     2026 it stood behind '#'. That part is never sent to a server, so every mail program and link checker that rewrites
//     links dropped it, and the customer got a page without a secret. A query parameter survives the rewriting, a redirect,
//     a reload and "open in another window". First, because a program that cuts the address at '&', or writes it as '&amp;',
//     then harms the language only, and the row knows that too. What the parameter costs, and what covers it:
//       a link checker that fetches the address    opening the page changes nothing; only the button's POST does
//       request logs of the platform               they may hold the address. Our own log lines name the path only. The
//                                                  secret works once and for a few days
//       the browser history of a shared computer   the same: after the button the address is worthless
//       the referrer                               the page sends none and loads nothing (access-page.ts)
//   - A 'portal' link is never created for an address that must sign in with a password: an account with a staff,
//     admin or partner role or a role in a tenant, the address of a production partner, or a deleted account
//     (privilegedAddressSql). The caller's answer to the visitor must not say so.
//   - createAccessLink never throws: a link that cannot be created is null, and the mail goes out without it.
//   - A link works once and until expires_at. The retention job deletes rows 30 days after they expired.

import { formatLogLine } from '../../../../shared/src/http/log';
import type { SqlDriver, SqlStatement } from '../../../../shared/src/data/types';
import { customerLanguage, type CustomerLanguage } from '../../../../shared/src/mail/customer-messages.js';
import { readFlag, type AgentFlagKey } from '../../agents/flags';
import { LOG_PREFIX, type OpsEnv } from '../../env';
import { siteOrigin } from './redirects';
import { canonicalNow, isOneTimeTokenShape, newOneTimeToken, sha256Hex } from './tokens';
import { isValidEmail, normaliseEmail } from './users';

export interface AccessPurpose {
  /** Lifetime of a link in days. */
  days: number;
  /** The flag that must be on; null = the caller has its own switch. */
  flag: AgentFlagKey | null;
  /** True: no link for an address that must sign in with a password (see the header). */
  customersOnly: boolean;
  /** The page on the site that takes the secret as the query parameter 'token'. */
  path: string;
}

export const ACCESS_PURPOSES = {
  /** Signs the customer in and opens the customer portal (access.ts). */
  portal: { days: 7, flag: 'quote.no_account', customersOnly: true, path: '/auth/v1/access' },
} as const satisfies Readonly<Record<string, AccessPurpose>>;

export type AccessPurposeKey = keyof typeof ACCESS_PURPOSES;

export interface AccessLinkDeps {
  env: { FLAGS?: KVNamespace; SITE_ORIGIN?: string };
  driver: SqlDriver;
  now?(): Date;
  uuid?(): string;
}

export interface AccessLinkInput {
  email: string;
  purpose: AccessPurposeKey;
  /** The record the link is about; a 'portal' link of {type: 'rfq'} opens that request, of {type: 'order'} that order. */
  subject?: { type: string; id: string };
  /** Language of the page (unknown or missing = English). */
  language?: string | null;
}

export interface AccessLink { id: string; url: string; expires_at: string }

/** Creation limits of requested links (access.ts); a link in a confirmation mail has none. */
export interface AccessLinkLimit { gapSeconds: number; perDay: number }

/**
 * SQL condition: the address (one bound, lower-case) belongs to somebody who signs in with a password only. Bind the
 * address PRIVILEGED_PARAMS times.
 */
export const PRIVILEGED_PARAMS = 2;
export function privilegedAddressSql(email = '?'): string {
  return `(EXISTS (SELECT 1 FROM production_partners pp WHERE pp.status = 'partner' AND lower(trim(pp.email)) = ${email}) `
    + `OR EXISTS (SELECT 1 FROM auth_users pu WHERE lower(pu.email) = ${email} AND (pu.deleted_at IS NOT NULL `
    + "OR EXISTS (SELECT 1 FROM user_roles pr WHERE pr.user_id = pu.id AND pr.role <> 'customer') "
    + "OR EXISTS (SELECT 1 FROM user_tenant_roles pt WHERE pt.user_id = pu.id AND pt.role <> 'customer'))))";
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}

/** The path and query of the page of a link. The secret holds [A-Za-z0-9_-] only, so nothing in the address needs escaping
 *  but the '&' in HTML. */
export function accessPath(purpose: AccessPurposeKey, language: CustomerLanguage, token: string): string {
  return `${ACCESS_PURPOSES[purpose].path}?token=${token}&lang=${language}`;
}

/** Creates a link and returns its address, or null (rules in the header). */
export async function createAccessLink(deps: AccessLinkDeps, input: AccessLinkInput, limit?: AccessLinkLimit): Promise<AccessLink | null> {
  const purpose: AccessPurpose = ACCESS_PURPOSES[input.purpose];
  try {
    const email = normaliseEmail(input.email);
    if (!isValidEmail(email)) return null;
    if (purpose.flag && !(await readFlag(deps.env as OpsEnv, purpose.flag)).enabled) return null;
    const nowDate = deps.now?.() ?? new Date();
    const now = canonicalNow(nowDate);
    const id = deps.uuid?.() ?? crypto.randomUUID();
    const { token, sha256 } = await newOneTimeToken();
    const expiresAt = canonicalNow(new Date(nowDate.getTime() + purpose.days * 86_400_000));
    const language = customerLanguage(input.language);
    const statement: SqlStatement = {
      sql: 'INSERT INTO customer_access_links (id, token_sha256, email, purpose, subject_type, subject_id, language, expires_at, used_at, created_at) '
        + 'SELECT ?, ?, ?, ?, ?, ?, ?, ?, NULL, ? WHERE 1',
      params: [id, sha256, email, input.purpose, input.subject?.type ?? null, input.subject?.id ?? null, language, expiresAt, now],
    };
    if (purpose.customersOnly) {
      statement.sql += ` AND NOT ${privilegedAddressSql()}`;
      for (let i = 0; i < PRIVILEGED_PARAMS; i++) statement.params.push(email);
    }
    if (limit) {
      // Requested links name nothing or the order the visitor wanted to open; links of our own mails name a request.
      const recent = 'SELECT count(*) FROM customer_access_links WHERE email = ? AND purpose = ? AND (subject_type IS NULL OR subject_type = \'order\') AND created_at > ?';
      statement.sql += ` AND (${recent}) = 0 AND (${recent}) < ?`;
      statement.params.push(
        email, input.purpose, canonicalNow(new Date(nowDate.getTime() - limit.gapSeconds * 1000)),
        email, input.purpose, canonicalNow(new Date(nowDate.getTime() - 86_400_000)), limit.perDay,
      );
    }
    statement.sql += ' RETURNING id';
    const [result] = await deps.driver.batch([statement]);
    if ((result?.rows.length ?? 0) === 0) return null;
    return { id, url: `${siteOrigin({ SITE_ORIGIN: deps.env.SITE_ORIGIN ?? '' })}${accessPath(input.purpose, language, token)}`, expires_at: expiresAt };
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'access link failed', { purpose: input.purpose, error: errorName(error) }));
    return null;
  }
}

export interface AccessLinkRow { id: string; email: string; subject_type: string | null; subject_id: string | null; language: string | null }

const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function rowOf(row: Record<string, unknown> | undefined): AccessLinkRow | null {
  if (!row) return null;
  return { id: String(row.id), email: String(row.email), subject_type: text(row.subject_type), subject_id: text(row.subject_id), language: text(row.language) };
}

const LIVE = 'token_sha256 = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?';
const COLUMNS = 'id, email, subject_type, subject_id, language';

/** The live link of a secret (unused, not expired, of this purpose), or null. Does not use it up. */
export async function readAccessLink(deps: Pick<AccessLinkDeps, 'driver' | 'now'>, token: unknown, purpose: AccessPurposeKey): Promise<AccessLinkRow | null> {
  if (!isOneTimeTokenShape(token)) return null;
  const result = await deps.driver.all({
    sql: `SELECT ${COLUMNS} FROM customer_access_links WHERE ${LIVE}`,
    params: [await sha256Hex(token), purpose, canonicalNow(deps.now?.() ?? new Date())],
  });
  return rowOf(result.rows[0]);
}

/** What became of the link of a secret: for the words of a page, never for a decision (consumeAccessLink decides). */
export type AccessLinkState = 'live' | 'used' | 'expired' | 'unknown';

/** The state of the link of a secret and the language of its mail. Does not use it up. */
export async function accessLinkState(deps: Pick<AccessLinkDeps, 'driver' | 'now'>, token: unknown, purpose: AccessPurposeKey): Promise<{ state: AccessLinkState; language: string | null }> {
  if (!isOneTimeTokenShape(token)) return { state: 'unknown', language: null };
  const { rows } = await deps.driver.all({
    sql: "SELECT CASE WHEN used_at IS NOT NULL THEN 'used' WHEN expires_at > ? THEN 'live' ELSE 'expired' END AS state, language FROM customer_access_links WHERE token_sha256 = ? AND purpose = ?",
    params: [canonicalNow(deps.now?.() ?? new Date()), await sha256Hex(token), purpose],
  });
  return rows[0] ? { state: rows[0].state as AccessLinkState, language: text(rows[0].language) } : { state: 'unknown', language: null };
}

/** Uses a link up and returns it; null when it was not live. Of two calls at once exactly one gets the row. */
export async function consumeAccessLink(deps: Pick<AccessLinkDeps, 'driver' | 'now'>, token: unknown, purpose: AccessPurposeKey): Promise<AccessLinkRow | null> {
  if (!isOneTimeTokenShape(token)) return null;
  const now = canonicalNow(deps.now?.() ?? new Date());
  const [result] = await deps.driver.batch([{
    sql: `UPDATE customer_access_links SET used_at = ? WHERE ${LIVE} RETURNING ${COLUMNS}`,
    params: [now, await sha256Hex(token), purpose, now],
  }]);
  return rowOf(result?.rows[0]);
}
