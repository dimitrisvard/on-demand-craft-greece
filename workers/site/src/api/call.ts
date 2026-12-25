// The call button of the website on microns-site (roadmap WP 5.2). What the flag means: shared/src/business/call-button.ts.
//
//   handleCall(...)        POST /api/call: the token of one call (workers/ops/src/routes/call.ts), or null = not offered:
//                          the router goes on, so the address answers as any unknown /api path
// What a page shows (readCallOffer, callHead, withMicrophone) is in ../call-offer.ts.
//
// Rules
//   - The checks of POST /api/call, in this order: method, origin and Sec-Fetch-Site, burst limit per network address,
//     Turnstile (action 'call', always enforced). No body is read, nothing of the visitor goes on but a keyed hash of his
//     network address and the day. No answer carries a CORS grant.
// Refusals: {"error": "method_not_allowed" | "forbidden" | "rate_limited" | "turnstile_failed" | "turnstile_unavailable" |
// "busy" | "visitor_limit" | "unavailable"}.

import { CALL_PATH } from '../../../shared/src/business/call-button';
import { isAllowedOrigin } from '../../../shared/src/http/cors';
import { jsonResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../../shared/src/http/rpc';
import { allowlistFor, checkTurnstile } from '../auth/turnstile';
import { readCallOffer } from '../call-offer';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { withoutCors } from '../preview';
import { ipKeyOf, networkOf } from './chat';
import { forwardToVercel } from './forward';

export const TURNSTILE_ACTION = 'call';

export async function handleCall(request: Request, url: URL, env: Env): Promise<Response | null> {
  if (!(await readCallOffer(env, url))?.browser) return null;
  const requestId = crypto.randomUUID();
  const refuse = (status: number, error: string, headers: HeadersInit = {}): Response => withoutCors(jsonResponse(status, { error }, { 'Cache-Control': 'no-store', ...headers }));
  const problem = (): Response => {
    console.error(formatLogLine(LOG_PREFIX, 'call refused', { code: 'not_configured', requestId }));
    return refuse(503, 'unavailable');
  };
  try {
    if (request.method !== 'POST') return refuse(405, 'method_not_allowed', { Allow: 'POST' });
    const origin = request.headers.get('Origin');
    const from = request.headers.get('Sec-Fetch-Site');
    if (origin === null || !isAllowedOrigin(origin, allowlistFor(url, env)) || (from !== null && from !== 'same-origin')) return refuse(403, 'forbidden');
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip || !env.API_RATE_LIMIT_MAIL || !env.TURNSTILE_SECRET_KEY || !env.OPS) return problem();
    const { success } = await env.API_RATE_LIMIT_MAIL.limit({ key: `call:${networkOf(ip)}` });
    if (!success) return refuse(429, 'rate_limited', { 'Retry-After': '60' });
    const check = await checkTurnstile(request, env, url, [TURNSTILE_ACTION]);
    if (check.kind === 'config') return problem();
    if (check.kind === 'deny') return refuse(check.status, check.code);

    const call: OpsCall = {
      v: 1,
      requestId,
      endpoint: 'call',
      action: 'post',
      functionUrl: CALL_PATH,
      principal: { class: 'ANON' },
      chat: { ipKey: await ipKeyOf(env.TURNSTILE_SECRET_KEY, ip, new Date().toISOString().slice(0, 10), 'call-ip'), verified: true },
    };
    const answer = await (env.OPS as Fetcher & OpsApiRpc).handle(new Request(new URL(CALL_PATH, url), { method: 'POST' }), call);
    // microns-ops already reads the switch as off: the answer of an unknown path.
    if (answer.status === 404) {
      answer.body?.cancel().catch(() => {});
      return await forwardToVercel(request, env, null);
    }
    return withoutCors(new Response(answer.body, answer));
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'call failed', { error: error instanceof Error ? error.name : 'unknown', requestId }));
    return refuse(503, 'unavailable');
  }
}
