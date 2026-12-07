// In-process data access of microns-site: the interceptor and its handler (PHASE7_SPEC.md §4.13, F7-14).
//
// The site's in-process handler (createSiteDataHandler) serves, for server code running in this Worker (the gate's
// lookups, the SEO handler, the sitemap, the shimmed /api code):
//   /rest/v1                 on an engine over the site's DB: the service principal (F7-5, the in-process key), the
//                            anonymous principal, and user bearers when AUTH_JWT_SECRET and DB are bound (local
//                            verification with the site's one session checker per isolate, siteLocalAuth); a
//                            user-bearer request without the secret is forwarded to ops
//   /auth/v1/*               forwarded unchanged to env.OPS.fetch (the public plane: the service marking is not
//                            forwarded), so the gate's remote GET /auth/v1/user keeps working without the site secret
//   GET/HEAD /storage/v1/object/public/*   from STORAGE_FILES (public buckets; tenant buckets of active tenants only)
//   everything else          404 with no body
// Every request writes one line `[microns-site] data <surface> <table or function> <method> <status> <ms>` (G7-8);
// a failure answers the surface's 503 of §4.14 and logs `data <surface> - - 503 <ms>` (withDataRequestLog). A
// forwarded /auth/v1 or user-bearer request is logged here and again by ops, each Worker for its own part.
// installSiteData() installs the interceptor once per isolate (only in workerd) and keeps the env of the latest
// request; with T2_DATA_STUB_URL usable under the T2 guard the stub bridge asks the T2 stub first (§5.5).

import { siteLocalAuth } from '../auth/supabase-jwt';
import { authIssuer, AUTH_PREFIX, DEFAULT_SITE_ORIGIN, REST_PREFIX, STORAGE_PREFIX } from '../../../shared/src/data/constants';
import { d1Driver } from '../../../shared/src/data/driver';
import { createEngine, type DataEngine } from '../../../shared/src/data/engine';
import { errorResponse, pgError, setDataLogPrefix, surfaceUnavailable } from '../../../shared/src/data/errors';
import { installDataInterceptor, withDataRequestLog, type InProcessHandler } from '../../../shared/src/data/inprocess';
import { hasUserBearer, resolvePrincipal } from '../../../shared/src/data/principal';
import { handleRest } from '../../../shared/src/data/rest';
import { withT2StubBridge } from '../../../shared/src/data/t2-bridge';
import type { SessionChecker } from '../../../shared/src/data/types';
import { tenantBucketsVisibleTo } from '../../../shared/src/storage/compat/buckets';
import { bucketIdFromSegment, servePublicObject } from '../../../shared/src/storage/compat/public-read';
import { bucketNotFound, storageErrorResponse } from '../../../shared/src/storage/compat/keys';
import { LOG_PREFIX } from '../env';
import type { SiteDataEnv } from './env';

const PUBLIC_OBJECT_PREFIX = `${STORAGE_PREFIX}object/public/`;
const TENANT_BUCKET_PREFIX = 'tenant-';

/** A checker for the service and anonymous principals, which never ask it. */
const NO_SESSIONS: SessionChecker = {
  async check() {
    return 'unavailable';
  },
  invalidate() {},
};

/** The request unchanged to ops on the public plane; 503 of the surface when the binding is missing. */
async function forwardToOps(request: Request, env: SiteDataEnv): Promise<Response> {
  if (!env.OPS) return surfaceUnavailable(new URL(request.url).pathname);
  return env.OPS.fetch(request);
}

async function serveRest(request: Request, path: string, env: SiteDataEnv, service: boolean): Promise<Response> {
  const local = siteLocalAuth(env);
  if (!service && !local && hasUserBearer(request.headers)) return forwardToOps(request, env);
  if (!env.DB) return surfaceUnavailable(REST_PREFIX);
  const resolved = await resolvePrincipal(request.headers, {
    jwtSecret: local?.jwtSecret,
    issuer: local?.issuer ?? authIssuer(env.SITE_ORIGIN || DEFAULT_SITE_ORIGIN),
    sessions: local?.sessions ?? NO_SESSIONS,
    inProcessServiceKey: service ? env.SUPABASE_SERVICE_ROLE_KEY : undefined,
  });
  if (!resolved.ok) return errorResponse(pgError(resolved.status, resolved.code, resolved.message));
  return handleRest(request, path, { engine: createEngine({ driver: d1Driver(env.DB) }), principal: resolved.principal });
}

/** Active tenants' slugs for a tenant bucket (an anonymous read sees active tenants only); none for other buckets. */
async function publicTenantSlugs(bucket: string, engine: DataEngine | null): Promise<ReadonlySet<string>> {
  if (!bucket.startsWith(TENANT_BUCKET_PREFIX) || engine === null) return new Set();
  return new Set((await tenantBucketsVisibleTo(engine, await engine.context({ kind: 'anon' }))).keys());
}

async function servePublic(request: Request, pathname: string, env: SiteDataEnv): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return new Response(null, { status: 404 });
  const rest = pathname.slice(PUBLIC_OBJECT_PREFIX.length);
  const slash = rest.indexOf('/');
  const bucket = bucketIdFromSegment(slash < 0 ? rest : rest.slice(0, slash));
  if (bucket === null) return storageErrorResponse(bucketNotFound(), method);
  if (!env.STORAGE_FILES) return surfaceUnavailable(pathname);
  const engine = env.DB ? createEngine({ driver: d1Driver(env.DB) }) : null;
  const slugs = await publicTenantSlugs(bucket, engine);
  return servePublicObject(env.STORAGE_FILES, bucket, slash < 0 ? '' : rest.slice(slash + 1), method as 'GET' | 'HEAD', slugs);
}

/**
 * The site's in-process handler (§4.13, site row), which installSiteData installs (BA7-10): /rest/v1 on the engine
 * over env.DB for the service and anonymous principals and, when AUTH_JWT_SECRET is bound, for user bearers; a
 * user-bearer /rest/v1 request without the secret and every /auth/v1 request forwarded to env.OPS.fetch on the public
 * plane; GET/HEAD /storage/v1/object/public/* from STORAGE_FILES; everything else 404. The SEO replay test (§5.6,
 * WP7-11) runs createSeoHandler({ fetch: createDataFetch({ handler: createSiteDataHandler(env), … }) }).
 */
export function createSiteDataHandler(env: SiteDataEnv): InProcessHandler {
  return withDataRequestLog(async (request, o) => {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(AUTH_PREFIX)) return await forwardToOps(request, env);
    if (pathname.startsWith(REST_PREFIX)) return await serveRest(request, pathname.slice(REST_PREFIX.length), env, o.service);
    if (pathname.startsWith(PUBLIC_OBJECT_PREFIX)) return await servePublic(request, pathname, env);
    return new Response(null, { status: 404 });
  }, LOG_PREFIX);
}

let latest: { env: SiteDataEnv; handler: InProcessHandler } | null = null;

/** Per request, first statement of the site fetch(); idempotent; keeps the latest env; no-op outside workerd. */
export function installSiteData(env: SiteDataEnv): void {
  if (typeof navigator === 'undefined' || navigator.userAgent !== 'Cloudflare-Workers') return;
  if (!latest || latest.env !== env) latest = { env, handler: withT2StubBridge(createSiteDataHandler(env), env) };
  setDataLogPrefix(LOG_PREFIX);
  installDataInterceptor({
    handler: (request, o) => (latest as { handler: InProcessHandler }).handler(request, o),
    serviceKey: () => latest?.env.SUPABASE_SERVICE_ROLE_KEY,
  });
}
