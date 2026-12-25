// /api/quote-reason/<token>: the answer links under the closing question of a quote (roadmap WP 2.3). The page and its
// button are built by microns-ops (workers/ops/src/outcomes/page.ts, over the service binding OPS); this Worker only
// limits the requests by address and passes on the path, the method and the browser's language. No session, no body.

import { rateKey } from '../../../shared/src/auth/rate-limit';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { REASON_PATH } from '../../../shared/src/business/quote-outcomes';
import { textResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { checkRate } from '../auth/rate-limit';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';

export async function handleQuoteReason(request: Request, env: Env): Promise<Response> {
  const requestId = crypto.randomUUID();
  const failed = (why: string): Response => {
    console.error(formatLogLine(LOG_PREFIX, 'quote reason failed', { requestId }), why);
    return textResponse(503, 'Service Unavailable');
  };
  const rate = await checkRate(env, rateKey('trk', 'reason', request.headers.get('cf-connecting-ip') ?? 'unknown'));
  if (rate.kind === 'limited') return textResponse(429, 'Too Many Requests');
  if (rate.kind === 'config' || !env.OPS) return failed('not configured');
  const { pathname } = new URL(request.url);
  const language = request.headers.get('accept-language');
  const inner = new Request(new URL(pathname, request.url), { method: request.method, headers: language ? { 'accept-language': language } : {} });
  // the token is left out of `call`: its fields are logged
  const call: OpsCall = { v: 1, requestId, endpoint: 'agent', action: 'quote-reason', functionUrl: REASON_PATH, principal: { class: 'ANON' } };
  try {
    return await env.OPS.handle(inner, call);
  } catch (err) {
    return failed(describeError(err));
  }
}
