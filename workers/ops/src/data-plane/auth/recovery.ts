// POST /auth/v1/recover (PHASE7_SPEC.md §4.9.3, F7-30).
//
// Rules
//   - The answer is 200 {} for every address, known or not, and is produced after the same work on both paths (the
//     user look-up and the redirect check), so neither the answer nor its timing tells which addresses exist.
//   - For a known user the token and the mail are written in ctx.waitUntil, after the answer: a recovery token
//     (32 random bytes, SHA-256 stored, 1 h) is issued only when the user received none in the last 60 s; the mail
//     goes through the ops mailer from AUTH_MAIL_FROM with the link
//     `<origin of the checked redirect>/auth/v1/verify?token=<t>&type=recovery&lang=<language>` (the token issuer stays
//     fixed), whose page has the button that uses it up (link.ts).
//   - Limits: ip:<ip> and mail:<e-mail> (429 over_email_send_rate_limit).

import { RECOVERY_RESEND_GAP_SEC, RECOVERY_TOKEN_TTL_SEC } from '../../../../shared/src/data/constants';
import { formatLogLine } from '../../../../shared/src/http/log';
import { LOG_PREFIX } from '../../env';
import { authError, authJson, MSG } from './errors';
import { verifyLink } from './link';
import { afterAnswer, mailFrom, metadataLanguage, recoveryMail, redirectLanguage, sendAuthMail } from './mail';
import { allowAuth, authRateKeys, clientIp } from './rate-limit';
import { checkRedirect, fallbackRedirect } from './redirects';
import type { AuthCall } from './router';
import { canonicalNow, newOneTimeToken } from './tokens';
import { normaliseEmail, userByEmail, type AuthUserRow } from './users';

async function issueRecovery(user: AuthUserRow, redirect: string, nowDate: Date, c: AuthCall): Promise<void> {
  await afterAnswer();
  try {
    const from = mailFrom(c.env);
    if (!from) return;
    const { token, sha256 } = await newOneTimeToken();
    const tokenId = c.uuid();
    const createdAt = canonicalNow(nowDate);
    const expiresAt = canonicalNow(new Date(nowDate.getTime() + RECOVERY_TOKEN_TTL_SEC * 1000));
    const recentSince = canonicalNow(new Date(nowDate.getTime() - RECOVERY_RESEND_GAP_SEC * 1000));
    const inserted = await c.driver.batch([{
      sql: 'INSERT INTO auth_one_time_tokens (id, user_id, token_type, token_sha256, redirect_to, created_at, expires_at, used_at) '
        + "SELECT ?, ?, 'recovery', ?, ?, ?, ?, NULL "
        + "WHERE NOT EXISTS (SELECT 1 FROM auth_one_time_tokens WHERE user_id = ? AND token_type = 'recovery' AND created_at > ?) RETURNING id",
      params: [tokenId, user.id, sha256, redirect, createdAt, expiresAt, user.id, recentSince],
    }]);
    if ((inserted[0]?.rows.length ?? 0) === 0) return;
    const language = redirectLanguage(redirect) ?? metadataLanguage(user.raw_user_meta_data);
    await sendAuthMail(c.mailer, 'recovery', recoveryMail({ from, to: user.email, link: verifyLink(redirect, token, 'recovery', language), tokenId, language }));
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'auth recovery failed', { error: error instanceof Error ? error.name : 'unknown' }));
  }
}

export async function handleRecover(request: Request, url: URL, body: Record<string, unknown>, c: AuthCall): Promise<Response> {
  if (!(await allowAuth(c.env.AUTH_RATE_LIMIT_IP, 'AUTH_RATE_LIMIT_IP', authRateKeys.ip(clientIp(request))))) {
    return authError(429, 'over_email_send_rate_limit', MSG.emailRateLimit);
  }
  const email = normaliseEmail(body.email);
  if (email && !(await allowAuth(c.env.AUTH_RATE_LIMIT_EMAIL, 'AUTH_RATE_LIMIT_EMAIL', authRateKeys.mail(email)))) {
    return authError(429, 'over_email_send_rate_limit', MSG.emailRateLimit);
  }
  const nowDate = c.now();
  const user = email ? await userByEmail(c.driver, email) : null;
  const rc = { env: c.env, driver: c.driver, requestUrl: url, nowMs: nowDate.getTime() };
  const redirect = (await checkRedirect(url.searchParams.get('redirect_to'), rc)) ?? fallbackRedirect(c.env);
  if (user) c.ctx.waitUntil(issueRecovery(user, redirect, nowDate, c));
  return authJson(200, {});
}
