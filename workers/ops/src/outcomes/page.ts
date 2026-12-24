// The page behind an answer link of the closing question (roadmap WP 2.3): GET <REASON_PATH><token>.
//
//   GET, HEAD   the answer and one button. Nothing is written: mail scanners and link previews open every link of a mail.
//   POST        the button: writes the reason once per quote, then says thank you. Any later POST, from the same or from
//               another of the four links, changes nothing.
//   A link that is malformed, forged, expired, or whose quote is no longer lost or expired answers 404 with one page that
//   says nothing about the quote.
// Rules
//   - microns-site passes the request on (site src/api/quote-reason.ts) and limits it by address; the token is the only
//     input. The page names neither the customer nor the quote.
//   - Never cached or indexed, no scripts, no referrer (the address carries the token), form only to itself.
//   - Texts: shared/src/mail/customer-messages.js quote_reason, in the language of the quote's e-mails.
//   - Log lines carry the outcome only, never the token.

import type { Context, Hono } from 'hono';
import { REASON_PATH, type LinkReason } from '../../../shared/src/business/quote-outcomes';
import { formatLogLine } from '../../../shared/src/http/log';
import { customerLanguage, customerText, type CustomerKey } from '../../../shared/src/mail/customer-messages.js';
import { getQuoteWorkflow, type QuoteWorkflowRow } from '../db/repos/quote-workflows';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { makePorts, type Ports } from '../ports/index';
import { readReasonToken } from './links';
import { hasOutcome, recordOutcome } from './store';

/** Statuses of a quote that may get a reason. */
export const LOST_STATUSES: readonly string[] = ['lost', 'expired'];

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
const STYLE = 'body{margin:0;background:#f4f7f8;color:#1f2933;font:16px/1.5 Arial,Helvetica,sans-serif}main{max-width:26rem;margin:12vh auto 0;padding:1.75rem 1.5rem;background:#fff;border:1px solid #dbe3e6;border-radius:10px;box-sizing:border-box}@media(max-width:30rem){main{margin:1rem}}h1{font-size:1.35rem;line-height:1.3;margin:0 0 1rem}p{margin:0 0 1.25rem}strong{display:block;font-size:1.1rem}button{width:100%;min-height:48px;padding:.7rem 1rem;border:0;border-radius:8px;background:#0f6b73;color:#fff;font:bold 1rem Arial,Helvetica,sans-serif;cursor:pointer}button:focus-visible{outline:3px solid #7cc4cb;outline-offset:2px}small{color:#52606d}';

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

type Text = (key: CustomerKey<'quote_reason'>) => string;

/** `body` is markup built below from escaped texts. */
function page(lang: string, status: number, title: string, body: string): Response {
  const html = `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${title} - Microns Hub</title><style>${STYLE}</style></head><body><main><h1>${title}</h1>${body}<small>Microns Hub</small></main></body></html>`;
  return new Response(html, { status, headers: HEADERS });
}

/** The browser's first language, for a link that does not lead to a quote. */
function browserLanguage(c: Context<OpsHono>): string {
  return customerLanguage((c.req.header('accept-language') ?? '').split(/[,;]/)[0]);
}

export function createReasonHandler(portsFor: (env: OpsEnv) => Ports = (env) => makePorts(env)) {
  return async function handleReason(c: Context<OpsHono>): Promise<Response> {
    const method = c.req.method;
    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD, POST', 'Cache-Control': 'no-store' } });
    let lang = browserLanguage(c);
    const t: Text = (key) => escapeHtml(customerText(lang, 'quote_reason', key));
    const done = (outcome: string, response: Response): Response => {
      console.log(formatLogLine(LOG_PREFIX, 'quote reason', { method, outcome }));
      return response;
    };
    const invalid = (): Response => done('invalid', page(lang, 404, t('invalid_title'), `<p>${t('invalid')}</p>`));

    const secret = c.env.AGENT_APPROVAL_SECRET;
    const token = new URL(c.req.url).pathname.slice(REASON_PATH.length);
    if (!secret) return invalid();
    const ports = portsFor(c.env);
    const link: { quote_workflow_id: string; reason: LinkReason } | null = await readReasonToken(secret, token, ports.clock.now());
    if (!link) return invalid();
    try {
      const quote: QuoteWorkflowRow | null = await getQuoteWorkflow(ports.db, link.quote_workflow_id);
      const written = (quote?.drafts as { language?: unknown } | null)?.language;
      if (written) lang = customerLanguage(written);
      if (!quote || !LOST_STATUSES.includes(quote.status)) return invalid();
      const already = (): Response => done('already', page(lang, 200, t('thanks_title'), `<p>${t('already')}</p>`));
      if (method !== 'POST') {
        if (await hasOutcome(ports.db, quote, 'link')) return already();
        return done('shown', page(lang, 200, t('title'), `<p>${t('answer')} <strong>${t(link.reason)}</strong></p><form method="post"><p><button type="submit">${t('button')}</button></p></form>`));
      }
      const first = await recordOutcome(ports.db, { rfq_id: quote.rfq_id, quote_version: quote.quote_version, quote_workflow_id: quote.id, reason: link.reason, source: 'link', free_text: false, ended_at: quote.last_event_at });
      return first ? done('recorded', page(lang, 200, t('thanks_title'), `<p>${t('thanks')}</p>`)) : already();
    } catch {
      return done('error', page(lang, 503, t('title'), `<p>${t('retry')}</p>`));
    }
  };
}

export function register(app: Hono<OpsHono>): void {
  app.all(`${REASON_PATH}*`, createReasonHandler());
}
