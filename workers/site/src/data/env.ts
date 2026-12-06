// Bindings, vars and secrets the Phase 7 data plane adds to microns-site (PHASE7_SPEC.md §4.13, §4.17).
// `Env` itself gains no field (its field list is pinned by the earlier env tests); every name here is optional and
// checked where it is used, so an `Env` is assignable to `SiteDataEnv`. Secrets are declared by name only; values
// live in `wrangler secret` or the gitignored .dev.vars.

import type { Env } from '../env';

export interface SiteDataEnv extends Env {
  // ----- Phase 7: data plane (all optional, checked per use) -----
  // bindings
  DB?: D1Database;                       // D1 microns-db (jurisdiction eu): in-process reads (SEO, sitemap, gate lookups)
  STORAGE_FILES?: R2Bucket;              // R2 microns-storage (jurisdiction eu): in-process public object reads
  // secrets (optional at deploy, checked per use; F7-14)
  AUTH_JWT_SECRET?: string;              // enables local access-token verification; without it user work goes to ops
  // T2 only (generated configs); never in the production wrangler.jsonc, refused by the bundle check (G7-9)
  T2_DATA_ADMIN?: string;                // '1' routes /__t2/data to ops under the runtime guard (§5.5)
  T2_DATA_STUB_URL?: string;             // stub server URL; used only when it is a loopback http URL
}
