// What a page shows while the supplier enquiry form is on (roadmap WP 9.5, flag site.supplier_form, read by readTools).
//
//   supplierFormOn(...)      the switch is on and this is the site's own host or a preview: a tenant's domain is another
//                            company, there the page, the link and the address of the form do not exist
//   supplierFormHead         the tag the React footer and page read (src/lib/supplierForm.ts)
//
// Apart from api/supplier-enquiry.ts because the page renderer uses it: nothing here may import from api/
// (tests/middleware/smoke.mjs).

import type { Env } from './env';
import { ownSite } from './own-site';

export const supplierFormOn = (flag: boolean, env: Pick<Env, 'SITE_ORIGIN' | 'PREVIEW_HOSTNAMES'>, url: URL): boolean => flag && ownSite(env, url);

export const supplierFormHead = '  <meta name="mh-supplier-form" content="on" />\n';
