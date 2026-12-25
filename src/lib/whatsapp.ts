// The number of the link "Chat on WhatsApp" (roadmap WP 9.1), from <meta name="mh-whatsapp"> that microns-site puts into the
// page while the flag site.whatsapp_link is on (workers/site/src/whatsapp.ts).
//
// Rules
//   - A page the Worker rendered (it holds #seo-content) sends no request: without the tag nothing is shown.
//   - Any other first page (sign-in, portal, unknown address) never has the tag. A visitor who goes on from there to a public
//     page without a page load gets the number from GET /api/site-flags (src/lib/siteFlags.ts), asked on that public page.
//   - Never on the domain of a tenant: that is another company. (A preview host counts as one here; it has the tag only.)
import { useLocation } from 'react-router-dom';
import { useTenant } from '@/contexts/TenantContext';
import { useSiteFlag } from '@/lib/siteFlags';
import { LANGUAGES } from '../../middleware/types';
import { whatsappNumber } from '../../workers/shared/src/business/whatsapp';

/** What the first document of the visit says; it does not change while the visitor moves inside the app. */
let first: { number: string | null; rendered: boolean } | undefined;

/** Digits as wa.me wants them; null for anything else. */
export const parseWhatsapp = (v: string | null | undefined): string | null => (v && /^[1-9]\d{6,14}$/.test(v) ? v : null);

/** Public pages of the website only: every other address has no language in front (dashboard, portals, partner pages, pages
 *  behind a token), and signing in is no place for it. A visitor gets there without a new page load, so the tag is still there. */
export function whatsappPage(pathname: string): boolean {
  const [lang, page] = pathname.split('/').filter(Boolean);
  return (LANGUAGES as readonly string[]).includes(lang) && page !== 'login';
}

/** The number for the page that is open, or null = no link. */
export function useWhatsappNumber(): string | null {
  const { isTenantSubdomain, isCustomDomain } = useTenant();
  const shown = whatsappPage(useLocation().pathname);
  first ??= {
    number: parseWhatsapp(document.querySelector('meta[name="mh-whatsapp"]')?.getAttribute('content')),
    rendered: document.getElementById('seo-content') !== null,
  };
  const ask = shown && first.number === null && !first.rendered && !isTenantSubdomain && !isCustomDomain;
  const flag = useSiteFlag('site.whatsapp_link', ask);
  if (!shown) return null;
  return ask ? whatsappNumber(flag.value.number) : first.number;
}

/** Tests only. */
export function resetWhatsapp(): void {
  first = undefined;
}
