// Which address is our own site: its own host and the previews. A tenant's domain is another company: there the page for design
// offices (roadmap WP 10.8), the supplier enquiry form (WP 9.5), their links and the addresses of their forms are unknown.
//
// Apart from api/ because the page renderer uses it: nothing here may import from api/ (tests/middleware/smoke.mjs).

import type { Env } from './env';
import { isPreviewHost } from './preview';

export function ownSite(env: Pick<Env, 'SITE_ORIGIN' | 'PREVIEW_HOSTNAMES'>, url: URL): boolean {
  try {
    return url.hostname === new URL(env.SITE_ORIGIN).hostname || isPreviewHost(url.hostname, env as Env);
  } catch {
    return false;
  }
}
