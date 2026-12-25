// /api/nda (roadmap WP 2.5): the text of the non-disclosure agreement (GET) and its acceptance (POST) for the quote
// form. microns-ops holds the text and does the work (workers/ops/src/routes/nda.ts); this is the door.
//
// Rules
//   - While quote.nda is off, or ops has no approved text, null is returned and the address is answered as before.
//   - An acceptance sends a mail to an address the visitor typed, so it has the protection of the public forms: 5 a
//     minute for one IP address (limit 'form', shared with the contact form; without a limiter it is refused), and the
//     security check while quote.turnstile_enforce is on, as for the quote request itself. ops limits per e-mail address.
//   - A POST must be JSON and must not come from another site, so no other page can make a visitor accept something.
//   - The body has at most NDA_LIMITS.body bytes; nothing over that is kept in memory, also without a Content-Length.
//   - The caller is always ANON: no session, cookie or authorization of the browser goes on.

import { NDA_LIMITS, NDA_PATH, type NdaError } from '../../shared/src/business/nda';
import { describeError } from '../../shared/src/compat/vercel-node';
import { jsonResponse } from '../../shared/src/http/json';
import { formatLogLine } from '../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../shared/src/http/rpc';
import { readBodyCapped } from './api/body';
import { opsHeaders } from './api/ops-client';
import { checkRate } from './auth/rate-limit';
import { checkTurnstile } from './auth/turnstile';
import type { Env } from './env';
import { LOG_PREFIX } from './env';
import { readSiteFlags } from './site-flags';

export { NDA_PATH };
const FUNCTION_PATH = '/nda-public';

const refuse = (status: number, error: NdaError): Response => jsonResponse(status, { error }, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });

function fromOtherSite(request: Request, url: URL): boolean {
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  return (site !== null && site !== 'same-origin') || (origin !== null && origin !== url.origin);
}

export async function handleNda(request: Request, url: URL, env: Env): Promise<Response | null> {
  const post = request.method === 'POST';
  if (!post && request.method !== 'GET') return null;
  const flags = await readSiteFlags(env, ['quote.nda', 'quote.turnstile_enforce']);
  if (!flags.on('quote.nda')) return null;
  const ops = env.OPS as (Fetcher & OpsApiRpc) | undefined;
  if (!ops) return refuse(503, 'unavailable');

  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const rate = await checkRate(env, post ? `form:${ip}` : `nda:${ip}:r`);
  if (rate.kind === 'limited') return refuse(429, 'rate_limited');
  let body: Uint8Array | undefined;
  if (post) {
    if (rate.kind === 'config') return refuse(503, 'unavailable');
    if (fromOtherSite(request, url) || !/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return refuse(400, 'bad_request');
    if (Number(request.headers.get('content-length') ?? '0') > NDA_LIMITS.body) return refuse(400, 'bad_request');
    if (flags.on('quote.turnstile_enforce')) {
      const check = await checkTurnstile(request, env, url, ['quote']);
      if (check.kind !== 'ok') return check.kind === 'config' || check.status === 503 ? refuse(503, 'unavailable') : refuse(403, 'turnstile_failed');
    }
    const read = await readBodyCapped(request, NDA_LIMITS.body);
    if (!read.ok) return refuse(400, 'bad_request');
    body = read.bytes;
  }

  const requestId = crypto.randomUUID();
  const functionUrl = post ? FUNCTION_PATH : `${FUNCTION_PATH}?lang=${encodeURIComponent((url.searchParams.get('lang') ?? '').slice(0, 5))}`;
  const call: OpsCall = { v: 1, requestId, endpoint: 'agent', action: 'nda', functionUrl, principal: { class: 'ANON' } };
  const headers = opsHeaders(request.headers);
  headers.delete('authorization');
  try {
    const res = await ops.handle(new Request(new URL(functionUrl, request.url), { method: request.method, headers, body }), call);
    if (res.status !== 404) return res;
    await res.body?.cancel();
    return post ? refuse(503, 'unavailable') : null;
  } catch (err) {
    console.error(formatLogLine(LOG_PREFIX, 'nda failed', { requestId }), describeError(err));
    return refuse(503, 'unavailable');
  }
}
