// /quote/shared (flag portal.quote_share, roadmap WP 9.4): the page of a quote shared with a colleague, built by microns-ops
// (workers/ops/src/quote-share/page.ts) over the service binding OPS. This Worker is the door.
//
// Rules
//   - While the flag is off the address answers the English 404 page, as any address nobody serves, for every method.
//   - The token is in the body of the POST that the page's own script sends (never in an address), so nothing here or at
//     Cloudflare logs it. A POST from another site is refused, and more than BODY_MAX bytes are not read.
//   - 30 a minute for one IP address, page views and reads apart; without a limiter nothing is served.
//   - The caller is always ANON: no cookie, session, address or other header of the browser goes on, only the language.

import { rateKey } from '../../shared/src/auth/rate-limit';
import { QUOTE_SHARE_FLAG, QUOTE_SHARE_HEADER, QUOTE_SHARE_PATH } from '../../shared/src/business/quote-share';
import { describeError } from '../../shared/src/compat/vercel-node';
import { textResponse } from '../../shared/src/http/json';
import { formatLogLine } from '../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../shared/src/http/rpc';
import { readBodyCapped } from './api/body';
import { checkRate } from './auth/rate-limit';
import type { Env } from './env';
import { LOG_PREFIX } from './env';
import { ownSite } from './own-site';
import { fetchShell, notFoundResponse } from './seo/not-found';
import { readSiteFlags } from './site-flags';

export { QUOTE_SHARE_PATH };
const BODY_MAX = 100;

function refused(status: number, text: string): Response {
  const res = textResponse(status, text);
  for (const [k, v] of Object.entries({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })) res.headers.set(k, v);
  return res;
}

async function notFound(url: URL, env: Env): Promise<Response> {
  const shell = await fetchShell(env, url);
  return shell ? notFoundResponse(shell, 'en', ownSite(env, url)) : refused(404, 'Not Found');
}

export async function handleQuoteShare(request: Request, url: URL, env: Env): Promise<Response> {
  if (!(await readSiteFlags(env, [QUOTE_SHARE_FLAG])).on(QUOTE_SHARE_FLAG)) return notFound(url, env);
  const post = request.method === 'POST';
  if (!post && request.method !== 'GET' && request.method !== 'HEAD') return refused(405, 'Method Not Allowed');
  const requestId = crypto.randomUUID();
  const failed = (why: string): Response => {
    console.error(formatLogLine(LOG_PREFIX, 'shared quote failed', { requestId }), why);
    return refused(503, 'Service Unavailable');
  };
  const ops = env.OPS as (Fetcher & OpsApiRpc) | undefined;
  const rate = await checkRate(env, rateKey('trk', post ? 'share-read' : 'share', request.headers.get('cf-connecting-ip') ?? 'unknown'));
  if (rate.kind === 'limited') return refused(429, 'Too Many Requests');
  if (rate.kind === 'config' || !ops) return failed('not configured');
  let body: Uint8Array | undefined;
  if (post) {
    const site = request.headers.get('sec-fetch-site');
    const origin = request.headers.get('origin');
    if ((site !== null && site !== 'same-origin') || (origin !== null && origin !== url.origin)) return refused(400, 'Bad Request');
    const read = await readBodyCapped(request, BODY_MAX);
    if (!read.ok) return refused(400, 'Bad Request');
    body = read.bytes;
  }
  const functionUrl = `${QUOTE_SHARE_PATH}?lang=${encodeURIComponent((url.searchParams.get('lang') ?? '').slice(0, 5))}`;
  const call: OpsCall = { v: 1, requestId, endpoint: 'agent', action: 'quote-share', functionUrl, principal: { class: 'ANON' } };
  try {
    const res = await ops.handle(new Request(new URL(functionUrl, request.url), { method: request.method, headers: post ? { 'Content-Type': 'text/plain' } : {}, body }), call);
    if (res.status !== 404 || res.headers.has(QUOTE_SHARE_HEADER)) return res;
    // ops has the flag off: the two reads of the mirror can differ for a minute.
    await res.body?.cancel();
    return await notFound(url, env);
  } catch (err) {
    return failed(describeError(err));
  }
}
