// Names and limits of the Phase 7 data plane (PHASE7_SPEC.md §4.1 and the sections cited per group).
// No runtime import and erasable TypeScript only, so the data-move tools can load this file with Node type
// stripping as well as the Workers bundling it.

// ===== Origins and keys (§4.1, F7-3, F7-4) =====

/** In-process origin: answered inside the Worker by the interceptor (§4.13), never resolvable. */
export const INTERNAL_DATA_ORIGIN = 'https://data.microns.internal';

/** Legacy project origin: intercepted in-process like INTERNAL_DATA_ORIGIN and never fetched. */
export const LEGACY_DATA_ORIGINS: readonly string[] = ['https://cfjrtmtaitwzggzpkhxi.supabase.co'];

/** Public anon constant (value of SUPABASE_ANON_KEY and VITE_SUPABASE_ANON_KEY after the cutover); not a credential. */
export const PUBLIC_ANON_KEY = 'microns-public-anon-key';

/** The in-process service key must have at least this many characters to grant the service principal (F7-5). */
export const MIN_SERVICE_KEY_LENGTH = 32;

/** Tenant of the shared catalogue rows (`DEFT` macro, §4.6.1; `get_stock_summary` default). */
export const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

/** Production site origin; the var `SITE_ORIGIN` carries the same value on site and ops. */
export const DEFAULT_SITE_ORIGIN = 'https://www.micronshub.eu';

/** Access-token issuer for a site origin: `${SITE_ORIGIN}/auth/v1` (§4.1). */
export function authIssuer(siteOrigin: string): string {
  return `${siteOrigin.replace(/\/+$/, '')}/auth/v1`;
}

// ===== Paths (§4.1, §4.12, §4.14) =====

export const REST_PREFIX = '/rest/v1/';
export const AUTH_PREFIX = '/auth/v1/';
export const STORAGE_PREFIX = '/storage/v1/';
export const FUNCTIONS_PREFIX = '/functions/v1/';
export const REALTIME_PREFIX = '/realtime/v1/';

/** Every data-plane prefix the site routes (step 3b) and ops serves (F7-1). */
export const DATA_PLANE_PREFIXES: readonly string[] = [REST_PREFIX, AUTH_PREFIX, STORAGE_PREFIX, FUNCTIONS_PREFIX, REALTIME_PREFIX];

/** The one path of the Realtime stub (F7-2). */
export const REALTIME_WEBSOCKET_PATH = '/realtime/v1/websocket';

/** T2-only admin path (`/__t2/data`, §5.5); routed only under the T2 runtime guard. */
export const T2_ADMIN_PATH = '/__t2/data';

/** Subdomain labels that are never a tenant for redirects or CORS (§4.1). */
export const RESERVED_SUBDOMAIN_LABELS: readonly string[] = ['www', 'files', 'mcp', 'cad-vps', 'api', 'mail', 'admin', 'auth', 'data'];

// ===== PostgREST subset (§4.4) =====

/** Read cap per request (Supabase's default "Max rows", F7-29). */
export const MAX_ROWS = 1000;

/** Request body limit of /rest/v1 (413 PGRST413 above it, §4.4.8). */
export const MAX_BODY_BYTES = 4 * 1024 * 1024;

/** Rows per insert or upsert request (§4.4.6). */
export const MAX_WRITE_ROWS = 1000;

/** Nesting depth of embedded resources (§4.4.2). */
export const MAX_EMBED_DEPTH = 3;

// ===== D1 dialect limits enforced by the SQL builder (G7-7) =====

export const D1_MAX_BOUND_PARAMS = 100;
/**
 * UTF-8 bytes of one statement's SQL text (D1 limit 100,000 bytes; 100,001 bytes fail with SQLITE_TOOBIG, CF §1.1).
 * node:sqlite accepts longer statements, so the builder's own assertion enforces this value (G7-7, BA7-1).
 */
export const D1_MAX_STATEMENT_BYTES = 100_000;
export const D1_MAX_FUNCTION_ARGS = 127;
/** Key/value pairs per `json_object` call (127 arguments). */
export const D1_MAX_JSON_OBJECT_PAIRS = 63;
export const D1_MAX_PATTERN_BYTES = 50;

// ===== Internal tables (§4.1, F7-22) =====

export const POLICY_GUARD_TABLE = '_policy_guard';
export const POLICY_GUARD_CONSTRAINT = 'policy_check';
export const SEQUENCES_TABLE = '_sequences';
export const P7_STATE_TABLE = '_p7_state';

// ===== Public quote flow (F7-12, §4.6.1) =====

/** Follow-up writes of an anonymous quote are accepted for an RFQ created at most this long ago (`RECENT`). */
export const RECENT_RFQ_WINDOW_MS = 30 * 60 * 1000;
/** File references per RFQ accepted from the public quote flow (`ANONFILE`). */
export const MAX_PUBLIC_RFQ_FILES = 50;
/** Parts per `create_public_rfq` payload and the payload size limit (§4.7.1). */
export const MAX_PUBLIC_RFQ_PARTS = 50;
export const MAX_PUBLIC_RFQ_PAYLOAD_BYTES = 256 * 1024;

// ===== Rate limits (§4.1, §4.9.4; bindings on ops) =====

export const RATE_LIMIT_KEY_PREFIX = {
  ip: 'ip:',
  password: 'pw:',
  mail: 'mail:',
  publicRfq: 'rfq:',
} as const;

// ===== Auth (§4.9) =====

/** Value of the `X-Supabase-Api-Version` header on every auth answer. */
export const SUPABASE_API_VERSION = '2024-01-01';
export const ACCESS_TOKEN_TTL_SEC = 3600;
/** A revoked refresh token presented within this window returns the same child (F7-15, §4.9.2). */
export const REFRESH_REUSE_GRACE_SEC = 10;
export const SESSION_LIFETIME_SEC = 30 * 24 * 3600;
export const BCRYPT_COST = 10;
export const PASSWORD_MIN_BYTES = 6;
export const PASSWORD_MAX_BYTES = 72;
export const USER_METADATA_MAX_BYTES = 16 * 1024;
export const RECOVERY_TOKEN_TTL_SEC = 3600;
export const LINK_TOKEN_TTL_SEC = 24 * 3600;
/** Set by microns-site on create_public_rfq after its Turnstile check, removed from every incoming request (WP 2.1). */
export const TURNSTILE_RESULT_HEADER = 'X-Microns-Turnstile';
/** At most one recovery token per user in this window (§4.9.3). */
export const RECOVERY_RESEND_GAP_SEC = 60;
/** Session checker cache (§4.9.6). */
export const SESSION_CACHE_TTL_MS = 60_000;
export const SESSION_CACHE_MAX_ENTRIES = 1000;
/** Tenant-slug lookup cache of the redirect check (§4.9.3). */
export const REDIRECT_TENANT_CACHE_MS = 60_000;

// ===== Storage (§4.10) =====

/** Label of the key that signs object URLs: HMAC-SHA256(AUTH_JWT_SECRET, label). */
export const STORAGE_SIGNING_LABEL = 'storage-url-v1';
export const SIGNED_URL_MIN_SEC = 1;
export const SIGNED_URL_MAX_SEC = 604_800;
export const STORAGE_MAX_KEY_BYTES = 1024;
export const STORAGE_LIST_MAX = 1000;

// ===== Realtime stub (§4.12) =====

/** The stub closes a socket after this long. */
export const REALTIME_MAX_SOCKET_MS = 2 * 3600 * 1000;

// ===== CORS (§4.14) =====

/** Default of the ops var DATA_CORS_ORIGINS: build-time prerender, Vite dev, Vite preview. */
export const DEFAULT_DATA_CORS_ORIGINS = 'http://localhost:19001,http://localhost:8080,http://localhost:4173';

// ===== T2-only vars (G7-9, §5.5): never in a production configuration =====

export const T2_ONLY_VARS: readonly string[] = ['T2_DATA_ADMIN', 'T2_DATA_STUB_URL'];
