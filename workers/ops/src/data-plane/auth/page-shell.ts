// The frame of the pages behind the links of our mails (access-page.ts, verify-page.ts): a small document of its own,
// without the React app.
//
//   - Referrer-Policy: no-referrer, no-store, noindex, no frame, no outside file; script and style only with the nonce
//     of the answer.
//   - A second press of a button must not end the first: the answer of the first carries the session, and the second
//     would only learn that the link is used. ONCE holds it back.

import type { CustomerLanguage } from '../../../../shared/src/mail/customer-messages.js';
import { apiVersionHeaders } from './errors';
import { randomBase64url } from './tokens';

const STYLE = 'body{margin:0;background:#F4F6F6;color:#23282B;font:16px/1.5 Arial,sans-serif}main{max-width:26rem;margin:12vh auto 0;padding:24px;background:#fff;border:1px solid #D9DEDF;border-radius:8px}'
  + 'h1{font-size:20px;margin:0 0 12px}label{display:block;font-weight:bold;margin:16px 0 4px}input{box-sizing:border-box;width:100%;min-height:44px;padding:8px 12px;font-size:16px;border:1px solid #8A9396;border-radius:6px}'
  + 'button{width:100%;min-height:48px;margin-top:16px;padding:0 16px;font-size:16px;font-weight:bold;color:#fff;background:#007C7C;border:0;border-radius:6px;cursor:pointer}'
  + 'button:focus-visible,input:focus-visible{outline:3px solid #23282B;outline-offset:2px}a{color:#007C7C}@media(max-width:480px){main{margin:16px}}';

/** One press of the button; a page that comes back from the history of the browser may be used again. */
export const ONCE = "(function(){var s=false;addEventListener('submit',function(e){if(s)e.preventDefault();s=true});addEventListener('pageshow',function(){s=false})})();";

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export interface LinkPage {
  status: number;
  lang: CustomerLanguage;
  /** Plain text. */
  title: string;
  /** HTML of the page; `script` wraps code in a script element that the page's policy allows. */
  parts(script: (code: string) => string): { head?: string; body: string };
  /** Origins besides our own that the answer to a form may lead to (browsers apply form-action to redirects too). */
  formOrigins?: readonly string[];
}

export function linkPage(p: LinkPage): Response {
  const nonce = randomBase64url(16);
  const { head = '', body } = p.parts((code) => `<script nonce="${nonce}">${code}</script>`);
  const title = esc(p.title);
  const html = `<!doctype html><html lang="${p.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta name="robots" content="noindex"><title>${title}</title><style nonce="${nonce}">${STYLE}</style>${head}</head>`
    + `<body><main><h1>${title}</h1>${body}</main></body></html>`;
  const headers = apiVersionHeaders({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; form-action ${["'self'", ...(p.formOrigins ?? [])].join(' ')}; frame-ancestors 'none'; base-uri 'none'`,
  });
  return new Response(html, { status: p.status, headers });
}
