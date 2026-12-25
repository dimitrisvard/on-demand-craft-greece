// The owner's mailbox as far as outreach may use it (roadmap WP 6.2): search, the head of a message, the labels of a conversation, and a new draft.
//
//   openMailbox(ports, db, { address } | { id })   the mailbox, or why it cannot be used
//
// THIS CHANNEL NEVER SENDS (PLAN section 2, rules 5 and 6). Google's permission for drafts (gmail.compose) allows sending as
// well, so the wall is here: every request goes through call(), which knows four addresses and refuses anything else.
// None of them sends. test/outreach/no-send.test.ts checks this file, the folder and a whole run.
//
// Rules
//   - A refusal is a state (MailboxState), never retried. Only 'google_unavailable' can pass by itself.
//   - Texts of Google, addresses and tokens never reach an error, a log line or a result.
//   - users.drafts.create takes {message: {raw, threadId}} and answers {id, message: {id, threadId}}; a draft that was sent
//     is gone and the sent message has another id, so a sent mail is found by search
//     (developers.google.com/workspace/gmail/api/guides/drafts, read 25 Dec 2026).

import { allowsOne } from '../../../shared/src/google/permissions';
import type { Db } from '../db/postgrest';
import { GmailTokenStore } from '../db/repos/senders';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';

export type MailboxState = 'no_mailbox' | 'permission_missing' | 'reconnect_needed' | 'google_unavailable';

export class MailboxError extends Error {
  constructor(readonly state: MailboxState | 'draft_refused') {
    super(state);
    this.name = 'MailboxError';
  }
}

const GMAIL = 'https://gmail.googleapis.com/gmail/v1';
const TIMEOUT_MS = 15_000;
/** The only address this channel writes to. */
export const GMAIL_WRITES = ['/users/me/drafts'] as const;
/** Everything this channel may ask Google for. */
const ALLOWED: ReadonlyArray<readonly [method: 'GET' | 'POST', path: RegExp]> = [
  ['GET', /^\/users\/me\/messages$/],
  ['GET', /^\/users\/me\/messages\/[A-Za-z0-9_-]+$/],
  ['GET', /^\/users\/me\/threads\/[A-Za-z0-9_-]+$/],
  ['POST', new RegExp(`^${GMAIL_WRITES[0]}$`)],
];

export interface FoundMessage {
  id: string;
  thread_id: string;
}
export interface MessageHead {
  message_id: string | null;
  at: string | null;
}
export interface NewMail {
  from_name: string;
  to: string;
  subject: string;
  body: string;
  in_reply_to?: string | null;
}

/** A header value in ASCII: encoded words of whole characters (RFC 2047), or the text itself. Line breaks are removed. */
export function headerText(s: string): string {
  const clean = s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (/^[\x20-\x7e]*$/.test(clean) && !clean.includes('=?') && clean.length <= 60) return clean;
  const words: string[] = [];
  let chunk = '';
  const bytes = (t: string) => new TextEncoder().encode(t).length;
  for (const ch of clean) {
    if (bytes(chunk + ch) > 45) {
      words.push(chunk);
      chunk = '';
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${base64(new TextEncoder().encode(w))}?=`).join('\r\n ');
}

function base64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** Plain text, no tracking, no HTML. */
export function mimeText(from: string, m: NewMail): string {
  const box = (a: string): string => {
    if (!/^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+$/.test(a)) throw new MailboxError('draft_refused');
    return a;
  };
  const name = headerText(m.from_name.replace(/["\\]/g, ''));
  const reply = m.in_reply_to && /^<[^\s<>]{1,900}>$/.test(m.in_reply_to) ? [`In-Reply-To: ${m.in_reply_to}`, `References: ${m.in_reply_to}`] : [];
  const body = base64(new TextEncoder().encode(m.body.replace(/\r?\n/g, '\r\n'))).replace(/.{76}/g, '$&\r\n');
  return [
    `From: ${name.startsWith('=?') ? name : `"${name}"`} <${box(from)}>`, `To: ${box(m.to)}`, `Subject: ${headerText(m.subject)}`, ...reply,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', body,
  ].join('\r\n');
}

export class OutreachMailbox {
  constructor(
    readonly account_id: string,
    readonly address: string,
    private readonly token: string,
    private readonly o: { base?: string; fetch?: typeof fetch } = {},
  ) {}

  private async call(method: 'GET' | 'POST', path: string, query: URLSearchParams | null, body?: unknown): Promise<Record<string, unknown>> {
    if (!ALLOWED.some(([m, re]) => m === method && re.test(path))) throw new MailboxError('draft_refused');
    let res: Response;
    try {
      res = await (this.o.fetch ?? fetch)(`${(this.o.base ?? GMAIL).replace(/\/+$/, '')}${path}${query ? `?${query}` : ''}`, {
        method,
        headers: { authorization: `Bearer ${this.token}`, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new MailboxError('google_unavailable');
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return data;
    if (res.status === 401) throw new MailboxError('reconnect_needed');
    // 403 is a missing permission or a limit; the reason tells (developers.google.com/workspace/gmail/api/guides/handle-errors).
    if (res.status === 403) throw new MailboxError(/insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/.test(JSON.stringify(data)) ? 'permission_missing' : 'google_unavailable');
    if (res.status === 429 || res.status >= 500) throw new MailboxError('google_unavailable');
    throw new MailboxError('draft_refused');
  }

  /** Newest first. */
  async search(q: string, max = 10): Promise<FoundMessage[]> {
    const data = await this.call('GET', '/users/me/messages', new URLSearchParams({ q, maxResults: String(max) }));
    return (Array.isArray(data.messages) ? (data.messages as Array<{ id?: unknown; threadId?: unknown }>) : [])
      .filter((m): m is { id: string; threadId: string } => typeof m.id === 'string' && typeof m.threadId === 'string')
      .map((m) => ({ id: m.id, thread_id: m.threadId }));
  }

  async head(id: string): Promise<MessageHead> {
    const q = new URLSearchParams({ format: 'metadata' });
    q.append('metadataHeaders', 'Message-ID');
    const data = await this.call('GET', `/users/me/messages/${encodeURIComponent(id)}`, q);
    const headers = (data.payload as { headers?: Array<{ name?: string; value?: string }> } | undefined)?.headers ?? [];
    const at = Number(data.internalDate);
    return { message_id: headers.find((h) => h.name?.toLowerCase() === 'message-id')?.value ?? null, at: Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null };
  }

  /** Whether somebody else wrote in this conversation: a message that is neither sent by us nor a draft. An answer can come
   *  from another domain than the one we wrote to. */
  async answered(threadId: string): Promise<boolean> {
    const data = await this.call('GET', `/users/me/threads/${encodeURIComponent(threadId)}`, new URLSearchParams({ format: 'minimal' }));
    const messages = Array.isArray(data.messages) ? (data.messages as Array<{ labelIds?: unknown }>) : [];
    return messages.some((m) => Array.isArray(m.labelIds) && !m.labelIds.includes('SENT') && !m.labelIds.includes('DRAFT'));
  }

  /** Puts a draft into the mailbox; the id of its message. */
  async createDraft(m: NewMail, threadId?: string): Promise<string> {
    const raw = base64(new TextEncoder().encode(mimeText(this.address, m))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const data = await this.call('POST', '/users/me/drafts', null, { message: { raw, ...(threadId ? { threadId } : {}) } });
    const id = (data.message as { id?: unknown } | undefined)?.id;
    if (typeof id !== 'string' || !id) throw new MailboxError('google_unavailable');
    return id;
  }
}

/** Opens a draft in Gmail. The form of this address is not documented by Google (assumption); when it does not find the
 *  draft, Gmail shows the folder "Drafts". */
export function gmailDraftUrl(messageId: string): string {
  return `https://mail.google.com/mail/#drafts/${encodeURIComponent(messageId)}`;
}

interface AccountRow extends Record<string, unknown> {
  id: string;
  email: string;
  provider: string;
  is_active: boolean;
}

/** Whether the account is switched on for campaigns does not matter here. */
export async function openMailbox(env: OpsEnv, ports: Pick<Ports, 'db' | 'gmail'>, which: { address: string } | { id: string }, fetchImpl?: typeof fetch): Promise<OutreachMailbox | MailboxState> {
  const db: Db = ports.db;
  const [account] = await db.select<AccountRow>('marketing_sender_accounts', {
    columns: 'id,email,provider,is_active',
    filters: [['provider', 'eq', 'google_workspace'], 'id' in which ? ['id', 'eq', which.id] : ['email', 'ilike', which.address.trim()]],
    limit: 1,
  });
  const config = account ? await new GmailTokenStore(db).readProviderConfig(account.id) : null;
  if (!account || !config?.refresh_token) return 'no_mailbox';
  if (!allowsOne('gmail_drafts', config.scopes) || !allowsOne('gmail_read', config.scopes)) return 'permission_missing';
  const token = await ports.gmail.accessToken({ ...account, provider_config: config });
  if ('error' in token) return token.error === 'invalid_grant' ? 'reconnect_needed' : 'google_unavailable';
  return new OutreachMailbox(account.id, account.email, token.token, { base: env.GMAIL_API_BASE, fetch: fetchImpl });
}
