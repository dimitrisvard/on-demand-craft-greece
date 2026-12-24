// Sends one approved mail about an order (roadmap WP 4.4 and 7.5): the sender of the draft channels order_update and
// review_request, and of the mails that need no approval.
//
// Rules
//   - The recipient is read from the order at the moment of sending; a draft holds no address.
//   - What the mail says must still be so (stillTrue): an old card cannot announce a status that was taken back.
//   - A mail that is on record as sent is not sent again, whichever way it is asked for.
//   - Flag off: nothing leaves, also when a card from before is approved.
//   - The photo is attached when staff agreed to one. A text that names a photo does not go out without it.

import { ORDER_MAIL_KINDS, PHOTO_MAX_BYTES, type OrderMailKind } from '../../../shared/src/business/order-mails';
import { customerText } from '../../../shared/src/mail/customer-messages.js';
import { UUID_RE } from '../../../shared/src/agent-api';
import { readFlag } from '../agents/flags';
import { NOTIFY_FROM, DEFAULT_NOTIFY_TO } from '../data-plane/rfq-notify';
import type { DraftSender, SendResult } from '../drafts/senders';
import type { OpsEnv } from '../env';
import { plainMail } from '../mail-out/templates';
import type { OutboundMail, Ports } from '../ports/index';
import { mailPhoto, ORDER_FLAG, orderFacts, orderSettings, stillTrue } from './facts';
import { claimOrderMail, patchOrderMail } from './rows';
import { mailHtml } from './text';

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const no = (code: string, retryable = false): SendResult => ({ ok: false, code, retryable });

export interface OrderMailToSend {
  order_id: string;
  kind: OrderMailKind;
  subject: string;
  body: string;
  idempotency_key: string;
}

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
    return sendOrderMail(env, ports, { order_id, kind: kind as OrderMailKind, subject: draft.subject ?? draft.title, body: draft.body, idempotency_key });
  },
};
