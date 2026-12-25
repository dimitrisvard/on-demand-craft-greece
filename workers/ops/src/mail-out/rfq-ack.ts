// The acknowledgement of a request that came by e-mail (roadmap WP 2.2): one short mail to the sender with the RFQ
// number and, while quote.no_account is on, the sign-in link of WP 2.1. RfqIntakeWorkflow calls sendRfqAck() in its
// step 'acknowledge', after a person confirmed the request.
//
// Sent only when all of this holds (ackBlocker() and sendRfqAck()):
//   - agent.rfq_intake is on, its mode is 'assist' and value.ack is true, read again at the moment of sending: never in
//     shadow, never in auto;
//   - a person confirmed the card of this mail in mode 'assist';
//   - the request came from its sender. The customer of a platform or directory mail is an address written in the text,
//     which anybody can write: it gets no automatic mail;
//   - no program answers a program (mail loops): no header of automatic or list mail (mail-in/parse.ts automaticHeader),
//     no no-reply, bounce or list address, no address of ours.
//
// Rules
//   - Once per RFQ: the agent_runs row (agent 'rfq_intake.ack', key = RFQ id) is the claim and the record. A finished
//     row never sends again. A row left open (the step was cut off) sends again with the same Idempotency-Key, and only
//     while Resend keeps that key (24 h).
//   - A new try has a new sign-in link, so its content differs. Resend then answers 409 when it has the first mail: the
//     outcome is 'unclear' and nothing more is sent.
//   - The mail holds nothing the sender wrote: no name, no subject, no file name, no part. Only the RFQ number, the
//     number of files, and the sender's message id in In-Reply-To when it looks like one.
//   - It says that it is automatic (Auto-Submitted: auto-replied), so no auto-reply answers it.
//   - The outcome never fails the intake; the 'RFQ created' notice names it. No address, link or text of the mail is in
//     a step result, a row or a log line.

import type { SqlDriver } from '../../../shared/src/data/types';
import { customerLanguage, customerText, greeting, type CustomerKey } from '../../../shared/src/mail/customer-messages.js';
import { isConfigMissing } from '../agents/config';
import { readFlag } from '../agents/flags';
import { closeRun, EMPTY_USAGE, isFinal, openRun } from '../agents/runs';
import { createAccessLink } from '../data-plane/auth/access-link';
import { DEFAULT_NOTIFY_TO, escapeHtml, NOTIFY_FROM, portalButton, SITE_ORIGIN } from '../data-plane/rfq-notify';
import { getRun } from '../db/repos/agent-runs';
import type { OpsEnv } from '../env';
import { isEmailAddress } from '../mail-in/intake';
import type { OutboundMail, Ports } from '../ports/index';

export const ACK_AGENT = 'rfq_intake.ack' as const;
/** A claim older than this is not sent again: Resend keeps an Idempotency-Key for 24 hours. */
export const RESEND_WINDOW_MS = 23 * 60 * 60_000;

/** Why no acknowledgement went out (fixed codes; ACK_TEXT has the words of the notice). */
export type AckReason =
  | 'switched_off'
  | 'not_assist'
  | 'platform_mail'
  | 'no_address'
  | 'automatic_mail'
  | 'no_reply_address'
  | 'own_address'
  | 'send_failed';

export type AckOutcome = { outcome: 'sent' } | { outcome: 'unclear' } | { outcome: 'not_sent'; reason: AckReason };

const REASON_TEXT: Readonly<Record<AckReason, string>> = {
  switched_off: 'switched off',
  not_assist: 'the agent is not in assist mode',
  platform_mail: 'platform mail, write to the contact yourself',
  no_address: 'no valid sender address',
  automatic_mail: 'the mail was sent by a program or a list',
  no_reply_address: 'the sender is a no-reply address',
  own_address: 'the sender is our own address',
  send_failed: 'the mail service refused it, write to the customer yourself',
};

/** The words of the 'RFQ created' notice. */
export function ackText(a: AckOutcome): string {
  if (a.outcome === 'sent') return 'sent';
  if (a.outcome === 'unclear') return 'unclear, look in the mail service before you write';
  return `not sent (${REASON_TEXT[a.reason] ?? 'unknown reason'})`;
}

const OWN_DOMAIN = /(?:^|\.)micronshub\.eu$/;
/** The part before the @ of senders nobody reads: no-reply in its spellings, bounces, lists and mail systems. */
const NO_REPLY = [
  /(?:^|[._+-])(?:no|not|never|dont|do[._-]?not)[._-]?(?:reply|replay|respond|response|answer)/,
  /(?:^|[._+-])(?:nicht[._-]?antworten|keine[._-]?antwort|ne[._-]?pas[._-]?repondre|no[._-]?responder|non[._-]?rispondere|nao[._-]?responda|niet[._-]?beantwoorden)/,
  /^(?:mailer-daemon|postmaster|daemon|root|nobody|devnull|abuse|listserv|majordomo)$/,
  /^(?:bounces?|return|verp|prvs|srs[01]?|notifications?|notify|alerts?|newsletters?|autoresponder|auto-?reply|automailer)(?:$|[._+=-])/,
  /[._+-](?:bounces?|unsubscribe)$/,
  /^owner-/,
];

/** True for an address whose mailbox no person reads. */
export function isNoReplyAddress(email: string): boolean {
  const local = email.slice(0, email.lastIndexOf('@')).toLowerCase();
  return NO_REPLY.some((re) => re.test(local));
}

/** Pure: why this sender gets no automatic mail, or null. */
export function ackBlocker(i: { from_email: string | null; automatic: string | null; platform: boolean }): AckReason | null {
  if (i.platform) return 'platform_mail';
  if (!isEmailAddress(i.from_email)) return 'no_address';
  const email = i.from_email.trim().toLowerCase();
  if (OWN_DOMAIN.test(email.slice(email.lastIndexOf('@') + 1))) return 'own_address';
  if (i.automatic) return 'automatic_mail';
  if (isNoReplyAddress(email)) return 'no_reply_address';
  return null;
}

/** The sender's Message-ID as a header value, or null: it is untrusted, so only a plain <id@host> goes out again. */
export function safeMessageId(id: string | null | undefined): string | null {
  const v = String(id ?? '').trim();
  return /^<[A-Za-z0-9!#$%&'*+/=?^_`{|}~.@-]{3,250}>$/.test(v) ? v : null;
}

export interface AckMail {
  to: string;
  rfq_id: string;
  rfq_number: string;
  /** Files stored with the request. */
  files: number;
  language: string | null;
  message_id: string | null;
  portal_url: string | null;
}

/** Pure: the mail (see the rules above). */
export function ackMail(i: AckMail): OutboundMail {
  const lang = customerLanguage(i.language);
  const own = (key: CustomerKey<'rfq_received_email'>) => customerText(lang, 'rfq_received_email', key, { number: i.rfq_number, count: i.files });
  const tx = (key: CustomerKey<'rfq_received'>) => customerText(lang, 'rfq_received', key, { number: i.rfq_number });
  const lines = [
    greeting(lang, null),
    '',
    own('thanks'),
    ...(i.files > 0 ? [own('files_count')] : []),
    '',
    tx('next_heading'),
    tx('step1'),
    tx('step2'),
    tx('step3'),
    '',
    ...(i.portal_url ? [tx('portal'), i.portal_url, ''] : []),
    own('add'),
    '',
    customerText(lang, 'common', 'regards'),
    'Microns Hub',
    SITE_ORIGIN,
  ];
  const html = `<div lang="${lang}" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#23282B">`
    + lines.map((l) => (l === '' ? '<br>' : l === i.portal_url ? portalButton(l, tx('portal_button')) : `<div>${escapeHtml(l)}</div>`)).join('') + '</div>';
  const replyTo = safeMessageId(i.message_id);
  return {
    from: NOTIFY_FROM,
    to: [i.to],
    reply_to: DEFAULT_NOTIFY_TO,
    subject: own('subject'),
    text: lines.join('\n'),
    html,
    headers: {
      'Auto-Submitted': 'auto-replied',
      'X-Auto-Response-Suppress': 'All',
      ...(replyTo ? { 'In-Reply-To': replyTo, References: replyTo } : {}),
    },
    idempotency_key: ackKey(i.rfq_id),
  };
}

export function ackKey(rfqId: string): string {
  return `rfq-ack:${rfqId}`;
}

export interface AckInput {
  rfq_id: string;
  rfq_number: string;
  files: number;
  language: string | null;
  /** The From address of the mail (untrusted). */
  from_email: string | null;
  message_id: string | null;
  automatic: string | null;
  /** The mail came from a platform or directory (its kind, its route or a sender rule); its sender is not the customer. */
  platform: boolean;
  tenant_id: string;
  parent_run_id: string;
}

export interface AckDeps {
  env: OpsEnv;
  ports: Pick<Ports, 'db' | 'mailer' | 'clock'>;
  /** For the sign-in link; null = the mail goes out without one. */
  driver: SqlDriver | null;
}

const NO_USAGE = { ...EMPTY_USAGE, by_step: {} };

/** Sends the acknowledgement of a confirmed request (rules in the header). Throws only for a failure worth a new try. */
export async function sendRfqAck(d: AckDeps, i: AckInput): Promise<AckOutcome> {
  const { db } = d.ports;
  const flag = await readFlag(d.env, 'agent.rfq_intake', i.tenant_id);
  if (!flag.enabled || flag.value.ack !== true) return { outcome: 'not_sent', reason: 'switched_off' };
  if (flag.mode !== 'assist') return { outcome: 'not_sent', reason: 'not_assist' };
  const blocked = ackBlocker(i);
  if (blocked) return { outcome: 'not_sent', reason: blocked };

  const claim = await openRun(db, {
    agent: ACK_AGENT,
    trigger: 'workflow',
    idempotency_key: i.rfq_id,
    workflow_name: 'rfq-intake',
    parent_run_id: i.parent_run_id,
    subject_type: 'rfq',
    subject_id: i.rfq_id,
    tenant_id: i.tenant_id,
  });
  const run = claim.created ? null : await getRun(db, claim.run_id);
  if (isFinal(claim.status)) return outcomeOfRun(run?.status ?? claim.status, run?.output ?? null);
  const close = async (a: AckOutcome, extra: Record<string, unknown> = {}): Promise<AckOutcome> => {
    await closeRun(db, claim.run_id, a.outcome === 'not_sent' ? { status: 'failed', error: a.reason, output: { outcome: a.outcome, ...extra } } : { status: 'succeeded', output: { outcome: a.outcome, ...extra } }, NO_USAGE);
    return a;
  };
  if (run && d.ports.clock.now().getTime() - Date.parse(run.started_at) > RESEND_WINDOW_MS) return close({ outcome: 'unclear' }, { reason: 'interrupted' });

  const to = String(i.from_email).trim().toLowerCase();
  const link = d.driver
    ? await createAccessLink({ env: d.env, driver: d.driver, now: () => d.ports.clock.now() }, { email: to, purpose: 'portal', subject: { type: 'rfq', id: i.rfq_id }, language: i.language })
    : null;
  const mail = ackMail({ to, rfq_id: i.rfq_id, rfq_number: i.rfq_number, files: i.files, language: i.language, message_id: i.message_id, portal_url: link?.url ?? null });
  const facts = { language: customerLanguage(i.language), portal_link: link !== null };
  let sent: Awaited<ReturnType<typeof d.ports.mailer.send>>;
  try {
    sent = await d.ports.mailer.send(mail);
  } catch (error) {
    // No mail service set up: nothing was sent, and another try would not help.
    if (isConfigMissing(error)) return close({ outcome: 'not_sent', reason: 'send_failed' }, { ...facts, status: 0 });
    throw error;
  }
  if (sent.ok) return close({ outcome: 'sent' }, { ...facts, provider_id: sent.provider_id });
  if (sent.retryable) throw new Error(`ack_send ${sent.status}`);
  // 409: the key was used with another content, so an earlier try of this step reached the mail service.
  if (sent.status === 409) return close({ outcome: 'unclear' }, { ...facts, reason: 'key_used' });
  return close({ outcome: 'not_sent', reason: 'send_failed' }, { ...facts, status: sent.status });
}

/** Every try failed: closes the claim, so that no later run sends a late acknowledgement. */
export async function abandonRfqAck(d: Pick<AckDeps, 'ports'>, i: Pick<AckInput, 'rfq_id' | 'tenant_id'>): Promise<AckOutcome> {
  const { db } = d.ports;
  const claim = await openRun(db, { agent: ACK_AGENT, trigger: 'workflow', idempotency_key: i.rfq_id, subject_type: 'rfq', subject_id: i.rfq_id, tenant_id: i.tenant_id });
  const run = claim.created ? null : await getRun(db, claim.run_id);
  if (isFinal(claim.status)) return outcomeOfRun(run?.status ?? claim.status, run?.output ?? null);
  // The last try can have reached the mail service without an answer.
  await closeRun(db, claim.run_id, { status: 'failed', error: 'send_failed', output: { outcome: 'unclear' } }, NO_USAGE);
  return { outcome: 'unclear' };
}

function outcomeOfRun(status: string, output: Record<string, unknown> | null): AckOutcome {
  if (output?.outcome === 'unclear') return { outcome: 'unclear' };
  return status === 'succeeded' ? { outcome: 'sent' } : { outcome: 'not_sent', reason: 'send_failed' };
}
