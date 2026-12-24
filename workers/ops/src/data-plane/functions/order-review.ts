// /functions/v1/order-review (roadmap WP 7.5): the page behind the rating links of the review mail. A small HTML page
// without scripts, in the customer's language. Flag agent.order_updates; while it is off the name answers like a
// function that does not exist.
//
//   GET  ?t=<token>&r=<1..5>    the page with that rating chosen. Records nothing: mail scanners open every link.
//   POST t, rating              records the rating (a later one replaces it), then thanks
//   POST t, comment             for a rating of three or fewer: the message, once; the owner has it on Telegram at once
//
// Rules
//   - No review gating: the links to Google and Trustpilot are on every state of the page and the same for every
//     rating. A link the owner has not set is left out.
//   - The token names the order and is signed (src/orders/review-link.ts). It counts only when a request for a rating
//     was made for that order, for LINK_DAYS.
//   - The page names the order number and nothing else about the customer. It is never indexed, cached or framed, and
//     sends no referrer (the address holds the token).
//   - The comment is stored and sent to the owner only: never to a model, never into a log line.

import { COMMENT_MAX, LOW_RATING } from '../../../../shared/src/business/order-mails';
import { eventKey } from '../../../../shared/src/business/events';
import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { customerText, type CustomerKey, type CustomerLanguage } from '../../../../shared/src/mail/customer-messages.js';
import { readFlag } from '../../agents/flags';
import { emitEvent } from '../../business/events';
import type { Db } from '../../db/postgrest';
import { LOG_PREFIX } from '../../env';
import { notifyVia } from '../../notify/index';
import { ORDER_FLAG, orderFacts, orderSettings, type OrderFacts } from '../../orders/facts';
import { orderPage } from '../../orders/index';
import { orderOfToken, REVIEW_PATH } from '../../orders/review-link';
import { orderMail } from '../../orders/rows';
import { publicLinks, starsText } from '../../orders/text';
import { makePorts, type Ports } from '../../ports/index';
import { escapeHtml } from '../rfq-notify';
import type { FnContext } from './registry';

export const LINK_DAYS = 365;
const BODY_MAX_BYTES = 32 * 1024;

const STYLE = `*{box-sizing:border-box}body{margin:0;background:#f8fafc;color:#1e293b;font:17px/1.5 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:560px;margin:0 auto;padding:32px 20px 48px}.brand{font-weight:800;color:#0369a1;margin:0 0 20px}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px 20px}h1{font-size:23px;line-height:1.3;margin:0 0 8px}
p{margin:0 0 16px}fieldset{border:0;margin:0 0 16px;padding:0}legend{padding:0;margin:0 0 8px}
.star{display:flex;align-items:center;gap:12px;min-height:48px;padding:4px 12px;border:1px solid #cbd5e1;border-radius:8px;margin:0 0 8px;cursor:pointer}
.star:has(input:checked){border-color:#0369a1;background:#f0f9ff}.star input{width:20px;height:20px;margin:0;accent-color:#0369a1}.star b{color:#b45309;font-size:20px;letter-spacing:2px;font-weight:400}
.star span{color:#475569;font-size:15px}label.text{display:block;font-weight:600;margin:0 0 6px}
textarea{width:100%;min-height:130px;font:inherit;padding:10px 12px;border:1px solid #64748b;border-radius:8px;margin:0 0 12px}
button{font:inherit;font-weight:700;color:#fff;background:#0369a1;border:0;border-radius:8px;min-height:48px;padding:10px 22px;width:100%;cursor:pointer}
button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #7dd3fc;outline-offset:2px}
.public{border-top:1px solid #e2e8f0;margin-top:24px;padding-top:18px}.public a{display:inline-block;color:#0369a1;font-weight:700;padding:10px 20px 10px 0}
.ok{font-weight:700;color:#047857}.err{font-weight:700;color:#b91c1c}form+form{margin-top:24px}`;

const HEADERS: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

type Texts = (key: CustomerKey<'order_review_page'>, vars?: Record<string, string | number>) => string;

function html(status: number, lang: CustomerLanguage, title: string, body: string): Response {
  return new Response(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${title}</title><style>${STYLE}</style></head><body><main><p class="brand">Microns Hub</p><div class="card">${body}</div></main></body></html>`, { status, headers: HEADERS });
}

interface View {
  token: string;
  chosen: number | null;
  message?: { ok: boolean; key: CustomerKey<'order_review_page'> };
  /** The rating form (first visit, or a post without a rating). */
  ask: boolean;
  /** The short form of a low rating. */
  comment: boolean;
}

function page(status: number, o: OrderFacts, links: ReturnType<typeof publicLinks>, v: View): Response {
  const t: Texts = (key, vars) => escapeHtml(customerText(o.language, 'order_review_page', key, { number: o.number, ...vars }));
  const hidden = `<input type="hidden" name="t" value="${escapeHtml(v.token)}">`;
  const open = `<form method="post" action="${REVIEW_PATH}">${hidden}`;
  const title = t('title');
  const rate = v.ask
    ? `<p>${t('lead')}</p>${open}<fieldset>${[5, 4, 3, 2, 1].map((n) => `<label class="star"><input type="radio" name="rating" value="${n}" required${v.chosen === n ? ' checked' : ''}><b aria-hidden="true">${starsText(n)}</b><span>${t('stars', { stars: n })}</span></label>`).join('')}</fieldset><button type="submit">${t('button')}</button></form>`
    : '';
  const comment = v.comment
    ? `<p>${t('low')}</p>${open}<label class="text" for="c">${t('comment')}</label><textarea id="c" name="comment" maxlength="${COMMENT_MAX}" required></textarea><button type="submit">${t('comment_button')}</button></form>`
    : '';
  const reviews = links.length > 0
    ? `<div class="public"><p>${t('public')}</p>${links.map((l) => `<a href="${escapeHtml(l.url)}" rel="noopener noreferrer nofollow">${escapeHtml(l.label)}</a>`).join('')}</div>`
    : '';
  const message = v.message ? `<p role="status" class="${v.message.ok ? 'ok' : 'err'}">${t(v.message.key)}</p>` : '';
  return html(status, o.language, title, `<h1>${title}</h1>${message}${rate}${comment}${reviews}`);
}

function invalid(): Response {
  const text = escapeHtml(customerText('en', 'order_review_page', 'invalid'));
  return html(404, 'en', text, `<h1>${text}</h1>`);
}

const ratingOf = (v: string | null): number | null => (v !== null && /^[1-5]$/.test(v) ? Number(v) : null);

async function storedRating(db: Db, orderId: string): Promise<{ rating: number; comment: string | null } | null> {
  return (await db.select<{ rating: number; comment: string | null }>('order_reviews', { columns: 'rating,comment', filters: [['order_id', 'eq', orderId]], limit: 1 }))[0] ?? null;
}

async function tellOwner(fc: FnContext, ports: Ports, o: OrderFacts, rating: number, comment: string | null): Promise<void> {
  const what = comment === null ? `Rating ${rating} of 5 for order ${o.number}` : `Message with the rating ${rating} of 5 for order ${o.number}`;
  await notifyVia(fc.env, ports, {
    type: 'low_rating',
    content: { text: `${what}${o.company ? ` (${o.company})` : ''}${comment === null ? '.' : `:\n\n${comment}`}\n\n${orderPage(fc.env, o.id)}` },
    subject: { type: 'order', id: o.id },
    key: `review:${o.id}:${comment === null ? 'rating' : 'comment'}`,
  });
}

async function readForm(request: Request): Promise<URLSearchParams | null> {
  if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get('content-type') ?? '')) return null;
  if (Number(request.headers.get('content-length') ?? 0) > BODY_MAX_BYTES) return null;
  const text = await request.text();
  return text.length <= BODY_MAX_BYTES ? new URLSearchParams(text) : null;
}

/** null: the flag is off. */
export async function reviewPage(request: Request, fc: FnContext, ports: Ports): Promise<Response | null> {
  const flag = await readFlag(fc.env, ORDER_FLAG);
  if (!flag.enabled) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } });
  const post = request.method === 'POST';
  const input = post ? await readForm(request) : new URL(request.url).searchParams;
  const token = input?.get('t') ?? '';
  const orderId = await orderOfToken(fc.env.AGENT_APPROVAL_SECRET, token);
  if (!input || !orderId) return invalid();
  const db = ports.db;
  const now = ports.clock.now();
  const asked = await orderMail(db, orderId, 'review_request');
  const order = asked && now.getTime() - Date.parse(asked.created_at) < LINK_DAYS * 86_400_000 ? await orderFacts(db, orderId) : null;
  if (!order) return invalid();
  const links = publicLinks(orderSettings(flag));
  if (!post) return page(200, order, links, { token, chosen: ratingOf(input.get('r')), ask: true, comment: false });

  const log = (outcome: string) => console.log(formatLogLine(LOG_PREFIX, 'order review', { order_id: orderId, outcome }));
  const before = await storedRating(db, orderId);
  if (input.has('comment')) {
    const comment = (input.get('comment') ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, COMMENT_MAX);
    if (!before || before.rating > LOW_RATING) return page(400, order, links, { token, chosen: before?.rating ?? null, message: { ok: false, key: 'choose' }, ask: true, comment: false });
    if (!comment && !before.comment) return page(400, order, links, { token, chosen: before.rating, ask: false, comment: true });
    // Once: the condition makes a double tap one message.
    const written = before.comment ? [] : await db.update('order_reviews', { comment, commented_at: now.toISOString() }, { filters: [['order_id', 'eq', orderId], ['comment', 'is', null]], returning: 'id' });
    if (written.length > 0) await tellOwner(fc, ports, order, before.rating, comment);
    log(written.length > 0 ? 'comment' : 'comment_again');
    return page(200, order, links, { token, chosen: before.rating, message: { ok: true, key: 'comment_thanks' }, ask: false, comment: false });
  }

  const rating = ratingOf(input.get('rating'));
  if (rating === null) return page(400, order, links, { token, chosen: null, message: { ok: false, key: 'choose' }, ask: true, comment: false });
  await db.insert('order_reviews', { order_id: orderId, rating }, { onConflict: ['order_id'], ignoreDuplicates: true });
  if (before && before.rating !== rating) await db.update('order_reviews', { rating }, { filters: [['order_id', 'eq', orderId]] });
  const low = rating <= LOW_RATING;
  const event = await emitEvent(fc.env, db, { type: 'review_received', subject_type: 'order', subject_id: orderId, payload: { rating }, key: eventKey('review_received', orderId, low ? 'low' : 'high') });
  if (low && event !== 'duplicate') await tellOwner(fc, ports, order, rating, null);
  log(low ? 'low' : 'high');
  return page(200, order, links, { token, chosen: rating, message: { ok: true, key: 'thanks' }, ask: false, comment: low && !before?.comment });
}

export async function orderReview(request: Request, rest: string, fc: FnContext): Promise<Response> {
  const answer = rest === '' ? await reviewPage(request, fc, makePorts(fc.env)) : null;
  return answer ?? jsonResponse(404, { code: 'NOT_FOUND', message: 'Requested function was not found' });
}
