// POST /auth/v1/signup and hook S1 (PHASE7_SPEC.md §4.8 rows 1-3, §4.9.3, F7-11).
//
// Rules
//   - Sign-up is auto-confirmed (email_confirmed_at = confirmed_at = now) and answers a session. `data` is stored as
//     raw_user_meta_data (a JSON object of at most 16 KB).
//   - Validation order: e-mail format (400), password policy (422), existing account (422 user_already_exists; a
//     concurrent sign-up that loses the unique key answers the same).
//   - Hook S1, in the same batch as the user row; every statement is guarded, so S1 never fails a sign-up:
//       role      user_roles 'customer' (ON CONFLICT DO NOTHING);
//       (a)       the address of a production_partners row (an applicant of WP 9.5 is none: anybody can
//                 type an address into that form): no customer row and no link;
//       (b)       the address of a customers row without an account: nothing is linked now; a `link` token is
//                 issued (link.ts) and its mail sent after the answer; the button behind it links the rows and hands the
//                 account to the holder of the mailbox (link.ts);
//       (c)       no customers row has the address: one new row (user_id, email, names, contact_name = trimmed join
//                 of the names or NULL, company_name = metadata company_name, else the name, else the e-mail,
//                 status 'active');
//       (d)       a row with the address that belongs to another account: left alone, nothing linked.
//   - The link redirect is `<request origin>/reset-password` when the request host passes the redirect check, else
//     `${SITE_ORIGIN}/reset-password`: the opener of the link chooses the password of the account there.

import { authError, authJson, MSG } from './errors';
import { linkMail, mailFrom, metadataLanguage, sendAuthMail, afterAnswer } from './mail';
import { hashPassword, passwordProblem } from './passwords';
import { allowAuth, authRateKeys, clientIp } from './rate-limit';
import { checkRedirect, siteOrigin } from './redirects';
import type { AuthCall } from './router';
import { LINK_REDIRECT_PATH, linkTokenStatement, verifyLink } from './link';
import { newSessionStatements, sessionBody } from './sessions';
import { canonicalNow } from './tokens';
import { DEFAULT_APP_METADATA, emailTaken, isValidEmail, metadataInput, metadataText, normaliseEmail, type AuthUserRow } from './users';
import type { SqlStatement } from '../../../../shared/src/data/types';

function trimmedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Columns of the S1 (c) customer row derived from the sign-up metadata. */
export function customerFields(email: string, meta: Record<string, unknown>): {
  first_name: string | null; last_name: string | null; contact_name: string | null; company_name: string;
} {
  const first = trimmedText(meta.first_name);
  const last = trimmedText(meta.last_name);
  const contact = [first, last].filter(Boolean).join(' ');
  const company = trimmedText(meta.company_name);
  return {
    first_name: first || null,
    last_name: last || null,
    contact_name: contact || null,
    company_name: company || contact || email,
  };
}

/** True for the unique-key failure of auth_users.email: a D1 message, or a SqlError of the driver (shape and cause). */
function isUniqueEmailViolation(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const message = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
    if (/UNIQUE constraint failed: auth_users\.email/i.test(message)) return true;
    const shape = (e as { shape?: { kind?: unknown; table?: unknown; constraint?: unknown } }).shape;
    if (shape?.kind === 'unique' && (shape.table === 'auth_users' || shape.constraint === 'auth_users_email_key')) return true;
  }
  return false;
}

export async function handleSignup(request: Request, url: URL, body: Record<string, unknown>, c: AuthCall): Promise<Response> {
  if (!(await allowAuth(c.env.AUTH_RATE_LIMIT_IP, 'AUTH_RATE_LIMIT_IP', authRateKeys.ip(clientIp(request))))) {
    return authError(429, 'over_request_rate_limit', MSG.requestRateLimit);
  }
  const email = normaliseEmail(body.email);
  if (!isValidEmail(email)) return authError(400, 'validation_failed', MSG.invalidEmail);
  const problem = passwordProblem(body.password);
  if (problem) {
    return problem.code === 'weak_password'
      ? authError(422, 'weak_password', problem.message, { weak_password: { reasons: problem.reasons ?? ['length'] } })
      : authError(422, problem.code, problem.message);
  }
  const meta = metadataInput(body.data) ?? {};
  const metaText = metadataText(meta);
  if (await emailTaken(c.driver, email)) return authError(422, 'user_already_exists', MSG.userAlreadyExists);

  const password = body.password as string;
  const hash = await hashPassword(password);
  const nowDate = c.now();
  const now = canonicalNow(nowDate);
  const userId = c.uuid();
  const rc = { env: c.env, driver: c.driver, requestUrl: url, nowMs: nowDate.getTime() };
  const linkRedirect = (await checkRedirect(`${url.origin}${LINK_REDIRECT_PATH}`, rc)) ?? `${siteOrigin(c.env)}${LINK_REDIRECT_PATH}`;
  const link = await linkTokenStatement({ tokenId: c.uuid(), userId, email, redirect: linkRedirect, now: nowDate });
  const fields = customerFields(email, meta);
  const session = await newSessionStatements(userId, 'password', { secret: c.secret, now: nowDate, uuid: c.uuid });

  const statements: SqlStatement[] = [
    {
      sql: 'INSERT INTO auth_users (id, email, encrypted_password, email_confirmed_at, confirmed_at, last_sign_in_at, created_at, updated_at, '
        + 'raw_app_meta_data, raw_user_meta_data, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)',
      params: [userId, email, hash, now, now, now, now, now, DEFAULT_APP_METADATA, metaText],
    },
    {
      sql: "INSERT INTO user_roles (id, user_id, role, created_at) VALUES (?, ?, 'customer', ?) ON CONFLICT DO NOTHING",
      params: [c.uuid(), userId, now],
    },
    link.statement,
    {
      sql: 'INSERT INTO customers (id, user_id, email, first_name, last_name, contact_name, company_name, status, created_at, updated_at) '
        + "SELECT ?, ?, ?, ?, ?, ?, ?, 'active', ?, ? "
        + 'WHERE NOT EXISTS (SELECT 1 FROM production_partners WHERE lower(email) = ? AND status = \'partner\') '
        + 'AND NOT EXISTS (SELECT 1 FROM customers WHERE email IS NOT NULL AND lower(email) = ?) ON CONFLICT DO NOTHING',
      params: [c.uuid(), userId, email, fields.first_name, fields.last_name, fields.contact_name, fields.company_name, now, now, email, email],
    },
    ...session.statements,
  ];

  let results;
  try {
    results = await c.driver.batch(statements);
  } catch (error) {
    if (isUniqueEmailViolation(error)) return authError(422, 'user_already_exists', MSG.userAlreadyExists);
    throw error;
  }

  const user: AuthUserRow = {
    id: userId,
    email,
    encrypted_password: hash,
    email_confirmed_at: now,
    confirmed_at: now,
    last_sign_in_at: now,
    created_at: now,
    updated_at: now,
    raw_app_meta_data: DEFAULT_APP_METADATA,
    raw_user_meta_data: metaText,
    deleted_at: null,
  };
  const answer = authJson(200, await sessionBody(user, {
    sessionId: session.sessionId, amr: 'password', sessionCreatedAt: session.createdAt, refreshToken: session.refresh.token,
  }, { ...c, now: nowDate }));

  // The link mail is scheduled last, once the answer exists, and starts one macrotask later.
  if ((results[2]?.rows.length ?? 0) > 0) {
    const from = mailFrom(c.env);
    if (from) {
      const language = metadataLanguage(meta);
      const mail = linkMail({ from, to: email, link: verifyLink(linkRedirect, link.token, 'link', language), tokenId: link.tokenId, language });
      c.ctx.waitUntil(afterAnswer().then(() => sendAuthMail(c.mailer, 'link', mail)));
    }
  }
  return answer;
}
