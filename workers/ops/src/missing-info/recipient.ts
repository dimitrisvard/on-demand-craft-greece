// Who gets the questions about a request, and in which thread (roadmap WP 4.3).
//
// Rules
//   - The recipient is the request's contact, else the linked customer. Never an automatic address (no-reply, daemon,
//     notification and the like) and never one of our own request mailboxes.
//   - In the thread only when the contact wrote the mail the request came from. The mail of a platform or a directory
//     is not the customer's: he gets a normal mail, as after a web request.
//   - The contact's own mail must not be automatic either: read from the stored message; when that is gone nobody is asked.
//   - Whoever gets no acknowledgement because a program wrote (mail-out/rfq-ack.ts: isNoReplyAddress(), the header
//     automaticHeader() of mail-in/parse.ts) gets no questions either: both mails answer the same request.

import type { Db } from '../db/postgrest';
import type { InboundEmailRow } from '../db/repos/inbound-emails';
import type { OpsEnv } from '../env';
import { isEmailAddress, mailSignals, triageRules } from '../mail-in/intake';
import { parseMime } from '../mail-in/parse';
import { MAX_REFERENCES, withBrackets } from '../mail-out/mime-ids';
import { isNoReplyAddress } from '../mail-out/rfq-ack';
import type { Ports } from '../ports/index';

const AUTOMATIC =
  /^(.*[._+-])?(no|not|non|never|do-?not|dont)[._-]?(reply|respond|replies|responder|antworten)([._+-].*)?$|^(.*[._+-])?(noreply|donotreply)|^(mailer-daemon|postmaster|daemon|bounces?|notifications?|notify|alerts?|automated?|automailer|autoresponder|robot|bot|system|mailer|newsletters?|listserv|majordomo|root|abuse)([._+-].*)?$/i;

export function isAutomaticAddress(address: string): boolean {
  return AUTOMATIC.test(address.split('@')[0] ?? '');
}

/** May we write to it at all? null = yes, else the reason. */
export function recipientProblem(env: Pick<OpsEnv, 'MESSAGE_ID_DOMAIN'>, address: string | null): 'no_recipient' | 'automatic_address' | null {
  if (!address || !isEmailAddress(address)) return 'no_recipient';
  if (isAutomaticAddress(address) || isNoReplyAddress(address)) return 'automatic_address';
  return env.MESSAGE_ID_DOMAIN && address.endsWith(`@${env.MESSAGE_ID_DOMAIN.toLowerCase()}`) ? 'automatic_address' : null;
}

export interface Contact {
  email: string | null;
  name: string;
}

export async function contactOf(db: Db, rfq: Record<string, unknown>): Promise<Contact> {
  const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  let customer: Record<string, unknown> = {};
  if (!s(rfq.contact_email) && s(rfq.customer_id)) {
    customer = (await db.select('customers', { columns: 'email,first_name,last_name', filters: [['id', 'eq', s(rfq.customer_id)]], limit: 1 }))[0] ?? {};
  }
  const email = (s(rfq.contact_email) || s(customer.email)).toLowerCase() || null;
  const name = [s(rfq.contact_first_name) || s(customer.first_name), s(rfq.contact_last_name) || s(customer.last_name)].filter(Boolean).join(' ');
  return { email, name };
}

/** True when the recipient wrote the inbound mail himself. */
export function wroteIt(inbound: InboundEmailRow | null, email: string): inbound is InboundEmailRow {
  return inbound !== null && inbound.from_email.trim().toLowerCase() === email;
}

/** Reply headers for the thread of the inbound mail; null when it had no usable Message-ID. */
export function threadHeaders(inbound: Pick<InboundEmailRow, 'message_id' | 'references_ids'>): { 'In-Reply-To': string; References: string } | null {
  const own = withBrackets(inbound.message_id);
  // A mail without a Message-ID is stored with a hash in its place.
  if (!own?.includes('@')) return null;
  const earlier = (Array.isArray(inbound.references_ids) ? inbound.references_ids : []).map(withBrackets).filter((id): id is string => id !== null && id !== own);
  return { 'In-Reply-To': own, References: [...new Set(earlier)].slice(-(MAX_REFERENCES - 1)).concat(own).join(' ') };
}

/** null = a person wrote it, as far as the headers tell. */
export async function automaticMail(ports: Pick<Ports, 'blob'>, inbound: InboundEmailRow): Promise<'automatic_mail' | 'mail_gone' | null> {
  const raw = inbound.raw_r2_key ? await ports.blob.get(inbound.raw_r2_key) : null;
  if (!raw) return 'mail_gone';
  const mail = await parseMime(await new Response(raw.body).arrayBuffer());
  if (mail.headers.automatic) return 'automatic_mail';
  const { reason } = triageRules(mailSignals(mail, inbound.auth_results, inbound.attachments ?? []));
  return reason === 'undecided' || reason === 'dmarc_fail_no_attachment' ? null : 'automatic_mail';
}
