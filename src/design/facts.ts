// Facts the public templates may show (rebuild rule 8). A value of null means the owner has not
// confirmed it yet (docs/rebuild/FACTS.md): the element that needs it is not rendered at all.
// Mockup text in yellow brackets maps to the null entries here; never ship the bracket text.
import { COMPANY } from '../../middleware/company';

export interface SiteFacts {
  /** Order-to-delivery time, e.g. "3–9 working days". FACTS F-04..F-08, manual item M-09. */
  leadTime: string | null;
  /** Standard and tightest tolerance, e.g. "ISO 2768-f, to ±0.005 mm". */
  tolerance: string | null;
  /** Where parts are made, beyond "Europe": in-house or partner workshops. Manual item M-07. */
  madeInDetail: string | null;
  /** First reply time for a request, e.g. "one working day". FACTS F-13. */
  responseTime: string | null;
  /** Confirmed customer quotes; the section renders only when this has entries. */
  testimonials: { quote: string; name: string; role: string; company: string }[];
}

export const SITE_FACTS: SiteFacts = {
  leadTime: null,
  tolerance: null,
  madeInDetail: null,
  responseTime: null,
  testimonials: [],
};

export const CONTACT = {
  phoneDisplay: COMPANY.telephone,
  phoneHref: `tel:${COMPANY.telephoneE164}`,
  email: COMPANY.email,
  place: 'Heraklion, Crete, Greece',
};

/**
 * The telephone number of a tenant, or ours. The table `tenants` also has a row for our own site, with our number written
 * without spaces: it is shown as everywhere else, or the header would change some seconds after the page is there.
 */
export function phoneOf(tenantPhone: string | null | undefined): { display: string; href: string } {
  const href = `tel:${(tenantPhone ?? '').replace(/\s+/g, '')}`;
  return !tenantPhone || href === CONTACT.phoneHref ? { display: CONTACT.phoneDisplay, href: CONTACT.phoneHref } : { display: tenantPhone, href };
}
