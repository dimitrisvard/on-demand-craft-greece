// send-user-email of the function router (PHASE7_SPEC.md §4.11 row 28): the dashboard inbox's "send" with the request
// and answer JSON of supabase/functions/send-user-email (src/pages/dashboard/EmailInbox.tsx reads `id`).
//
// Steps
//   1 POST only (405 {error: 'Method not allowed'}); staff only (roleGate 'STAFF'): 401 {error: 'Unauthorized'},
//     403 {error: 'Staff access required'}.
//   2 Body {to, subject, content}: all three non-empty strings (400 {error: 'Missing required fields: to, subject,
//     content'}); `to` exactly one address (400 {error: 'Invalid recipient address'}); subject on one line of at most
//     SUBJECT_MAX characters and content at most CONTENT_MAX_BYTES (400 {error: 'Invalid subject'} / 413).
//   3 Resend through the ops mailer (mail-out/resend.ts): from = var AUTH_MAIL_FROM (fixed, never the caller's),
//     reply_to = the caller's e-mail, the staff-authored HTML as given plus a plain-text alternative derived from it,
//     an Idempotency-Key per call. A refused or failed send answers 502 {error: 'E-mail could not be sent'};
//     AUTH_MAIL_FROM or RESEND_API_KEY missing answers 503.
//   4 user_emails row of the caller (folder 'sent', read, sent_at = now). A failed insert is logged and does not fail
//     the answer (the mail has gone out), as the edge function did.
//   5 200 {success: true, message: 'Email sent successfully', id: <Resend id>}.
// Rules
//   - Unexpected failures answer 503 {error: 'Temporarily unavailable'} (never 500).
//   - Log lines carry the outcome and statuses only: never an address, a subject or a body.

import { nowCanonical } from '../../../../shared/src/data/codec';
import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { isConfigMissing } from '../../agents/config';
import { LOG_PREFIX } from '../../env';
import { resendMailer } from '../../mail-out/resend';
import type { MailerPort } from '../../ports/index';
import { roleGate } from './auth-gate';
import type { FnContext } from './registry';

export const MAX_BODY_BYTES = 1024 * 1024;
export const CONTENT_MAX_BYTES = 512 * 1024;
export const SUBJECT_MAX = 998;
export const ADDRESS_MAX = 254;

export const SEND_USER_EMAIL_ERRORS = Object.freeze({
  method: 'Method not allowed',
  unauthorized: 'Unauthorized',
  forbidden: 'Staff access required',
  invalidJson: 'Invalid JSON body',
  tooLarge: 'Request body too large',
  missing: 'Missing required fields: to, subject, content',
  recipient: 'Invalid recipient address',
  subject: 'Invalid subject',
  notSent: 'E-mail could not be sent',
  unavailable: 'Temporarily unavailable',
});

const ROLE_BODIES = Object.freeze({
  unauthenticated: { error: SEND_USER_EMAIL_ERRORS.unauthorized },
  forbidden: { error: SEND_USER_EMAIL_ERRORS.forbidden },
});

/** One plain address: no display name, no list, no spaces or angle brackets. */
const ADDRESS_RE = /^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+\.[^\s@,;:<>()[\]"\\]+$/;

export interface SendUserEmailDeps {
  /** The mailer (default the Resend adapter over RESEND_API_KEY / RESEND_API_BASE). */
  mailer?: (fc: FnContext) => MailerPort;
}

function json(status: number, body: unknown): Response {
  return jsonResponse(status, body);
}

function log(event: string, fields: Record<string, string | number | boolean | undefined>): void {
  console.log(formatLogLine(LOG_PREFIX, event, fields));
}

/** True for exactly one plain e-mail address. */
export function isSingleAddress(to: string): boolean {
  return to.length <= ADDRESS_MAX && ADDRESS_RE.test(to);
}

const ENTITIES: Readonly<Record<string, string>> = Object.freeze({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' });

/** A plain-text rendering of the HTML body (the text part of the mail). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
      if (name[0] === '#') {
        const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
      }
      return ENTITIES[name.toLowerCase()] ?? whole;
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function handleSendUserEmail(request: Request, fc: FnContext, deps: SendUserEmailDeps = {}): Promise<Response> {
  try {
    if (request.method !== 'POST') return json(405, { error: SEND_USER_EMAIL_ERRORS.method });
    const refused = roleGate(fc, 'STAFF', ROLE_BODIES);
    if (refused) return refused;
    const uid = fc.principal.kind === 'user' ? fc.principal.uid : null;
    const callerEmail = fc.auth?.email ?? (fc.principal.kind === 'user' ? fc.principal.email : null) ?? null;

    const declared = Number(request.headers.get('content-length') ?? '');
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return json(413, { error: SEND_USER_EMAIL_ERRORS.tooLarge });
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return json(413, { error: SEND_USER_EMAIL_ERRORS.tooLarge });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return json(400, { error: SEND_USER_EMAIL_ERRORS.invalidJson });
      body = parsed as Record<string, unknown>;
    } catch {
      return json(400, { error: SEND_USER_EMAIL_ERRORS.invalidJson });
    }
    const { to, subject, content } = body;
    if (typeof to !== 'string' || to.trim() === '' || typeof subject !== 'string' || subject === '' || typeof content !== 'string' || content === '') {
      return json(400, { error: SEND_USER_EMAIL_ERRORS.missing });
    }
    const recipient = to.trim();
    if (!isSingleAddress(recipient)) return json(400, { error: SEND_USER_EMAIL_ERRORS.recipient });
    // eslint-disable-next-line no-control-regex
    if (subject.length > SUBJECT_MAX || /[\u0000-\u001f\u007f]/.test(subject)) return json(400, { error: SEND_USER_EMAIL_ERRORS.subject });
    if (new TextEncoder().encode(content).byteLength > CONTENT_MAX_BYTES) return json(413, { error: SEND_USER_EMAIL_ERRORS.tooLarge });

    const from = fc.env.AUTH_MAIL_FROM;
    if (!from) {
      log('fn send-user-email config missing', { names: 'AUTH_MAIL_FROM' });
      return json(503, { error: SEND_USER_EMAIL_ERRORS.unavailable });
    }
    const mailer = deps.mailer ? deps.mailer(fc) : resendMailer({ apiKey: fc.env.RESEND_API_KEY, baseUrl: fc.env.RESEND_API_BASE });
    let sent: Awaited<ReturnType<MailerPort['send']>>;
    try {
      sent = await mailer.send({
        from,
        to: [recipient],
        ...(callerEmail ? { reply_to: callerEmail } : {}),
        subject,
        text: htmlToText(content) || ' ',
        html: content,
        idempotency_key: `send-user-email:${fc.uuid()}`,
      });
    } catch (error) {
      if (isConfigMissing(error)) {
        log('fn send-user-email config missing', { names: 'RESEND_API_KEY' });
        return json(503, { error: SEND_USER_EMAIL_ERRORS.unavailable });
      }
      throw error;
    }
    if (!sent.ok) {
      log('fn send-user-email not sent', { status: sent.status, retryable: sent.retryable });
      return json(502, { error: SEND_USER_EMAIL_ERRORS.notSent });
    }

    const now = nowCanonical(fc.now());
    try {
      await fc.driver.all({
        sql: 'INSERT INTO user_emails (id, user_id, sender, recipient, subject, content, folder, read, sent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        params: [fc.uuid(), uid, callerEmail || 'Me', recipient, subject, content, 'sent', 1, now, now],
      });
    } catch (error) {
      log('fn send-user-email record failed', { error: error instanceof Error ? error.name : 'error' });
    }
    log('fn send-user-email', { outcome: 'sent' });
    return json(200, { success: true, message: 'Email sent successfully', id: sent.provider_id });
  } catch (error) {
    log('fn send-user-email failed', { error: error instanceof Error ? error.name : 'error' });
    return json(503, { error: SEND_USER_EMAIL_ERRORS.unavailable });
  }
}

/** /functions/v1/send-user-email (STAFF). */
export async function sendUserEmail(request: Request, rest: string, fc: FnContext): Promise<Response> {
  void rest;
  return handleSendUserEmail(request, fc);
}
