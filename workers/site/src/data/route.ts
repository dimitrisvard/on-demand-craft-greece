// Router step 3b of microns-site: the data-plane prefixes on every host (PHASE7_SPEC.md §4.14, D7-3).
//
// Rules
//   - /rest/v1/, /auth/v1/, /storage/v1/, /functions/v1/ go to microns-ops over the OPS service binding unchanged
//     (OPS.fetch, F7-1): no body buffering, no /api gates, no forward flag. The Realtime stub (/realtime/v1/) is
//     served here (F7-2). /__t2/ goes to ops only under the T2 runtime guard (T2_DATA_ADMIN = '1' and
//     t2SeamsAllowed, §5.5); otherwise it answers 404.
//   - Nothing escapes: a missing OPS binding, a throw of OPS.fetch or of the stub answers the surface's 503 of §4.14
//     (never the router's 500 text/plain) and logs one line `[microns-site] data <surface> - - 503 <ms>` (G7-8).

import { DATA_PLANE_PREFIXES, REALTIME_PREFIX } from '../../../shared/src/data/constants';
import { surfaceUnavailable } from '../../../shared/src/data/errors';
import { handleRealtime } from '../../../shared/src/data/realtime-stub';
import { t2SeamsAllowed } from '../../../shared/src/data/t2-bridge';
import { LOG_PREFIX } from '../env';
import type { SiteDataEnv } from './env';

const T2_PREFIX = '/__t2/';

/** The five prefixes of §4.1 (+ '/__t2/' only under the T2 runtime guard, §5.5). */
export function isDataPlanePath(pathname: string): boolean {
  return DATA_PLANE_PREFIXES.some((p) => pathname.startsWith(p)) || pathname.startsWith(T2_PREFIX);
}

function surfaceOf(pathname: string): string {
  const match = /^\/(rest|auth|storage|functions|realtime)\/v1\//.exec(pathname);
  return match ? match[1] : 't2';
}

/** realtime → realtime stub; everything else → env.OPS.fetch(request) (no body buffering, no /api gates, no forward flag). */
export async function handleDataPlane(request: Request, env: SiteDataEnv, ctx: ExecutionContext): Promise<Response> {
  void ctx;
  const started = Date.now();
  let pathname = '/';
  try {
    const url = new URL(request.url);
    pathname = url.pathname;
    if (pathname.startsWith(REALTIME_PREFIX)) return handleRealtime(request);
    if (pathname.startsWith(T2_PREFIX) && !(env.T2_DATA_ADMIN === '1' && t2SeamsAllowed(env, url))) return new Response(null, { status: 404 });
    if (!env.OPS) throw new Error('OPS binding missing');
    return await env.OPS.fetch(request);
  } catch {
    console.error(`${LOG_PREFIX} data ${surfaceOf(pathname)} - - 503 ${Math.max(0, Date.now() - started)}`);
    return surfaceUnavailable(pathname);
  }
}
