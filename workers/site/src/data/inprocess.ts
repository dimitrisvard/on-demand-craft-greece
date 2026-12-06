// In-process data access of microns-site: the interceptor and its handler (PHASE7_SPEC.md §4.13, F7-14).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

import type { InProcessHandler } from '../../../shared/src/data/inprocess';
import type { SiteDataEnv } from './env';

/** Per request, first statement of the site fetch(); idempotent; keeps the latest env; no-op outside workerd. */
export function installSiteData(env: SiteDataEnv): void {
  throw new Error('not implemented: WP7-7');
}

/**
 * The site's in-process handler (§4.13, site row), which installSiteData installs (BA7-10): /rest/v1 on the engine
 * over env.DB for the service and anonymous principals and, when AUTH_JWT_SECRET is bound, for user bearers; a
 * user-bearer /rest/v1 request without the secret and every /auth/v1 request forwarded to env.OPS.fetch on the public
 * plane; GET/HEAD /storage/v1/object/public/* from STORAGE_FILES; everything else 404. The SEO replay test (§5.6,
 * WP7-11) runs createSeoHandler({ fetch: createDataFetch({ handler: createSiteDataHandler(env), … }) }).
 */
export function createSiteDataHandler(env: SiteDataEnv): InProcessHandler {
  throw new Error('not implemented: WP7-7');
}
