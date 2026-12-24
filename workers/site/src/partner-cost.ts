// The partner cost page (roadmap WP 4.1): /partner/cost/<token>[/file/<n>], rendered by microns-ops over the service
// binding OPS (workers/ops/src/routes/partner-cost.ts). A partner opens it from his mail; there is no login.
//
// Rules
//   - Only a path with the exact shape of a signed token asks ops. ops answers 404 for a signature it did not make, and
//     then this returns null, so every other path under /partner is served as before.
//   - The caller is always ANON: a session or any other header of the browser gives no rights here.
//   - Limits per client address: 30 page views and answers a minute, files 300 (keys 'partner:<ip>', ':r' for files).
//     Without a limiter the page still opens: the token is the protection.
//   - The token is never logged: everything that can fail is inside the try below, because the router's own error line
//     (index.ts) holds the path. And the page is not indexed (X-Robots-Tag from ops; /partner is closed in robots.txt).

import { describeError } from '../../shared/src/compat/vercel-node';
import { textResponse } from '../../shared/src/http/json';
import { formatLogLine } from '../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../shared/src/http/rpc';
import { opsHeaders } from './api/ops-client';
import { checkRate } from './auth/rate-limit';
import type { Env } from './env';
import { LOG_PREFIX } from './env';

const PATH_RE = /^\/partner\/cost\/((?:sample|[0-9a-f]{32})-[A-Za-z0-9_-]{43})(\/file\/\d{1,3})?$/;
export const PARTNER_BODY_MAX_BYTES = 262_144;

/** The body as text, or null when it is longer than allowed (read no further than that). */
async function boundedBody(request: Request): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > PARTNER_BODY_MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

const NO_INDEX = { 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

function refused(status: number, text: string): Response {
  const res = textResponse(status, text);
  for (const [k, v] of Object.entries(NO_INDEX)) res.headers.set(k, v);
  return res;
}

export async function handlePartnerCostPage(request: Request, url: URL, env: Env): Promise<Response | null> {
  const m = PATH_RE.exec(url.pathname);
  const ops = env.OPS as (Fetcher & OpsApiRpc) | undefined;
  if (!m || !ops || !['GET', 'HEAD', 'POST'].includes(request.method)) return null;
  const requestId = crypto.randomUUID();
  try {
    return await answerFrom(ops, m[1], m[2] ?? '', request, url, env, requestId);
  } catch (err) {
    console.error(formatLogLine(LOG_PREFIX, 'partner page failed', { requestId }), describeError(err));
    return refused(500, 'Internal Server Error');
  }
}

async function answerFrom(ops: OpsApiRpc, token: string, file: string, request: Request, url: URL, env: Env, requestId: string): Promise<Response | null> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if ((await checkRate(env, file ? `partner:${ip}:r` : `partner:${ip}`)).kind === 'limited') return refused(429, 'Too many requests. Please try again in a minute.');
  let body: Uint8Array | null = null;
  if (request.method === 'POST') {
    body = await boundedBody(request);
    if (body === null) return refused(413, 'Payload Too Large');
  }
  const functionUrl = `/partner-cost-page/${token}${file}${url.search}`;
  const call: OpsCall = { v: 1, requestId, endpoint: 'agent', action: 'partner-page', functionUrl, principal: { class: 'ANON' } };
  const headers = opsHeaders(request.headers);
  headers.delete('authorization');
  const res = await ops.handle(new Request(new URL(functionUrl, request.url), { method: request.method, headers, body: body as BodyInit | null, redirect: 'manual' }), call);
  if (res.status !== 404) return res;
  await res.body?.cancel();
  return request.method === 'POST' ? refused(404, 'Not Found') : null;
}
