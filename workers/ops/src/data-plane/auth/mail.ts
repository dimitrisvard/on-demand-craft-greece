// Recovery and link mails of the auth surface, sent through the ops mailer (PHASE7_SPEC.md §4.9.3).
//
// Rules
//   - `from` is the ops var AUTH_MAIL_FROM; a missing var skips the mail and logs once.
//   - Each mail carries an idempotency key derived from its one-time token row id, so a retried send never sends
//     a second mail.
//   - Log lines carry the mail kind and the provider status only, never an address, a link or a token.

import { formatLogLine } from '../../../../shared/src/http/log';
import { LOG_PREFIX } from '../../env';
import type { MailerPort, OutboundMail } from '../../ports/index';

export type AuthMailKind = 'recovery' | 'link';

export interface AuthMailInput {
  from: string;
  to: string;
  link: string;
  /** auth_one_time_tokens.id of the token the link carries. */
  tokenId: string;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function html(paragraphs: readonly string[], link: string, label: string): string {
  const body = paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
  const href = escapeHtml(link);
  return `<!doctype html><html><body>${body.replace('{link}', `<a href="${href}">${escapeHtml(label)}</a>`)}</body></html>`;
}

export function recoveryMail(m: AuthMailInput): OutboundMail {
  const intro = 'We received a request to reset the password of your Microns Hub account.';
  const action = 'Open this link within one hour to choose a new password:';
  const outro = 'If you did not ask for this, you can ignore this e-mail; your password stays as it is.';
  return {
    from: m.from,
    to: [m.to],
    subject: 'Reset your Microns Hub password',
    text: `${intro}\n\n${action}\n\n${m.link}\n\n${outro}\n`,
    html: html([intro, action, '{link}', outro], m.link, 'Choose a new password'),
    idempotency_key: `auth-recovery:${m.tokenId}`,
  };
}

export function linkMail(m: AuthMailInput): OutboundMail {
  const intro = 'A new Microns Hub account was registered with this e-mail address, which we already know from earlier requests.';
  const action = 'Open this link within 24 hours to confirm the address and see those requests in the account:';
  const next = 'You will then choose the password of the account. Every other sign-in of the account ends, and the password given at registration no longer works.';
  const outro = 'If you did not register, you can ignore this e-mail; nothing is linked until the link is opened.';
  return {
    from: m.from,
    to: [m.to],
    subject: 'Confirm your e-mail address to see your earlier requests',
    text: `${intro}\n\n${action}\n\n${m.link}\n\n${next}\n\n${outro}\n`,
    html: html([intro, action, '{link}', next, outro], m.link, 'Confirm my e-mail address'),
    idempotency_key: `auth-link:${m.tokenId}`,
  };
}

let missingFromLogged = false;

/** The sender address, or null (logged once) when AUTH_MAIL_FROM is not set. */
export function mailFrom(env: { AUTH_MAIL_FROM?: string }): string | null {
  const from = env.AUTH_MAIL_FROM?.trim();
  if (from) return from;
  if (!missingFromLogged) {
    missingFromLogged = true;
    console.error(formatLogLine(LOG_PREFIX, 'auth mail not configured', { missing: 'AUTH_MAIL_FROM' }));
  }
  return null;
}

/** Sends one auth mail; true when the provider accepted it. Never throws. */
export async function sendAuthMail(mailer: MailerPort, kind: AuthMailKind, mail: OutboundMail): Promise<boolean> {
  try {
    const result = await mailer.send(mail);
    if (result.ok) return true;
    console.error(formatLogLine(LOG_PREFIX, 'auth mail failed', { kind, status: result.status }));
    return false;
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'auth mail failed', { kind, error: error instanceof Error ? error.name : 'unknown' }));
    return false;
  }
}

/** Yields one macrotask, so a handler's answer is produced before background mail work starts. */
export function afterAnswer(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
