// The link "Chat on WhatsApp" on microns-site (roadmap WP 9.1). What the flag means: shared/src/business/whatsapp.ts.
//
//   readWhatsapp(env, url)   the number the link opens, or null = nothing is shown
//   whatsappHead(number)     the head tag <meta name="mh-whatsapp"> the React pages read (src/lib/whatsapp.ts): the link is there
//                            with the first paint, without a request and without a shift. null = ''
//
// Rules
//   - Only on the site's own host and on previews; a tenant's domain is another company.
//   - Fail closed: flag off, a KV error, a malformed record or a number that is not valid = the page without the link.
//   - Only pages the SEO handler answers get the tag (/{lang}/...): never dashboard, portals or pages behind a token. A visitor who goes
//     from such a page to a public one without a page load gets the number from GET /api/site-flags (src/lib/whatsapp.ts).

import { WHATSAPP_FLAG, whatsappNumber } from '../../shared/src/business/whatsapp';
import type { Env } from './env';
import { isPreviewHost } from './preview';
import { readSiteFlags } from './site-flags';

/** Never throws. */
export async function readWhatsapp(env: Pick<Env, 'FLAGS' | 'SITE_ORIGIN' | 'PREVIEW_HOSTNAMES'>, url: URL): Promise<string | null> {
  try {
    if (url.hostname !== new URL(env.SITE_ORIGIN).hostname && !isPreviewHost(url.hostname, env as Env)) return null;
    // readSiteFlags logs a failed read itself; the value of a flag that is off is {}.
    return whatsappNumber((await readSiteFlags(env, [WHATSAPP_FLAG])).value(WHATSAPP_FLAG).number);
  } catch {
    return null;
  }
}

export const whatsappHead = (number: string | null): string => (number ? `  <meta name="mh-whatsapp" content="${number}" />\n` : '');
