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
// Rules (those of every such page: page-shell.ts)
//   - The secret comes with the address (access-link.ts) and the server writes it into the form, so the page works without
//     JavaScript, after a reload and in another window.
//   - Links of mails sent before 29 December 2026 carry the secret behind '#', which only a script can read: the state
//     'missing' opens the same page with the secret as a parameter. Those links end with January 5, 2027; the script can go then.

import { customerLanguage, customerText, type CustomerKey, type CustomerLanguage } from '../../../../shared/src/mail/customer-messages.js';
import { ACCESS_PURPOSES } from './access-link';
import { esc, linkPage, ONCE } from './page-shell';

export type AccessPageState = 'open' | 'missing' | 'used' | 'expired' | 'sent' | 'busy';

/** The portal for somebody who is signed in; anybody else gets the sign-in page there. */
export const PORTAL_PATH = '/customer/projects';

const STATUS: Readonly<Record<AccessPageState, number>> = { open: 200, missing: 200, used: 410, expired: 410, sent: 200, busy: 429 };

/** A link of an older mail: the secret behind '#' becomes the parameter. */
const oldLink = (lang: CustomerLanguage): string =>
  `(function(){var m=/^#([A-Za-z0-9_-]{43})$/.exec(location.hash);if(m){document.documentElement.hidden=true;location.replace('${ACCESS_PURPOSES.portal.path}?token='+m[1]+'&lang=${lang}')}})();`;

/** The form that asks for a new portal link (access.ts, requestAccessLink). */
export function askForm(lang: CustomerLanguage): string {
  const tx = (key: 'email' | 'send'): string => esc(customerText(lang, 'access_page', key));
  return `<form method="post" action="/auth/v1/access/request"><input type="hidden" name="lang" value="${lang}"><label for="email">${tx('email')}</label>`
    + `<input id="email" name="email" type="email" autocomplete="email" maxlength="255" required><button>${tx('send')}</button></form>`;
}

/** The answer for one state; `language` is any value (unknown = English). `token`: the secret of a live link, only for 'open'. */
export function accessPage(state: 'open', language: unknown, token: string): Response;
export function accessPage(state: Exclude<AccessPageState, 'open'>, language: unknown): Response;
export function accessPage(state: AccessPageState, language: unknown, token = ''): Response {
  const lang: CustomerLanguage = customerLanguage(language);
  const tx = (key: CustomerKey<'access_page'>): string => esc(customerText(lang, 'access_page', key));
  return linkPage({
    status: STATUS[state],
    lang,
    title: customerText(lang, 'access_page', 'title'),
    parts: (script) => {
      if (state === 'open') {
        return {
          body: `<p>${tx('open')}</p><form method="post" action="/auth/v1/access"><input type="hidden" name="lang" value="${lang}"><input type="hidden" name="token" value="${esc(token)}">`
            + `<button>${tx('open_button')}</button></form><p>${tx('first_link')}</p>${script(ONCE)}`,
        };
      }
      if (state === 'sent' || state === 'busy') return { body: `<p role="status">${tx(state)}</p>` };
      return {
        head: state === 'missing' ? script(oldLink(lang)) : '',
        body: `<p>${tx(state)}</p>${askForm(lang)}${state === 'used' ? `<p><a href="${PORTAL_PATH}">${tx('signed_in')}</a></p>` : ''}`,
      };
    },
  });
}
