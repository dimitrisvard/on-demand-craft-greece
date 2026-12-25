// Subject and text of the mails about an order, in the customer's language (roadmap WP 4.4 and 7.5). The texts are in
// shared/src/mail/customer-messages.js; here they are put together from the facts.
//
// Rules
//   - Plain text; the owner reads and edits exactly this on the card. mailHtml() makes the HTML part from the text
//     that was approved: only addresses this system put there become links, and a rating line shows its stars only.
//   - The links to public reviews are the same for everybody (no review gating); one that is not set is left out.

import type { OrderMailKind } from '../../../shared/src/business/order-mails';
import { customerText, greeting, type CustomerGroup, type CustomerKey } from '../../../shared/src/mail/customer-messages.js';
import { textToHtml } from '../mail-out/templates';
import type { OrderFacts, OrderSettings } from './facts';

export interface MailExtras {
  site_origin: string;
  /** A photo goes with the mail. */
  photo?: boolean;
  settings?: Pick<OrderSettings, 'google_url' | 'trustpilot_url'>;
  /** review_request. */
  review_url?: string;
  /** reorder_reminder. */
  reorder_url?: string;
}

const ITEMS_MAX = 30;
const STARS = '\u2605\u2605\u2605\u2605\u2605';
const EMPTY = '\u2606\u2606\u2606\u2606\u2606';

export const starsText = (n: number): string => STARS.slice(0, n) + EMPTY.slice(0, 5 - n);

/** One line of the customer's or a colleague's words: no line breaks, and no address that a mail program would link. */
const oneLine = (s: string): string => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/(https?):\/\//gi, '$1 ').trim().slice(0, 200);
/** A name comes from the public form: a dot in it never joins two words, so it cannot read as a web address. */
const personName = (s: string): string => oneLine(s).replace(/\.(?=\S)/g, '. ');

export function publicLinks(s: MailExtras['settings']): Array<{ label: string; url: string }> {
  return [
    ...(s?.google_url ? [{ label: 'Google', url: s.google_url }] : []),
    ...(s?.trustpilot_url ? [{ label: 'Trustpilot', url: s.trustpilot_url }] : []),
  ];
}

export function orderMailText(kind: OrderMailKind, o: OrderFacts, x: MailExtras): { subject: string; body: string } {
  const lang = o.language;
  const number = oneLine(o.number);
  const vars = { number };
  const t = <G extends CustomerGroup>(group: G, key: CustomerKey<G>, more: Record<string, string | number> = {}) => customerText(lang, group, key, { ...vars, ...more });
  const parts = [t('order', 'parts'), ...o.items.slice(0, ITEMS_MAX).map((i) => `- ${oneLine(i.name)}${i.quantity === null ? '' : `, ${t('rfq_received', 'quantity', { qty: i.quantity })}`}`), ...(o.items.length > ITEMS_MAX ? ['- ...'] : [])].join('\n');
  const account = o.has_account ? t('order', 'account', { link: `${x.site_origin.replace(/\/+$/, '')}/login` }) : null;
  const facts = [t('order', 'number'), ...(o.items.length > 0 ? [parts] : [])].join('\n');
  const questions = t('order', 'questions');

  let subject: string;
  let blocks: Array<string | null>;
  switch (kind) {
    case 'order_confirmed':
      subject = t('order_confirmed', 'subject');
      blocks = [
        t('order_confirmed', 'intro'),
        facts,
        o.purchase ? `${t('order_confirmed', 'purchase_order', { po: oneLine(o.purchase.po_number) })}\n${t('order_confirmed', 'purchase_terms', { days: o.purchase.payment_days })}` : null,
        account,
        questions,
      ];
      break;
    case 'order_in_production':
      subject = t('order_in_production', 'subject');
      blocks = [t('order_in_production', 'intro') + (x.photo ? ` ${t('order_in_production', 'photo')}` : ''), facts, account, questions];
      break;
    case 'order_shipped': {
      const way = [
        ...(o.carrier ? [t('order_shipped', 'carrier', { carrier: oneLine(o.carrier) })] : []),
        ...(o.tracking_number ? [t('order_shipped', 'tracking', { tracking: oneLine(o.tracking_number) })] : []),
      ].join('\n');
      subject = t('order_shipped', 'subject');
      blocks = [t('order_shipped', 'intro'), way || null, facts, account, questions];
      break;
    }
    case 'order_delivered':
      subject = t('order_delivered', 'subject');
      blocks = [t('order_delivered', 'intro'), t('order_delivered', 'problem'), facts, account];
      break;
    case 'review_request': {
      if (!x.review_url) throw new Error('review_url missing');
      const open = publicLinks(x.settings);
      subject = t('order_review', 'subject');
      blocks = [
        t('order_review', 'intro'),
        [t('order_review', 'rate'), ...[5, 4, 3, 2, 1].map((n) => `${starsText(n)} ${x.review_url}&r=${n}`)].join('\n'),
        open.length > 0 ? [t('order_review', 'public'), ...open.map((l) => `${l.label}: ${l.url}`)].join('\n') : null,
        t('order_review', 'once'),
      ];
      break;
    }
    case 'reorder_reminder':
      if (!x.reorder_url) throw new Error('reorder_url missing');
      subject = t('order_reorder', 'subject');
      blocks = [t('order_reorder', 'intro'), facts, `${t('order_reorder', 'action')}\n${x.reorder_url}`, t('order_reorder', 'changes')];
      break;
  }
  const end = `${customerText(lang, 'common', 'regards')}\nMicrons Hub`;
  return { subject, body: [greeting(lang, personName(o.name)), ...blocks, end].filter((b): b is string => Boolean(b)).join('\n\n') };
}

/** The HTML part of an approved text. */
export function mailHtml(text: string, x: Pick<MailExtras, 'site_origin' | 'settings'>): string {
  const origin = `${x.site_origin.replace(/\/+$/, '')}/`;
  const known = new Set(publicLinks(x.settings).map((l) => l.url));
  const plain = (escaped: string): string => escaped.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const allowed = (escaped: string): boolean => { const u = plain(escaped); return u.startsWith(origin) || known.has(u); };
  return textToHtml(text)
    .replace(/([\u2605\u2606]{5}) (https:\/\/[^\s<]+)/g, (all, stars: string, url: string) => (allowed(url) ? `<a href="${url}" style="font-size: 22px; line-height: 1.6; color: #0369A1; text-decoration: none;">${stars}</a>` : all))
    .replace(/(<a [^>]*>[^<]*<\/a>)|https:\/\/[^\s<]+/g, (all, link: string | undefined) => (link || !allowed(all) ? all : `<a href="${all}">${all}</a>`));
}
