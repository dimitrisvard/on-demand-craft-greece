// send-user-email of the function router (PHASE7_SPEC.md §4.11 row 28): the dashboard inbox's "send" with the request
// and answer JSON of supabase/functions/send-user-email (src/pages/dashboard/EmailInbox.tsx reads `id`).
//
// Steps
//   1 POST only (405 {error: 'Method not allowed'}); staff only (roleGate 'STAFF'): 401 {error: 'Unauthorized'},
//     403 {error: 'Staff access required'}.
//   2 Body of at most MAX_BODY_BYTES (413 {error: 'Request body too large'}) {to, subject, content}: all three
//     non-empty strings (400 {error: 'Missing required fields: to, subject, content'}); `to` exactly one RFC 5322
//     mailbox (mailboxAddress: `addr`, `Name <addr>` or `"Quoted, Name" <addr>`; no list, no control character; else
//     400 {error: 'Invalid recipient address'}); subject on one line of at most SUBJECT_MAX characters (400 {error:
//     'Invalid subject'}); content at most CONTENT_MAX_BYTES (413), so the sent row fits a D1 row.
//   3 Resend through the ops mailer (mail-out/resend.ts): to = [the mailbox as given, display name included], from =
//     var AUTH_MAIL_FROM (fixed, never the caller's), reply_to = the caller's e-mail, the staff-authored HTML as given
//     plus a plain-text alternative derived from it (htmlToText, linear in the body length), an Idempotency-Key per
//     call. A refused or failed send answers 502 {error: 'E-mail could not be sent'}; AUTH_MAIL_FROM or
//     RESEND_API_KEY missing answers 503.
//   4 user_emails row of the caller (recipient = the same mailbox, folder 'sent', read, sent_at = the request time),
//     written through the data engine as the service principal (F7-13: defaults and hooks come from the engine). A
//     failed insert is logged and does not fail the answer (the mail has gone out), as the edge function did.
//   5 200 {success: true, message: 'Email sent successfully', id: <Resend id>}.
// Rules
//   - Unexpected failures answer 503 {error: 'Temporarily unavailable'} (never 500).
//   - Log lines carry the outcome and statuses only: never an address, a subject or a body.

import type { DataPrincipal, WriteOptions } from '../../../../shared/src/data/types';
import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { isConfigMissing } from '../../agents/config';
import { LOG_PREFIX } from '../../env';
import { resendMailer } from '../../mail-out/resend';
import type { MailerPort } from '../../ports/index';
import { roleGate } from './auth-gate';
import type { FnContext } from './registry';

/** D1's largest string, BLOB or row (bytes): the user_emails 'sent' row must fit in it. */
export const D1_MAX_ROW_BYTES = 2_000_000;
/** The HTML body: just under the D1 row, leaving room for the row's other columns (subject, addresses, times). */
export const CONTENT_MAX_BYTES = 1_900_000;
/** The request body: room for CONTENT_MAX_BYTES after JSON escaping (a quote, backslash or line end takes two bytes);
 *  the /rest/v1 body cap. */
export const MAX_BODY_BYTES = 4 * 1024 * 1024;
export const SUBJECT_MAX = 998;
/** An addr-spec (RFC 5321 path limit). */
export const ADDRESS_MAX = 254;
/** A whole mailbox: display name, angle brackets and addr-spec. */
export const MAILBOX_MAX = 512;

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

/** One plain address (addr-spec): no display name, no list, no spaces or angle brackets. */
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

/** True for exactly one plain e-mail address (an addr-spec). */
export function isSingleAddress(to: string): boolean {
  return to.length <= ADDRESS_MAX && ADDRESS_RE.test(to);
}

/** C0 controls (CR and LF among them), DEL, C1 controls and the Unicode line and paragraph separators. */
// eslint-disable-next-line no-control-regex
const MAILBOX_CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/** RFC 5322 specials that may not stand unquoted in a display name ('.' is allowed, as obs-phrase does). */
const PHRASE_SPECIALS: ReadonlySet<string> = new Set(['(', ')', '<', '>', '[', ']', ':', ';', '@', '\\', ',']);
/** The angle address that ends a name-addr: '<' addr-spec '>' with nothing after it. */
const ANGLE_ADDR_RE = /^<([^<>]*)>$/;

/**
 * The addr-spec of `to` when it is exactly one RFC 5322 mailbox, else null. Accepted: a plain address, or an
 * optional display name followed by `<address>`, the display name being words of plain text and "quoted strings"
 * (a backslash escapes the next character inside quotes). Refused: CR, LF and every other control character
 * (MAILBOX_CONTROL_RE); a list separator or another special outside quotes, so `a <x@y>, b <z@y>` and `Doe, John
 * <x@y>` are refused while `"Doe, John" <x@y>` is one mailbox; an unterminated quoted string; text after the
 * closing '>'; a mailbox longer than MAILBOX_MAX; an address isSingleAddress refuses.
 */
export function mailboxAddress(to: string): string | null {
  if (to.length === 0 || to.length > MAILBOX_MAX || MAILBOX_CONTROL_RE.test(to)) return null;
  if (!to.includes('<')) return isSingleAddress(to) ? to : null;
  let i = 0;
  while (i < to.length) {
    const c = to[i];
    if (c === '<') break;
    if (c === '"') {
      i += 1;
      while (i < to.length && to[i] !== '"') i += to[i] === '\\' ? 2 : 1;
      if (i >= to.length) return null; // no closing quote
      i += 1;
      continue;
    }
    if (PHRASE_SPECIALS.has(c)) return null;
    i += 1;
  }
  const angle = ANGLE_ADDR_RE.exec(to.slice(i));
  if (!angle) return null;
  return isSingleAddress(angle[1]) ? angle[1] : null;
}

const ENTITIES: Readonly<Record<string, string>> = Object.freeze({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' });

/** Elements whose content is not text: dropped up to their closing tag, or to the end of the body when it is missing. */
const DROPPED_CONTENT_TAGS: ReadonlySet<string> = new Set(['script', 'style']);
/** Closing tags that end a line of the text part (`<br>` does too). */
const LINE_END_TAGS: ReadonlySet<string> = new Set(['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'blockquote']);
const ENTITY_RE = /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi;

function isAsciiLetter(c: number): boolean {
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

function isAsciiDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

/** The lower-case name of the tag whose text runs from `from` to `to` (after '<' or '</'), or ''. */
function tagNameAt(html: string, from: number, to: number): string {
  if (from >= to || !isAsciiLetter(html.charCodeAt(from))) return '';
  let end = from + 1;
  while (end < to && (isAsciiLetter(html.charCodeAt(end)) || isAsciiDigit(html.charCodeAt(end)))) end += 1;
  return html.slice(from, end).toLowerCase();
}

/** The line without trailing spaces and tabs. */
function trimLineEnd(line: string): string {
  let end = line.length;
  while (end > 0) {
    const c = line.charCodeAt(end - 1);
    if (c !== 32 && c !== 9) break;
    end -= 1;
  }
  return end === line.length ? line : line.slice(0, end);
}

function decodeEntity(whole: string, name: string): string {
  if (name[0] === '#') {
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  }
  return ENTITIES[name.toLowerCase()] ?? whole;
}

/**
 * A plain-text rendering of the HTML body (the text part of the mail). One forward scan, so the time is linear in
 * the body length whatever its shape: a `<` without a later `>` is kept as text, `<…>` is a tag and is removed (`<br>`
 * and the closing tags of LINE_END_TAGS become a line end), script and style content is dropped up to its closing
 * tag, or to the end of the body when there is none; then entities are decoded, trailing blanks of each line removed
 * and runs of blank lines reduced to one.
 */
export function htmlToText(html: string): string {
  const parts: string[] = [];
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf('<', i);
    if (open < 0) {
      parts.push(html.slice(i));
      break;
    }
    if (open > i) parts.push(html.slice(i, open));
    const close = html.indexOf('>', open + 1);
    if (close < 0) {
      parts.push(html.slice(open));
      break;
    }
    const closing = html.charCodeAt(open + 1) === 47; // '/'
    const name = tagNameAt(html, closing ? open + 2 : open + 1, close);
    i = close + 1;
    if (!closing && DROPPED_CONTENT_TAGS.has(name)) {
      // One forward search per dropped element; when it fails, the rest of the body is that element's content.
      const end = new RegExp(`</${name}\\s*>`, 'gi');
      end.lastIndex = i;
      const found = end.exec(html);
      if (!found) break;
      i = found.index + found[0].length;
      continue;
    }
    if ((!closing && name === 'br') || (closing && LINE_END_TAGS.has(name))) parts.push('\n');
  }
  return parts
    .join('')
    .replace(ENTITY_RE, decodeEntity)
    .split('\n')
    .map(trimLineEnd)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const SERVICE: DataPrincipal = Object.freeze({ kind: 'service' });
const NO_RETURN: WriteOptions = Object.freeze({ onConflict: null, resolution: null, returning: null, missingDefault: false, columns: null, single: false });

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
    // One mailbox, sent to Resend and stored in the sent row in the same form: as given (display name included),
    // outer blanks trimmed.
    const recipient = to.trim();
    if (mailboxAddress(recipient) === null) return json(400, { error: SEND_USER_EMAIL_ERRORS.recipient });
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

    try {
      const service = await fc.engine.context(SERVICE);
      await fc.engine.insert(
        'user_emails',
        [{ id: fc.uuid(), user_id: uid, sender: callerEmail || 'Me', recipient, subject, content, folder: 'sent', read: true, sent_at: service.now }],
        NO_RETURN,
        service,
      );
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
