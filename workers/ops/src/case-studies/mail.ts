// The mail that asks a customer for a case study (roadmap WP 7.4) and the sender of its draft channel case_study_request.
//
// Rules
//   - The card shows LINK_PLACE instead of the address of the answer page: whoever has the link can answer for the
//     customer, so it is put in when the mail leaves and is stored nowhere. A text without LINK_PLACE does not go out.
//   - Everything is read again when the mail leaves (eligible.ts): a card can wait for days. Nothing goes out while the
//     flag is off or without an approved text.
//   - The recipient is read from the order; a draft holds no address.
//   - A question that is on record as sent is not sent again; a repeated attempt carries the same key and the same link.

import { UUID_RE } from '../../../shared/src/agent-api';
import { consentEmail } from '../../../shared/src/business/consent';
import { customerText, greeting, type CustomerKey } from '../../../shared/src/mail/customer-messages.js';
import { readFlag } from '../agents/flags';
import { DEFAULT_NOTIFY_TO, NOTIFY_FROM } from '../data-plane/rfq-notify';
import type { DraftSender, SendResult } from '../drafts/senders';
import { plainMail } from '../mail-out/templates';
import { orderFacts, type OrderFacts } from '../orders/facts';
import { mailHtml } from '../orders/text';
import { eligible } from './eligible';
import { caseStudyLink } from './links';
import { approvedText, CASE_FLAG, caseSettings, moveStudy, studyOfOrder } from './rows';

export const LINK_PLACE = '[link to the answer page]';

/** A name comes from the public form: no line break, and a dot in it never reads as a web address. */
// eslint-disable-next-line no-control-regex
const personName = (s: string): string => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/(https?):\/\//gi, '$1 ').replace(/\.(?=\S)/g, '. ').trim().slice(0, 200);

export function requestMail(o: Pick<OrderFacts, 'language' | 'number' | 'name'>): { subject: string; body: string } {
  const t = (key: CustomerKey<'case_study_mail'>): string => customerText(o.language, 'case_study_mail', key, { number: o.number });
  const end = `${customerText(o.language, 'common', 'regards')}\nMicrons Hub`;
  return { subject: t('subject'), body: [greeting(o.language, personName(o.name)), t('intro'), t('ask'), t('choose'), `${t('action')}\n${LINK_PLACE}`, t('free'), end].join('\n\n') };
}

const no = (code: string, retryable = false): SendResult => ({ ok: false, code, retryable });

export const CASE_STUDY_REQUEST_SENDER: DraftSender = {
  idempotent: true,
  async send({ env, ports, draft, idempotency_key }) {
    const { db } = ports;
    const orderId = draft.meta.order_id;
    if (typeof orderId !== 'string' || !UUID_RE.test(orderId)) return no('bad_draft');
    const flag = await readFlag(env, CASE_FLAG);
    if (!flag.enabled) return no('flag_off');
    const study = await studyOfOrder(db, orderId);
    if (!study) return no('study_missing');
    if (study.asked_at) return typeof study.provider_ref === 'string' ? { ok: true, ref: study.provider_ref } : { ok: true };
    if (study.status !== 'proposed') return no(study.status);
    const now = ports.clock.now();
    const order = await orderFacts(db, orderId);
    const verdict = await eligible(env, db, order, now, study);
    if (!verdict.ok) return no('never' in verdict ? verdict.never : verdict.wait);
    if (!order?.email) return no('no_recipient');
    const text = await approvedText(db, caseSettings(flag).text_id, order.language);
    if (!text) return no('text_missing');
    if (draft.body.split(LINK_PLACE).length !== 2) return no('link_missing');
    const body = draft.body.replace(LINK_PLACE, await caseStudyLink(env, study.id, new Date(draft.created_at)));
    const mail = plainMail({
      from: NOTIFY_FROM,
      to: [order.email],
      reply_to: DEFAULT_NOTIFY_TO,
      subject: draft.subject ?? draft.title,
      text: body,
      tags: [{ name: 'agent', value: 'case_studies' }, { name: 'kind', value: 'request' }],
      idempotency_key,
    });
    mail.html = mailHtml(body, { site_origin: env.SITE_ORIGIN });
    const sent = await ports.mailer.send(mail);
    if (!sent.ok) return no(sent.status > 0 ? `http_${sent.status}` : 'network', sent.retryable);
    // The name as the customer will see it on the page: that is the name he can allow.
    await moveStudy(db, study.id, ['proposed'], { status: 'asked', reason: null, asked_at: now.toISOString(), provider_ref: sent.provider_id, email: consentEmail(order.email), customer_name: order.company || null, language: order.language, text_version: text.id });
    return { ok: true, ref: sent.provider_id };
  },
};
