// Bindings, vars and secrets the Phase 7 data plane adds to microns-ops (PHASE7_SPEC.md §4.1, §4.17).
// `OpsEnv` itself gains no field (its field list is pinned by the earlier env and config tests); every name here is
// optional and checked where it is used, so an `OpsEnv` is assignable to `DataPlaneEnv` and an unrelated deploy
// never depends on these. Secrets are declared by name only; values live in `wrangler secret` or the gitignored
// .dev.vars.

import type { OpsEnv } from '../env';

export interface DataPlaneEnv extends OpsEnv {
  // ----- Phase 7: data plane (all optional, checked per use) -----
  // bindings
  DB?: D1Database;                                       // D1 microns-db (jurisdiction eu), migrations_dir "migrations"
  STORAGE_FILES?: R2Bucket;                              // R2 microns-storage (jurisdiction eu), key <bucket>/<path>
  AUTH_RATE_LIMIT_EMAIL?: RateLimit;                     // namespace 2005, 5 per 60 s (keys pw:<email>:<ip>, mail:<email>)
  AUTH_RATE_LIMIT_IP?: RateLimit;                        // namespace 2006, 30 per 60 s (key ip:<ip>)
  DATA_RATE_LIMIT_PUBLIC?: RateLimit;                    // namespace 2007, 10 per 60 s (key rfq:<ip>; anonymous create_public_rfq only)
  // vars
  AUTH_MAIL_FROM?: string;                               // "Microns Hub <info@micronshub.eu>"
  AUTH_REDIRECT_HOSTS?: string;                          // comma list of exact extra redirect hosts (www, the preview host)
  DATA_CORS_ORIGINS?: string;                            // comma list; '*' matches one DNS label (default in constants.ts)
  // secrets (optional at deploy, checked per use; F7-14)
  AUTH_JWT_SECRET?: string;                              // HS256 access tokens, refresh-token MACs, signed storage URLs
  TELEGRAM_WEBHOOK_SECRET?: string;                      // X-Telegram-Bot-Api-Secret-Token of the bot webhook
  FACEBOOK_PAGE_ID?: string;
  FACEBOOK_ACCESS_TOKEN?: string;
  LINKEDIN_ORG_ID?: string;
  LINKEDIN_ACCESS_TOKEN?: string;
  XOMETRY_REVIEW_API_URL?: string;
  XOMETRY_REVIEW_API_TOKEN?: string;
  XOMETRY_PARTNER_AUTH_TOKEN?: string;
  XOMETRY_PARTNER_COOKIE?: string;
  XOMETRY_COUNTEROFFER_MUTATION?: string;
  XOMETRY_COUNTEROFFER_OPERATION_NAME?: string;
  // T2 only (generated configs); never in the production wrangler.jsonc, refused by the bundle check (G7-9)
  T2_DATA_ADMIN?: string;                                // '1' enables /__t2/data under the runtime guard (§5.5)
  T2_DATA_STUB_URL?: string;                             // stub server URL; used only when it is a loopback http URL
  // Rebuild Phase 1: recipients of the new-request alert (comma list; default info@micronshub.eu)
  RFQ_NOTIFY_TO?: string;
}
