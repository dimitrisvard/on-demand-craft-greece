// The mails of one quote (moved out of workflows/quote.ts with roadmap WP 2.3, because the drafts mechanism sends the same
// mails after a tap): building, sending and recording.
//
//   number   0 = the quote with its PDF, 1-3 = follow-ups in the same thread, 4 = the closing question with its answer
//            links (outcomes/links.ts)
//   text     the texts stored in quote_workflows.drafts, or the text of an approved draft
// Rules
//   - Every address is read here and never returned; nothing here logs one.
//   - A quote with choices gets one fixed sentence in the mail's language that says where to choose (roadmap WP 2.4); it
//     stands above the closing line of the approved text.
//   - The number gives the Message-ID, so a mail of a quote has the same id whoever sends it.
//   - The answer links are ours (fixed labels in the mail's language, signed addresses); the model writes only the text
//     above them.

import { NonRetryableError } from 'cloudflare:workflows';
import { customerText } from '../../../shared/src/mail/customer-messages.js';
import { hasChoices } from '../../../shared/src/business/quote-options';
import { need } from '../agents/config';
import type { Db } from '../db/postgrest';
import { getQuoteWorkflow, LIVE_QUOTE_STATUSES, patchQuoteWorkflow, quotePdfKey, recordOutbound } from '../db/repos/quote-workflows';
import type { OpsEnv } from '../env';
import { reasonLinks } from '../outcomes/links';
import { bytesToBase64 } from '../pdf/trim';
import type { MailerPort, Ports } from '../ports/index';
import { quoteIdempotencyKey, quoteMessageId, replyHeaders, withBrackets } from './mime-ids';
import { offerFileName, quoteMail } from './templates';

export interface MailText {
  subject: string;
  body_text: string;
}

/** quote_workflows.drafts: the approved texts of this version. */
export interface QuoteDrafts extends MailText {
  language: string;
  followups: MailText[];
  /** The closing question of a lost or expired quote (from quote.cover_email@v2 on). */
  closing?: MailText;
  prompt: string;
  edited_by?: string;
}

export type FollowUpNo = 1 | 2 | 3;
export const CLOSING_NO = 4;
export type QuoteMailNo = 0 | FollowUpNo | typeof CLOSING_NO;

export function isQuoteMailNo(v: unknown): v is QuoteMailNo {
  return v === 0 || v === 1 || v === 2 || v === 3 || v === CLOSING_NO;
}

/** The stored text of mail k, or null when there is none. */
export function quoteMailText(drafts: QuoteDrafts | null, k: QuoteMailNo): MailText | null {
  const text = k === 0 ? drafts : k === CLOSING_NO ? drafts?.closing : drafts?.followups?.[k - 1];
  return text?.subject && text.body_text ? { subject: text.subject, body_text: text.body_text } : null;
}

/** The text with one more paragraph, above a last paragraph that is only the closing line. */
export function withSentence(body: string, sentence: string): string {
  const paragraphs = body.trimEnd().split(/\n{2,}/);
  const closing = /microns ?hub\.?$/i.test(paragraphs[paragraphs.length - 1]) && paragraphs[paragraphs.length - 1].length <= 80 && paragraphs.length > 1 ? paragraphs.pop() : undefined;
  return [...paragraphs, sentence, ...(closing === undefined ? [] : [closing])].join('\n\n');
}

export interface QuoteRef {
  rfq_id: string;
  rfq_number: string;
  version: number;
  quote_workflow_id: string;
}

export interface SendDeps {
  env: OpsEnv;
  ports: Ports;
}

export interface Contact {
  company: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  address_lines: string[];
  country: string | null;
}

/** The buyer's contact data: the RFQ's contact fields, completed from the linked customer. */
export async function readContact(db: Db, rfqId: string): Promise<Contact> {
  const rfq = (
    await db.select<Record<string, unknown>>('rfqs', {
      columns: 'company_name,contact_first_name,contact_last_name,contact_email,contact_phone,address,city,zip_code,country,customer_id',
      filters: [['id', 'eq', rfqId]],
      limit: 1,
    })
  )[0];
  if (!rfq) throw new NonRetryableError('rfq_missing');
  let customer: Record<string, unknown> | undefined;
  if (typeof rfq.customer_id === 'string') {
    customer = (
      await db.select<Record<string, unknown>>('customers', {
        columns: 'company_name,first_name,last_name,email,phone,street_address,city,zip_code,country',
        filters: [['id', 'eq', rfq.customer_id]],
        limit: 1,
      })
    )[0];
  }
  const s = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const street = s(rfq.address) ?? s(customer?.street_address);
  const city = [s(rfq.zip_code) ?? s(customer?.zip_code), s(rfq.city) ?? s(customer?.city)].filter(Boolean).join(' ');
  return {
    company: s(rfq.company_name) ?? s(customer?.company_name),
    first_name: s(rfq.contact_first_name) ?? s(customer?.first_name),
    last_name: s(rfq.contact_last_name) ?? s(customer?.last_name),
    email: s(rfq.contact_email) ?? s(customer?.email),
    phone: s(rfq.contact_phone) ?? s(customer?.phone),
    address_lines: [street, city].filter((x): x is string => Boolean(x)),
    country: s(rfq.country) ?? s(customer?.country),
  };
}

/** Whether a mail can be addressed at all. */
export function isMailAddress(v: string | null | undefined): v is string {
  return typeof v === 'string' && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v);
}

/** Sends mail k. `own`: the text and idempotency key of an approved draft instead of the stored ones. */
export async function sendQuoteMail(d: SendDeps, q: QuoteRef, k: QuoteMailNo, own?: MailText & { idempotency_key: string }): ReturnType<MailerPort['send']> {
  const { env, ports } = d;
  need(env, 'QUOTE_FROM', 'QUOTE_REPLY_TO', 'MESSAGE_ID_DOMAIN');
  const row = await getQuoteWorkflow(ports.db, q.quote_workflow_id);
  const drafts = row?.drafts as unknown as QuoteDrafts | null;
  const text = own ?? quoteMailText(drafts, k);
  if (!drafts || !text) throw new NonRetryableError('drafts_missing');
  const contact = await readContact(ports.db, q.rfq_id);
  if (!isMailAddress(contact.email)) throw new NonRetryableError('recipient_missing');
  let pdf: { filename: string; base64: string } | undefined;
  if (k === 0) {
    const object = await ports.blob.get(quotePdfKey(q.rfq_id, q.version));
    if (!object) throw new NonRetryableError('quote_pdf_missing');
    pdf = { filename: offerFileName(q.rfq_number, q.version), base64: bytesToBase64(new Uint8Array(await new Response(object.body).arrayBuffer())) };
  }
  let answers: Parameters<typeof quoteMail>[0]['answers'];
  if (k === CLOSING_NO) {
    // Resend compares a repeated key with the first mail, so the links must not depend on the clock of a retry.
    const base = new Date(row?.sent_at ?? ports.clock.now());
    answers = {
      links: (await reasonLinks(env, q.quote_workflow_id, base)).map((l) => ({ label: customerText(drafts.language, 'quote_reason', l.reason), url: l.url })),
      close: `${customerText(drafts.language, 'common', 'regards')}\nMicrons Hub`,
    };
  }
  const first = quoteMessageId(q.quote_workflow_id, 0, env.MESSAGE_ID_DOMAIN);
  return ports.mailer.send(quoteMail({
    from: env.QUOTE_FROM,
    reply_to: env.QUOTE_REPLY_TO,
    to: contact.email,
    subject: text.subject,
    body_text: k === 0 && hasChoices(row?.pricing) ? withSentence(text.body_text, customerText(drafts.language, 'quote_options', 'choose')) : text.body_text,
    quote_workflow_id: q.quote_workflow_id,
    message_id: quoteMessageId(q.quote_workflow_id, k, env.MESSAGE_ID_DOMAIN),
    idempotency_key: own?.idempotency_key ?? quoteIdempotencyKey(q.quote_workflow_id, k === 0 ? 'send' : k === CLOSING_NO ? 'closing' : k),
    pdf,
    answers,
    reply_headers: k === 0 ? undefined : replyHeaders(first, row?.outbound_message_ids ?? []),
  }));
}

/** Records the ids of mail k (ours and the provider's), moves a waiting quote on, and mirrors the ids into RfqThread.
 *  The closing question leaves last_event_at alone: on a quote that is over it says when it ended. */
export async function recordQuoteMail(d: SendDeps, q: QuoteRef, k: QuoteMailNo, providerId: string): Promise<{ sent_at: string }> {
  const { env, ports } = d;
  need(env, 'MESSAGE_ID_DOMAIN', 'RFQ_THREAD');
  const id = (n: number): string => quoteMessageId(q.quote_workflow_id, n, env.MESSAGE_ID_DOMAIN);
  const theirs = withBrackets(await ports.mailer.fetchMessageId(providerId));
  const sentAt = ports.clock.now().toISOString();
  const ids = await recordOutbound(ports.db, q.quote_workflow_id, { message_ids: [id(k), theirs], resend_ids: [providerId] }, k === 0 ? { sent_at: sentAt, status: 'sent', current_step: 'record-send', last_event_at: sentAt } : k === CLOSING_NO ? {} : { last_event_at: sentAt });
  if (k !== 0 && k !== CLOSING_NO) {
    // counted from the ids: with one tap per follow-up an earlier one may never have been sent
    const follow_ups_sent = ([1, 2, 3] as const).filter((n) => ids.includes(id(n))).length;
    await patchQuoteWorkflow(ports.db, q.quote_workflow_id, { status: 'follow_up', follow_ups_sent, current_step: `follow-up-${k}` }, LIVE_QUOTE_STATUSES);
  }
  const thread = env.RFQ_THREAD.get(env.RFQ_THREAD.idFromName(q.rfq_id)) as unknown as { registerOutbound(ids: string[], quote: string): Promise<void> };
  await thread.registerOutbound(ids, q.quote_workflow_id);
  return { sent_at: sentAt };
}
