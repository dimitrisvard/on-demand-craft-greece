// The number of the link "Chat on WhatsApp" (roadmap WP 9.1), from <meta name="mh-whatsapp"> that microns-site puts into the
// page while the flag site.whatsapp_link is on (workers/site/src/whatsapp.ts). No request: without the tag nothing is shown.
import { LANGUAGES } from '../../middleware/types';

let read: string | null | undefined;

/** Digits as wa.me wants them; null for anything else. */
export const parseWhatsapp = (v: string | null | undefined): string | null => (v && /^[1-9]\d{6,14}$/.test(v) ? v : null);

/** Public pages of the website only: every other address has no language in front (dashboard, portals, partner pages, pages
 *  behind a token), and signing in is no place for it. A visitor gets there without a new page load, so the tag is still there. */
export function whatsappPage(pathname: string): boolean {
  const [lang, page] = pathname.split('/').filter(Boolean);
  return (LANGUAGES as readonly string[]).includes(lang) && page !== 'login';
}

export function whatsappOfPage(pathname: string): string | null {
  if (typeof document === 'undefined') return null;
  if (read === undefined) read = parseWhatsapp(document.querySelector('meta[name="mh-whatsapp"]')?.getAttribute('content'));
  return read !== null && whatsappPage(pathname) ? read : null;
}

/** Tests only. */
export function resetWhatsapp(): void {
  read = undefined;
}
