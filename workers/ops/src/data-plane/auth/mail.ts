// Recovery, link and portal-link mails of the auth surface, sent through the ops mailer (PHASE7_SPEC.md §4.9.3).
//
// Rules
//   - `from` is the ops var AUTH_MAIL_FROM; a missing var skips the mail and logs once.
//   - Each mail carries an idempotency key derived from its one-time token row id, so a retried send never sends
//     a second mail.
//   - Log lines carry the mail kind and the provider status only, never an address, a link or a token.
//   - Texts come from shared/src/mail/customer-messages.js in the customer's language (English fallback):
//     recovery uses the `lang` query of the checked redirect (the page language when the reset was asked for), else
//     the language stored at sign-up (raw_user_meta_data.language); the link mail uses the sign-up's language.

import { formatLogLine } from '../../../../shared/src/http/log';
import { LOG_PREFIX } from '../../env';
import type { MailerPort, OutboundMail } from '../../ports/index';
import { customerLanguage, customerText, languageOf, type CustomerLanguage } from '../../../../shared/src/mail/customer-messages.js';

export type AuthMailKind = 'recovery' | 'link' | 'portal';

export interface AuthMailInput {
  from: string;
  to: string;
  link: string;
  /** Id of the row that holds the hash of the link's token. */
  tokenId: string;
  /** Language of the texts (any value; unknown or missing means English). */
  language?: string | null;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function html(paragraphs: readonly string[], link: string, label: string, lang: CustomerLanguage): string {
  const body = paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
  const href = escapeHtml(link);
  return `<!doctype html><html lang="${lang}"><body>${body.replace('{link}', `<a href="${href}">${escapeHtml(label)}</a>`)}</body></html>`;
}

export function recoveryMail(m: AuthMailInput): OutboundMail {
  const lang = customerLanguage(m.language);
  const tx = (key: 'subject' | 'intro' | 'action' | 'button' | 'outro') => customerText(lang, 'password_reset', key);
  const intro = tx('intro');
  const action = tx('action');
  const outro = tx('outro');
  return {
    from: m.from,
    to: [m.to],
    subject: tx('subject'),
    text: `${intro}\n\n${action}\n\n${m.link}\n\n${outro}\n`,
    html: html([intro, action, '{link}', outro], m.link, tx('button'), lang),
    idempotency_key: `auth-recovery:${m.tokenId}`,
  };
}

export function linkMail(m: AuthMailInput): OutboundMail {
  const lang = customerLanguage(m.language);
  const tx = (key: 'subject' | 'intro' | 'action' | 'next' | 'button' | 'outro') => customerText(lang, 'account_link', key);
  const intro = tx('intro');
  const action = tx('action');
  const next = tx('next');
  const outro = tx('outro');
  return {
    from: m.from,
    to: [m.to],
    subject: tx('subject'),
    text: `${intro}\n\n${action}\n\n${m.link}\n\n${next}\n\n${outro}\n`,
    html: html([intro, action, '{link}', next, outro], m.link, tx('button'), lang),
    idempotency_key: `auth-link:${m.tokenId}`,
  };
}

/** The requested sign-in link to the customer portal (access.ts); tokenId is the customer_access_links row. */
export function portalLinkMail(m: AuthMailInput): OutboundMail {
  const lang = customerLanguage(m.language);
  const tx = (key: 'subject' | 'intro' | 'action' | 'button' | 'outro') => customerText(lang, 'portal_link', key);
  return {
    from: m.from,
    to: [m.to],
    subject: tx('subject'),
    text: `${tx('intro')}\n\n${tx('action')}\n\n${m.link}\n\n${tx('outro')}\n`,
    html: html([tx('intro'), tx('action'), '{link}', tx('outro')], m.link, tx('button'), lang),
    idempotency_key: `auth-portal:${m.tokenId}`,
  };
}

/** The language stored at sign-up (raw_user_meta_data.language, JSON text or object), or null. */
export function metadataLanguage(raw: unknown): CustomerLanguage | null {
  let meta = raw;
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta);
    } catch {
      return null;
    }
  }
  return meta && typeof meta === 'object' ? languageOf((meta as Record<string, unknown>).language) : null;
}

/** The `lang` query parameter of a (checked) redirect URL, or null. */
export function redirectLanguage(redirect: string): CustomerLanguage | null {
  try {
    return languageOf(new URL(redirect).searchParams.get('lang'));
  } catch {
    return null;
  }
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
