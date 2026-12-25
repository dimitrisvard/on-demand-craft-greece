// Sends one approved mail about an order (roadmap WP 4.4 and 7.5): the sender of the draft channels order_update and
// review_request, and of the mails that need no approval.
//
// Rules
//   - The recipient is read from the order at the moment of sending; a draft holds no address.
//   - What the mail says must still be so (stillTrue): an old card cannot announce a status that was taken back.
//   - A mail that is on record as sent is not sent again, whichever way it is asked for.
//   - A card about the shipping keeps the carrier and number its text was made from. When the order says something else
//     by now, nothing is sent; the sweep then writes the text again (index.ts, refreshShippedCard).
//   - No request for a rating and no reminder to somebody who withdrew his consent, also while the card waited.
//   - No request for a rating within a day of a question about a case study (roadmap WP 7.4) or about a lost quote (WP 2.3).
//   - Flag off: nothing leaves, also when a card from before is approved.
//   - A reorder reminder does not leave while its page is off or closed to the customer (customer-area/link.ts).
//   - The photo is attached when staff agreed to one. A text that names a photo does not go out without it.

import { ORDER_MAIL_KINDS, PHOTO_MAX_BYTES, type OrderMailKind } from '../../../shared/src/business/order-mails';
import { customerText } from '../../../shared/src/mail/customer-messages.js';
import { UUID_RE } from '../../../shared/src/agent-api';
import { readFlag } from '../agents/flags';
import { askedRecently, quoteQuestionRecently } from '../case-studies/eligible';
import { reorderLink } from '../customer-area/link';
import { NOTIFY_FROM, DEFAULT_NOTIFY_TO } from '../data-plane/rfq-notify';
import type { DraftSender, SendResult } from '../drafts/senders';
import type { OpsEnv } from '../env';
import { plainMail } from '../mail-out/templates';
import type { OutboundMail, Ports } from '../ports/index';
import { withdrawn } from './consent';
import { mailPhoto, ORDER_FLAG, orderFacts, orderSettings, stillTrue, type OrderFacts } from './facts';
import { claimOrderMail, patchOrderMail } from './rows';
import { mailHtml } from './text';

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const no = (code: string, retryable = false): SendResult => ({ ok: false, code, retryable });

/** Mails that ask for something and that a customer may refuse. */
export const isAsk = (kind: OrderMailKind): boolean => kind === 'review_request' || kind === 'reorder_reminder';

export interface OrderMailToSend {
  order_id: string;
  kind: OrderMailKind;
  subject: string;
  body: string;
  idempotency_key: string;
  /** The way (wayOf) the text of a waiting card was made from. */
  way?: unknown;
}

/** Carrier and tracking number as one value, kept with the draft of order_shipped. */
export const wayOf = (o: Pick<OrderFacts, 'carrier' | 'tracking_number'>): string => JSON.stringify([o.carrier, o.tracking_number]);

export async function sendOrderMail(env: OpsEnv, ports: Ports, m: OrderMailToSend): Promise<SendResult> {
  const db = ports.db;
  const flag = await readFlag(env, ORDER_FLAG);
  if (!flag.enabled) return no('flag_off');
  const order = await orderFacts(db, m.order_id);
  if (!order) return no('order_missing');
  const row = await claimOrderMail(db, order.id, m.kind, ports.clock.now());
  if (row.status === 'sent') return row.provider_ref ? { ok: true, ref: row.provider_ref } : { ok: true };
  if (!stillTrue(m.kind, order)) return no('status_changed');
  if (!order.email) return no('no_recipient');
  if (m.kind === 'order_shipped' && m.way !== undefined && m.way !== wayOf(order)) return no('details_changed');
  if (isAsk(m.kind) && (await withdrawn(db, order.email))) return no('no_consent');

  if (m.kind === 'review_request' && (await askedRecently(db, order.email, ports.clock.now()))) return no('case_study_asked_today');
  if (m.kind === 'review_request' && (await quoteQuestionRecently(db, order.email, ports.clock.now()))) return no('quote_question_today');

  let attachments: OutboundMail['attachments'];
  if (m.kind === 'order_in_production') {
    const photo = await mailPhoto(db, order.id);
    const file = photo && photo.size <= PHOTO_MAX_BYTES ? await ports.blob.get(photo.r2_key) : null;
    if (file) attachments = [{ filename: 'photo.jpg', content_base64: base64(new Uint8Array(await new Response(file.body).arrayBuffer())), content_type: 'image/jpeg' }];
    else if (m.body.includes(customerText(order.language, 'order_in_production', 'photo'))) return no('photo_missing');
  }
  const mail = plainMail({
    from: NOTIFY_FROM,
    to: [order.email],
    reply_to: DEFAULT_NOTIFY_TO,
    subject: m.subject,
    text: m.body,
    attachments,
    tags: [{ name: 'agent', value: 'order_updates' }, { name: 'kind', value: m.kind }],
    idempotency_key: m.idempotency_key,
  });
  mail.html = mailHtml(m.body, { site_origin: env.SITE_ORIGIN, settings: orderSettings(flag) });
  const sent = await ports.mailer.send(mail);
  if (!sent.ok) return no(sent.status > 0 ? `http_${sent.status}` : 'network', sent.retryable);
  await patchOrderMail(db, row.id, { status: 'sent', provider_ref: sent.provider_id, sent_at: ports.clock.now().toISOString(), error: null, language: order.language });
  return { ok: true, ref: sent.provider_id };
}

export const ORDER_MAIL_SENDER: DraftSender = {
  idempotent: true,
  async send({ env, ports, draft, idempotency_key }) {
    const { order_id, kind } = draft.meta;
    if (typeof order_id !== 'string' || !UUID_RE.test(order_id) || !(ORDER_MAIL_KINDS as readonly unknown[]).includes(kind)) return no('bad_draft');
    // The card was made while the customer area was on: without its page the link would lead nowhere.
    if (kind === 'reorder_reminder') {
      const order = await orderFacts(ports.db, order_id);
      if (order && !(await reorderLink(env, order_id, order))) return no('page_off');
    }
    return sendOrderMail(env, ports, { order_id, kind: kind as OrderMailKind, subject: draft.subject ?? draft.title, body: draft.body, idempotency_key, ...(kind === 'order_shipped' ? { way: draft.meta.way ?? '' } : {}) });
  },
};
