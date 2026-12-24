// The page behind a portal link (roadmap WP 2.1): a small document of its own, without the React app, in the 14 site
// languages (shared/src/mail/customer-messages.js, group access_page).
//
//   open     "Open my customer portal": a button that sends the secret of the link in the body of a POST. Opening the
//            page changes nothing, so a mail scanner that fetches the link does not use it up. Below it, for every
//            address alike: the first link can end an older password (access.ts, 4)
//   expired  the link was used or is too old: a form that asks for a new one
//   sent     the same sentence for every address
//   busy     too many attempts
//
// Rules
//   - Referrer-Policy: no-referrer, no-store, noindex, no frame, no outside file; script and style only with the nonce
//     of the answer.
//   - The secret stands behind '#' in the address. The script moves it into the form and removes it from the address
//     bar and the history at once; it is never written into the HTML by the server. Without a secret in the address the
//     page shows the form for a new link.

import { customerLanguage, customerText, type CustomerKey, type CustomerLanguage } from '../../../../shared/src/mail/customer-messages.js';
import { apiVersionHeaders } from './errors';
import { randomBase64url } from './tokens';

export type AccessPageState = 'open' | 'expired' | 'sent' | 'busy';

const STATUS: Readonly<Record<AccessPageState, number>> = { open: 200, expired: 410, sent: 200, busy: 429 };

const STYLE = 'body{margin:0;background:#F4F6F6;color:#23282B;font:16px/1.5 Arial,sans-serif}main{max-width:26rem;margin:12vh auto 0;padding:24px;background:#fff;border:1px solid #D9DEDF;border-radius:8px}'
  + 'h1{font-size:20px;margin:0 0 12px}label{display:block;font-weight:bold;margin:16px 0 4px}input{box-sizing:border-box;width:100%;min-height:44px;padding:8px 12px;font-size:16px;border:1px solid #8A9396;border-radius:6px}'
  + 'button{width:100%;min-height:48px;margin-top:16px;padding:0 16px;font-size:16px;font-weight:bold;color:#fff;background:#007C7C;border:0;border-radius:6px;cursor:pointer}'
  + 'button:focus-visible,input:focus-visible{outline:3px solid #23282B;outline-offset:2px}[hidden]{display:none}@media(max-width:480px){main{margin:16px}}';

const SCRIPT = "(function(){var m=/^#([A-Za-z0-9_-]{43})$/.exec(location.hash),o=document.getElementById('open'),n=document.getElementById('new');"
  + "if(location.hash)history.replaceState(null,'',location.pathname+location.search);"
  + "if(m){document.getElementById('token').value=m[1];o.hidden=false}else{n.hidden=false}})();";

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** The answer for one state; `language` is any value (unknown = English). */
export function accessPage(state: AccessPageState, language: unknown): Response {
  const lang: CustomerLanguage = customerLanguage(language);
  const tx = (key: CustomerKey<'access_page'>): string => esc(customerText(lang, 'access_page', key));
  const nonce = randomBase64url(16);
  const field = `<input type="hidden" name="lang" value="${lang}">`;
  const askForm = `<form method="post" action="/auth/v1/access/request">${field}<label for="email">${tx('email')}</label>`
    + `<input id="email" name="email" type="email" autocomplete="email" maxlength="255" required><button>${tx('send')}</button></form>`;
  let body: string;
  if (state === 'open') {
    body = `<div id="open" hidden><p>${tx('open')}</p><form method="post" action="/auth/v1/access">${field}<input type="hidden" name="token" id="token">`
      + `<button>${tx('open_button')}</button></form><p>${tx('first_link')}</p></div><div id="new" hidden><p>${tx('expired')}</p>${askForm}</div>`
      + `<noscript><p>${tx('script')}</p></noscript><script nonce="${nonce}">${SCRIPT}</script>`;
  } else if (state === 'expired') body = `<p>${tx('expired')}</p>${askForm}`;
  else body = `<p role="status">${tx(state)}</p>`;
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta name="robots" content="noindex"><title>${tx('title')}</title><style nonce="${nonce}">${STYLE}</style></head>`
    + `<body><main><h1>${tx('title')}</h1>${body}</main></body></html>`;
  const headers = apiVersionHeaders({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
  });
  return new Response(html, { status: STATUS[state], headers });
}
