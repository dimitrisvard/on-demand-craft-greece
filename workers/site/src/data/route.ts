// Router step 3b of microns-site: the data-plane prefixes on every host (PHASE7_SPEC.md §4.14, D7-3).
//
// Rules
//   - /rest/v1/, /auth/v1/, /storage/v1/, /functions/v1/ go to microns-ops over the OPS service binding unchanged
//     (OPS.fetch, F7-1): no body buffering, no /api gates, no forward flag; ops writes their log line. One exception
//     (withTurnstileResult): TURNSTILE_RESULT_HEADER of a visitor is removed on every path, and the quote form's RPC
//     gets the result of the security check in it. The Realtime stub (/realtime/v1/) is served here (F7-2).
//   - /__t2/ is a data-plane path only under the T2 runtime guard (isT2DataPath: T2_DATA_ADMIN = '1' and
//     t2SeamsAllowed, §5.5); then it goes to ops. Without the guard the router never takes the data path for it, so
//     /__t2/* continues to the SEO handler and the assets as before Phase 7. (handleDataPlane checks the guard again
//     and answers 404 when it is called for /__t2/ without it.)
//   - A request answered here (the Realtime stub, a refused /__t2/) writes one line
//     `[microns-site] data <surface> <target> <method> <status> <ms>` (G7-8).
//   - Nothing escapes: a missing OPS binding, a throw of OPS.fetch or of the stub answers the surface's 503 of §4.14
//     (never the router's 500 text/plain) and logs one line `[microns-site] data <surface> - - 503 <ms>` (G7-8).

import { DATA_PLANE_PREFIXES, REALTIME_PREFIX, REST_PREFIX, TURNSTILE_RESULT_HEADER } from '../../../shared/src/data/constants';
import { surfaceUnavailable } from '../../../shared/src/data/errors';
import { dataRequestLine, describeDataPath } from '../../../shared/src/data/inprocess';
import { isNewRfqPath } from '../../../shared/src/data/query/parse-request';
import { handleRealtime } from '../../../shared/src/data/realtime-stub';
import { t2SeamsAllowed } from '../../../shared/src/data/t2-bridge';
import { LOG_PREFIX } from '../env';
import { checkTurnstile, TURNSTILE_HEADER } from '../auth/turnstile';
import { readSiteFlags } from '../site-flags';
import type { SiteDataEnv } from './env';

const T2_PREFIX = '/__t2/';

/** The five prefixes of §4.1. '/__t2/' is added only under the T2 runtime guard, by isT2DataPath (§5.5). */
export function isDataPlanePath(pathname: string): boolean {
  return DATA_PLANE_PREFIXES.some((p) => pathname.startsWith(p));
}

/** '/__t2/' under the T2 runtime guard: T2_DATA_ADMIN = '1' and t2SeamsAllowed (loopback host, no production binding). */
export function isT2DataPath(url: URL, env: SiteDataEnv): boolean {
  return url.pathname.startsWith(T2_PREFIX) && env.T2_DATA_ADMIN === '1' && t2SeamsAllowed(env, url);
}

function logLocal(request: Request, pathname: string, status: number, started: number): void {
  const { surface, target } = describeDataPath(pathname);
  console.log(dataRequestLine(LOG_PREFIX, surface, target, request.method.toUpperCase(), status, Date.now() - started));
}

/**
 * The quote form's RPC (roadmap WP 2.1): while quote.turnstile_enforce is on, the Turnstile token of a request is checked
 * here, where the secret is, and the result goes to microns-ops in TURNSTILE_RESULT_HEADER; ops refuses anonymous
 * requests without 'ok'. The header of a visitor is removed from every data-plane request. Any other request, and every
 * request while the flag is off, goes on unchanged.
 */
async function withTurnstileResult(request: Request, env: SiteDataEnv, url: URL): Promise<Request> {
  const enforce = request.method === 'POST' && url.pathname.startsWith(REST_PREFIX) && isNewRfqPath(url.pathname.slice(REST_PREFIX.length))
    && (await readSiteFlags(env, ['quote.turnstile_enforce'])).on('quote.turnstile_enforce');
  if (!enforce && !request.headers.has(TURNSTILE_RESULT_HEADER)) return request;
  const headers = new Headers(request.headers);
  headers.delete(TURNSTILE_RESULT_HEADER);
  if (enforce && headers.has(TURNSTILE_HEADER)) {
    const check = await checkTurnstile(request, env, url, ['quote']);
    headers.set(TURNSTILE_RESULT_HEADER, check.kind === 'ok' ? 'ok' : check.kind === 'config' || check.status === 503 ? 'unavailable' : 'failed');
  }
  return new Request(request, { headers });
}

/** realtime → realtime stub; everything else → env.OPS.fetch(request) (no body buffering, no /api gates, no forward flag). */
export async function handleDataPlane(request: Request, env: SiteDataEnv, ctx: ExecutionContext): Promise<Response> {
  void ctx;
  const started = Date.now();
  let pathname = '/';
  try {
    const url = new URL(request.url);
    pathname = url.pathname;
    if (pathname.startsWith(REALTIME_PREFIX)) {
      const response = handleRealtime(request);
      logLocal(request, pathname, response.status, started);
      return response;
    }
    if (pathname.startsWith(T2_PREFIX) && !isT2DataPath(url, env)) {
      logLocal(request, pathname, 404, started);
      return new Response(null, { status: 404 });
    }
    if (!env.OPS) throw new Error('OPS binding missing');
    return await env.OPS.fetch(await withTurnstileResult(request, env, url));
  } catch {
    console.error(dataRequestLine(LOG_PREFIX, describeDataPath(pathname).surface, '-', '-', 503, Date.now() - started));
    return surfaceUnavailable(pathname);
  }
}
