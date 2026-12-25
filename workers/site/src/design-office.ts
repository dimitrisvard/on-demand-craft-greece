// Where the page and the form for design offices exist (roadmap WP 10.8): on the site's own host and on previews. A tenant's
// domain is another company: there the page, its menu link and the address of the form are unknown.
//
// Apart from api/design-office.ts because the page renderer uses it: nothing here may import from api/
// (tests/middleware/smoke.mjs).

import type { Env } from './env';
import { isPreviewHost } from './preview';

export function ownSite(env: Pick<Env, 'SITE_ORIGIN' | 'PREVIEW_HOSTNAMES'>, url: URL): boolean {
  try {
    return url.hostname === new URL(env.SITE_ORIGIN).hostname || isPreviewHost(url.hostname, env as Env);
  } catch {
    return false;
  }
}
