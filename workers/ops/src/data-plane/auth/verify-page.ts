// The page behind the links for a new password ('recovery') and for confirming an address after sign-up ('link'), in the
// 14 site languages (shared/src/mail/customer-messages.js, group verify_page). Made like the page behind a portal link
// (access-page.ts, page-shell.ts): opening it changes nothing, only its button uses the link up (link.ts).
//
//   open     a button that sends the secret of the link in the body of a POST; it works without JavaScript
//   missing  the address has no whole secret: a mail program cut the link
//   used     the link did its work, or the password was changed after the mail (that ends every older link, link.ts):
//            also a plain link to the sign-in page
//   expired  the link is too old, or not one of ours
//   busy     too many attempts
//
// missing, used and expired lead to a new link:
//   recovery  the page that asks for a link for a new password. The error in the address makes it show that form to
//             somebody who is signed in here with another account too (src/pages/ResetPassword.tsx)
//   link      the form for a portal link (`portalLinks`: that sign-in is on), which does the same for the account: it
//             proves the mailbox and links the earlier requests (access.ts, 4 and 5). Else as recovery

import { customerLanguage, customerText, type CustomerKey } from '../../../../shared/src/mail/customer-messages.js';
import { askForm } from './access-page';
import { esc, linkPage, ONCE } from './page-shell';

export type VerifyType = 'recovery' | 'link';
export type VerifyPageState = 'open' | 'missing' | 'used' | 'expired' | 'busy';

const STATUS: Readonly<Record<VerifyPageState, number>> = { open: 200, missing: 200, used: 410, expired: 410, busy: 429 };

const RESET_PAGE = '/reset-password#error=access_denied';
const RESET_PAGE_ENDED = `${RESET_PAGE}&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`;

export interface VerifyPageOptions {
  type: VerifyType;
  /** Any value; unknown = English. */
  language: unknown;
  portalLinks?: boolean;
}

/** `o.token`: the secret of a live link; `o.site`: the origin the button may lead to besides the page's own. */
export function verifyPage(state: 'open', o: VerifyPageOptions & { token: string; site: string }): Response;
export function verifyPage(state: Exclude<VerifyPageState, 'open'>, o: VerifyPageOptions): Response;
export function verifyPage(state: VerifyPageState, o: VerifyPageOptions & { token?: string; site?: string }): Response {
  const lang = customerLanguage(o.language);
  const tx = (key: CustomerKey<'verify_page'>): string => esc(customerText(lang, 'verify_page', key));
  const shared = (key: 'missing' | 'busy'): string => esc(customerText(lang, 'access_page', key));
  const button = (): string => esc(o.type === 'link' ? customerText(lang, 'account_link', 'button') : customerText(lang, 'password_reset', 'button'));
  const field = (name: string, value: string): string => `<input type="hidden" name="${name}" value="${esc(value)}">`;
  const again = (): string => (o.type === 'link' && o.portalLinks
    ? askForm(lang)
    : `<p><a href="${esc(state === 'missing' ? RESET_PAGE : RESET_PAGE_ENDED)}">${tx('again')}</a></p>`);
  return linkPage({
    status: STATUS[state],
    lang,
    title: customerText(lang, 'verify_page', 'title'),
    formOrigins: o.site ? [o.site] : [],
    parts: (script) => {
      switch (state) {
        case 'open':
          return {
            body: `<p>${tx(`${o.type}_open`)}</p><form method="post" action="/auth/v1/verify">${field('lang', lang)}${field('type', o.type)}${field('token', o.token ?? '')}`
              + `<button>${button()}</button></form>${script(ONCE)}`,
          };
        case 'busy':
          return { body: `<p role="status">${shared('busy')}</p>` };
        case 'missing':
          return { body: `<p>${shared('missing')}</p>${again()}` };
        case 'used':
          return { body: `<p>${tx('used')}</p>${again()}<p><a href="/login">${tx('sign_in')}</a></p>` };
        case 'expired':
          return { body: `<p>${tx(`${o.type}_expired`)}</p>${again()}` };
      }
    },
  });
}
