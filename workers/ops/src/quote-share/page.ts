// The page of a quote shared with a colleague (flag portal.quote_share, roadmap WP 9.4): a small document of its own, without
// the React app, so without its statistics, its lead source record and its session.
//
//   GET, HEAD   the empty page, the same for everybody. A mail scanner or link preview that opens the address learns nothing:
//               the token stands behind '#', which it does not send.
//   POST        the script of the page sends the token as text/plain and gets the content back as HTML
//               200 the quote; 410 accepted, or changed or no longer open (one sentence, no prices); 404 for every other
//               token, always the same sentence; 503 could not be read
//
// Rules
//   - What is shown is decided in shared/src/business/quote-share.ts (header there); this file only lays out a SharedAnswer.
//   - microns-site passes the requests on and limits them by address (site src/quote-share.ts). While the flag is off this
//     route answers 404 as well, also for a link that exists.
//   - The token stays in the address bar, so a reload works. It is never written into the page, a log line or an address
//     that is requested. No referrer, no cache, no index, no frame, no outside file; script and style only with the nonce.
//   - Texts: shared/src/mail/customer-messages.js quote_share, and the words of the offer PDF (mail/quote-pdf-messages.ts),
//     in the language of the address (?lang=).

import type { Context, Hono } from 'hono';
import { QUOTE_SHARE_FLAG, QUOTE_SHARE_HEADER, QUOTE_SHARE_PATH, SHARE_TOKEN_RE, tokenHash, type SharedAnswer, type SharedLine, type SharedQuote } from '../../../shared/src/business/quote-share';
import { formatLogLine } from '../../../shared/src/http/log';
import { customerLanguage, customerText, type CustomerKey, type CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import { quotePdfText } from '../../../shared/src/mail/quote-pdf-messages';
import { readFlag } from '../agents/flags';
import { randomBase64url } from '../data-plane/auth/tokens';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { makePorts, type Ports } from '../ports/index';

const STYLE = '*{box-sizing:border-box}body{margin:0;background:#F4F6F6;color:#23282B;font:16px/1.5 Arial,Helvetica,sans-serif}main{max-width:44rem;margin:0 auto;padding:24px 16px 48px}'
  + '.brand{font-weight:bold;color:#006B6B;margin:0 0 16px}h1{font-size:24px;line-height:1.25;margin:0 0 8px;overflow-wrap:anywhere}h2{font-size:18px;line-height:1.3;margin:0;overflow-wrap:anywhere}h3{font-size:15px;margin:16px 0 4px}'
  + 'p{margin:0 0 12px}.soft{color:#4F595D}ol{list-style:none;margin:20px 0;padding:0}li{background:#fff;border:1px solid #D9DEDF;border-radius:8px;padding:16px;margin:0 0 12px}'
  + 'dl{display:grid;grid-template-columns:1fr auto;gap:4px 16px;margin:12px 0 0}dt{color:#4F595D}dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}.sum{font-weight:bold;color:#23282B;font-size:18px}'
  + '.totals{background:#fff;border:1px solid #D9DEDF;border-radius:8px;padding:16px;margin:0 0 12px}.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}'
  + 'th,td{padding:6px 8px 6px 0;text-align:left;border-top:1px solid #D9DEDF;vertical-align:top}th{color:#4F595D;font-weight:normal;border-top:0}th:last-child,td:last-child{padding-right:0;text-align:right}[hidden]{display:none}';

// Loads the content once per token; a changed address (another link opened in the same tab) loads again.
const SCRIPT = "(function(){var q=document.getElementById('quote'),e=document.getElementById('error'),l=document.getElementById('loading');"
  + "function show(h){l.hidden=true;e.hidden=h!==null;q.innerHTML=h===null?'':h}"
  + "function load(){l.hidden=false;e.hidden=true;q.innerHTML='';fetch(location.pathname+location.search,{method:'POST',headers:{'Content-Type':'text/plain'},body:location.hash.slice(1,60),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'})"
  + ".then(function(r){if(r.headers.get('" + QUOTE_SHARE_HEADER + "')!=='1')throw 0;return r.text()}).then(show).catch(function(){show(null)})}"
  + "addEventListener('hashchange',load);load()})();";

const PRIVATE_HEADERS: Readonly<Record<string, string>> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Words = (key: CustomerKey<'quote_share'>, vars?: Record<string, string | number>) => string;
const wordsOf = (lang: CustomerLanguage): Words => (key, vars) => esc(customerText(lang, 'quote_share', key, vars));

function emptyPage(lang: CustomerLanguage): Response {
  const t = wordsOf(lang);
  const nonce = randomBase64url(16);
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta name="robots" content="noindex,nofollow"><title>${t('title')} - Microns Hub</title><style nonce="${nonce}">${STYLE}</style></head>`
    + `<body><main><p class="brand">Microns Hub</p><p id="loading" role="status" hidden>${t('loading')}</p><p id="error" role="alert" hidden>${t('retry')}</p>`
    + `<div id="quote" aria-live="polite"></div><noscript><p>${esc(customerText(lang, 'access_page', 'script'))}</p></noscript></main><script nonce="${nonce}">${SCRIPT}</script></body></html>`;
  return new Response(html, {
    headers: {
      ...PRIVATE_HEADERS,
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`,
    },
  });
}

/** The answer to the page's script; the header tells it apart from an error page of something in between. */
const part = (status: number, body: string): Response => new Response(body, { status, headers: { ...PRIVATE_HEADERS, [QUOTE_SHARE_HEADER]: '1' } });

const message = (t: Words, key: 'accepted' | 'closed' | 'invalid'): string => `<h1>${t('title')}</h1><p>${t(key)}</p>`;

export function quoteHtml(quote: SharedQuote, lang: CustomerLanguage): string {
  const t = wordsOf(lang);
  const pdf = (key: Parameters<typeof quotePdfText>[1], vars?: Record<string, string | number>): string => esc(quotePdfText(lang, key, vars));
  const money = (n: number): string => esc(new Intl.NumberFormat(lang, { style: 'currency', currency: quote.currency }).format(n));
  const count = (n: number): string => esc(new Intl.NumberFormat(lang).format(n));
  const row = (label: string, value: string, sum = false): string => `<dt${sum ? ' class="sum"' : ''}>${label}</dt><dd${sum ? ' class="sum"' : ''}>${value}</dd>`;
  let parts = 0;
  const line = (l: SharedLine): string => {
    if (l.kind === 'surcharge') return `<li><h2>${pdf('surcharge_name')}</h2><dl>${row(t('amount'), money(l.total_price))}</dl></li>`;
    if (l.kind !== 'part') return `<li><h2>${pdf(`doc_${l.kind}`)}</h2><p class="soft">${pdf('doc_scope')}</p><dl>${row(t('amount'), money(l.total_price))}</dl></li>`;
    parts += 1;
    const specs = [...l.specs.map(esc), ...(l.thickness ? [`${esc(l.thickness)} mm`] : [])];
    const options = (l.options ?? []).map((o) => `<tr><td>${count(o.qty)}</td><td>${pdf(o.speed === 'express' ? 'speed_express' : 'speed_standard')}<br>${pdf('delivery_value', { days: o.days })}</td><td>${money(o.unit_price)}</td><td>${money(o.line_total)}</td></tr>`);
    const delivery = esc(quotePdfText(lang, 'delivery_time').toLocaleLowerCase(lang).replace(/^./u, (c) => c.toLocaleUpperCase(lang)));
    return `<li><h2>${l.name ? esc(l.name) : t('part', { count: parts })}</h2>${specs.length ? `<p class="soft">${specs.join(' · ')}</p>` : ''}`
      + `<dl>${row(t('quantity'), count(l.quantity))}${row(t('unit_price'), money(l.unit_price))}${row(t('amount'), money(l.total_price))}</dl>`
      + (options.length ? `<h3>${t('choices')}</h3><div class="scroll"><table><thead><tr><th>${t('quantity')}</th><th>${delivery}</th><th>${t('unit_price')}</th><th>${t('amount')}</th></tr></thead><tbody>${options.join('')}</tbody></table></div>` : '')
      + '</li>';
  };
  const lines = quote.lines.map(line).join('');
  const choices = quote.lines.some((l) => l.options);
  const until = quote.valid_until ? new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${quote.valid_until}T00:00:00Z`)) : null;
  return `<h1>${quote.number ? pdf('doc_title', { no: quote.number }) : t('title')}</h1>${until ? `<p><strong>${t('valid_until', { date: until })}</strong></p>` : ''}<p class="soft">${t('intro')}</p>`
    + `<ol>${lines}</ol><div class="totals"><dl>${quote.shipping !== null ? row(pdf('subtotal'), money(quote.subtotal)) + row(pdf('shipping'), money(quote.shipping)) : ''}${row(t('total'), money(quote.total_net), true)}</dl></div>`
    + (choices ? `<p class="soft">${t('choices_note')}</p>` : '')
    + (quote.min_order_value !== null ? `<p class="soft">${pdf('options_min', { amount: new Intl.NumberFormat(lang, { minimumFractionDigits: 2 }).format(quote.min_order_value) })}</p>` : '');
}

export function createShareHandler(portsFor: (env: OpsEnv) => Ports = (env) => makePorts(env)) {
  return async function handleShare(c: Context<OpsHono>): Promise<Response> {
    const method = c.req.method;
    const lang = customerLanguage(new URL(c.req.url).searchParams.get('lang'));
    const t = wordsOf(lang);
    const done = (outcome: string, response: Response): Response => {
      console.log(formatLogLine(LOG_PREFIX, 'shared quote', { method, outcome }));
      return response;
    };
    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD, POST', 'Cache-Control': 'no-store' } });
    if (!(await readFlag(c.env, QUOTE_SHARE_FLAG)).enabled) return done('off', new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } }));
    if (method !== 'POST') return emptyPage(lang);
    try {
      const token = (await c.req.text()).trim();
      const answer = SHARE_TOKEN_RE.test(token) ? await portsFor(c.env).db.rpc<SharedAnswer | null>('quote_share_open', { p_token_sha256: await tokenHash(token) }) : null;
      if (!answer) return done('invalid', part(404, message(t, 'invalid')));
      if (answer.state !== 'open') return done(answer.state, part(410, message(t, answer.state)));
      return done('shown', part(200, quoteHtml(answer, lang)));
    } catch {
      return done('error', part(503, `<p role="alert">${t('retry')}</p>`));
    }
  };
}

export function register(app: Hono<OpsHono>): void {
  app.all(QUOTE_SHARE_PATH, createShareHandler());
}
