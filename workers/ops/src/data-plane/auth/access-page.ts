// The page behind a portal link (roadmap WP 2.1): a small document of its own, without the React app, in the 14 site
// languages (shared/src/mail/customer-messages.js, group access_page).
//
//   open     "Open my customer portal": a button that sends the secret of the link in the body of a POST. Opening the
//            page changes nothing, so a mail scanner that fetches the link does not use it up. Below it, for every
//            address alike: the first link can end an older password (access.ts, 4)
//   missing  the address has no secret: a mail program cut the link
//   used     the link did its work: also a plain link to the portal, for somebody who is still signed in on this device
//   expired  the link is too old, or not one of ours
//   sent     the same sentence for every address
//   busy     too many attempts
// missing, used and expired show the form that asks for a new link.
//
// Rules
//   - Referrer-Policy: no-referrer, no-store, noindex, no frame, no outside file; script and style only with the nonce
//     of the answer.
//   - The secret comes with the address (access-link.ts) and the server writes it into the form, so the page works without
//     JavaScript, after a reload and in another window.
//   - Links of mails sent before 29 December 2026 carry the secret behind '#', which only a script can read: the state
//     'missing' opens the same page with the secret as a parameter. Those links end with January 5, 2027; the script can go then.
//   - A second press of the button must not end the first: the answer of the first carries the session, and the second
//     would only learn that the link is used. The script holds it back.

import { customerLanguage, customerText, type CustomerKey, type CustomerLanguage } from '../../../../shared/src/mail/customer-messages.js';
import { ACCESS_PURPOSES } from './access-link';
import { apiVersionHeaders } from './errors';
import { randomBase64url } from './tokens';

export type AccessPageState = 'open' | 'missing' | 'used' | 'expired' | 'sent' | 'busy';

/** The portal for somebody who is signed in; anybody else gets the sign-in page there. */
export const PORTAL_PATH = '/customer/projects';

const STATUS: Readonly<Record<AccessPageState, number>> = { open: 200, missing: 200, used: 410, expired: 410, sent: 200, busy: 429 };

const STYLE = 'body{margin:0;background:#F4F6F6;color:#23282B;font:16px/1.5 Arial,sans-serif}main{max-width:26rem;margin:12vh auto 0;padding:24px;background:#fff;border:1px solid #D9DEDF;border-radius:8px}'
  + 'h1{font-size:20px;margin:0 0 12px}label{display:block;font-weight:bold;margin:16px 0 4px}input{box-sizing:border-box;width:100%;min-height:44px;padding:8px 12px;font-size:16px;border:1px solid #8A9396;border-radius:6px}'
  + 'button{width:100%;min-height:48px;margin-top:16px;padding:0 16px;font-size:16px;font-weight:bold;color:#fff;background:#007C7C;border:0;border-radius:6px;cursor:pointer}'
  + 'button:focus-visible,input:focus-visible{outline:3px solid #23282B;outline-offset:2px}a{color:#007C7C}@media(max-width:480px){main{margin:16px}}';

/** One press of the button; a page that comes back from the history of the browser may be used again. */
const ONCE = "(function(){var s=false;addEventListener('submit',function(e){if(s)e.preventDefault();s=true});addEventListener('pageshow',function(){s=false})})();";
/** A link of an older mail: the secret behind '#' becomes the parameter. */
const oldLink = (lang: CustomerLanguage): string =>
  `(function(){var m=/^#([A-Za-z0-9_-]{43})$/.exec(location.hash);if(m){document.documentElement.hidden=true;location.replace('${ACCESS_PURPOSES.portal.path}?token='+m[1]+'&lang=${lang}')}})();`;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** The answer for one state; `language` is any value (unknown = English). `token`: the secret of a live link, only for 'open'. */
export function accessPage(state: 'open', language: unknown, token: string): Response;
export function accessPage(state: Exclude<AccessPageState, 'open'>, language: unknown): Response;
export function accessPage(state: AccessPageState, language: unknown, token = ''): Response {
  const lang: CustomerLanguage = customerLanguage(language);
  const tx = (key: CustomerKey<'access_page'>): string => esc(customerText(lang, 'access_page', key));
  const nonce = randomBase64url(16);
  const script = (code: string): string => `<script nonce="${nonce}">${code}</script>`;
  const field = `<input type="hidden" name="lang" value="${lang}">`;
  const askForm = `<form method="post" action="/auth/v1/access/request">${field}<label for="email">${tx('email')}</label>`
    + `<input id="email" name="email" type="email" autocomplete="email" maxlength="255" required><button>${tx('send')}</button></form>`;
  let head = '';
  let body: string;
  if (state === 'open') {
    body = `<p>${tx('open')}</p><form method="post" action="/auth/v1/access">${field}<input type="hidden" name="token" value="${esc(token)}">`
      + `<button>${tx('open_button')}</button></form><p>${tx('first_link')}</p>${script(ONCE)}`;
  } else if (state === 'sent' || state === 'busy') body = `<p role="status">${tx(state)}</p>`;
  else {
    if (state === 'missing') head = script(oldLink(lang));
    body = `<p>${tx(state)}</p>${askForm}${state === 'used' ? `<p><a href="${PORTAL_PATH}">${tx('signed_in')}</a></p>` : ''}`;
  }
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta name="robots" content="noindex"><title>${tx('title')}</title><style nonce="${nonce}">${STYLE}</style>${head}</head>`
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
