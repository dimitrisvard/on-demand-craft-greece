// /api/chat on microns-site (roadmap WP 3.2, 3.3): the public side of the website assistant. The route itself is in
// microns-ops (workers/ops/src/routes/chat.ts), where the body fields and the answers are documented.
//
//   chatEnabled(env)       KV flag agent.chat. Off, missing or unreadable: the router goes on as if this file did not
//                          exist, so the address answers as any unknown /api path.
//   handleChat(...)        the checks below, then OpsApi.handle with call.chat
//
// Checks, in this order (all must pass; one that cannot be made refuses):
//   0. GET ?page=<path> (the suggested questions of an article: public text, free of charge) needs only a browser that
//      is on this site, and has its own burst limit (binding API_RATE_LIMIT_BULK, else API_RATE_LIMIT).
//   1. POST with JSON, at most BODY_MAX_BYTES
//   2. Origin is one of the site's own and Sec-Fetch-Site, when sent, is not another site. No answer carries a CORS
//      grant (withoutCors, src/preview.ts), so another website can neither ask nor read.
//   3. burst limit per network address (binding API_RATE_LIMIT_MAIL)
//   4. Turnstile, action 'chat', for a body without a session (the first message). Always enforced: API_GATES_MODE
//      does not apply to a paid address.
// Refusals: {"error": "method_not_allowed" | "forbidden" | "invalid_request" | "payload_too_large" | "rate_limited" |
// "turnstile_failed" | "turnstile_unavailable" | "unavailable"}.
//
// Rules
//   - microns-ops gets no cookie, credential or address of the visitor: only the body, and in call.chat a keyed hash of
//     the network address and the day (IPv6: of the /64 network).
//   - Log lines carry a code and the request id only.

import { isAllowedOrigin } from '../../../shared/src/http/cors';
import { jsonResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../../shared/src/http/rpc';
import { allowlistFor, checkTurnstile } from '../auth/turnstile';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { getFlag } from '../flags';
import { withoutCors } from '../preview';
import { forwardToVercel } from './forward';

export const CHAT_PATH = '/api/chat';
export const CHAT_FLAG = 'agent.chat';
export const TURNSTILE_ACTION = 'chat';
/** 800 characters of 4 bytes, escaped, and the other fields. */
export const BODY_MAX_BYTES = 8_000;

export const chatEnabled = (env: Env): Promise<boolean> => getFlag(env, CHAT_FLAG, false);

/** The address a limit counts for: IPv4 whole, IPv6 its /64 network (one visitor can use all of it). */
export function networkOf(ip: string): string {
  if (!ip.includes(':')) return ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** Keyed hash of address and UTC day: cannot be turned back without the key and changes every day. One label per use. */
export async function ipKeyOf(secret: string, ip: string, day: string, label = 'chat-ip'): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(`${label}:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${day}|${networkOf(ip)}`)));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The body, or null when it is longer than allowed (the rest is not read). */
async function readBody(request: Request): Promise<Uint8Array | null> {
  if (Number(request.headers.get('content-length') ?? 0) > BODY_MAX_BYTES) return null;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BODY_MAX_BYTES) {
      reader.cancel().catch(() => {});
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

/** GET: nothing about the visitor is needed or passed on. */
async function suggestions(url: URL, env: Env, ip: string | null, requestId: string): Promise<Response> {
  const limiter = env.API_RATE_LIMIT_BULK ?? env.API_RATE_LIMIT;
  const refuse = (status: number, error: string): Response => withoutCors(jsonResponse(status, { error }, { 'Cache-Control': 'no-store' }));
  if (!ip || !limiter || !env.OPS) return refuse(503, 'unavailable');
  if (!(await limiter.limit({ key: `chat-questions:${networkOf(ip)}` })).success) return refuse(429, 'rate_limited');
  const inner = new URL(CHAT_PATH, url);
  inner.searchParams.set('page', (url.searchParams.get('page') ?? '').slice(0, 500));
  const call: OpsCall = { v: 1, requestId, endpoint: 'chat', action: 'get', functionUrl: CHAT_PATH, principal: { class: 'ANON' } };
  const answer = await (env.OPS as Fetcher & OpsApiRpc).handle(new Request(inner), call);
  return withoutCors(new Response(answer.body, answer));
}

export async function handleChat(request: Request, env: Env): Promise<Response> {
  const requestId = crypto.randomUUID();
  const refuse = (status: number, error: string, headers: HeadersInit = {}): Response =>
    withoutCors(jsonResponse(status, { error }, { 'Cache-Control': 'no-store', ...headers }));
  const problem = (code: string): void => console.error(formatLogLine(LOG_PREFIX, 'chat refused', { code, requestId }));
  try {
    const url = new URL(request.url);
    if (request.method !== 'POST' && request.method !== 'GET') return refuse(405, 'method_not_allowed', { Allow: 'GET, POST' });
    const origin = request.headers.get('Origin');
    const from = request.headers.get('Sec-Fetch-Site');
    // A browser sends no Origin with a GET to its own site.
    if ((origin === null ? request.method !== 'GET' : !isAllowedOrigin(origin, allowlistFor(url, env))) || (from !== null && from !== 'same-origin' && from !== 'same-site')) return refuse(403, 'forbidden');
    if (request.method === 'GET') {
      const answer = await suggestions(url, env, request.headers.get('CF-Connecting-IP'), requestId);
      return answer.status === 404 ? await forwardToVercel(request, env, null) : answer;
    }
    if (!/^application\/json\s*(?:;|$)/i.test(request.headers.get('Content-Type') ?? '')) return refuse(400, 'invalid_request');

    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip || !env.API_RATE_LIMIT_MAIL || !env.TURNSTILE_SECRET_KEY || !env.OPS) {
      problem('not_configured');
      return refuse(503, 'unavailable');
    }
    const { success } = await env.API_RATE_LIMIT_MAIL.limit({ key: `chat:${networkOf(ip)}` });
    if (!success) return refuse(429, 'rate_limited', { 'Retry-After': '60' });

    const bytes = await readBody(request);
    if (bytes === null) return refuse(413, 'payload_too_large');
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
    } catch {
      return refuse(400, 'invalid_request');
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return refuse(400, 'invalid_request');

    let verified = false;
    const { session } = body as { session?: unknown };
    if (session === undefined || session === null) {
      const check = await checkTurnstile(request, env, url, [TURNSTILE_ACTION]);
      if (check.kind === 'config') {
        problem('not_configured');
        return refuse(503, 'unavailable');
      }
      if (check.kind === 'deny') return refuse(check.status, check.code);
      verified = true;
    }

    const call: OpsCall = {
      v: 1,
      requestId,
      endpoint: 'chat',
      action: 'post',
      functionUrl: CHAT_PATH,
      principal: { class: 'ANON' },
      chat: { ipKey: await ipKeyOf(env.TURNSTILE_SECRET_KEY, ip, new Date().toISOString().slice(0, 10)), verified },
    };
    const inner = new Request(new URL(CHAT_PATH, url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: bytes });
    const answer = await (env.OPS as Fetcher & OpsApiRpc).handle(inner, call);
    // microns-ops already reads the switch as off: the answer of an unknown path. The body stays here.
    if (answer.status === 404) {
      answer.body?.cancel().catch(() => {});
      return await forwardToVercel(request, env, null);
    }
    return withoutCors(new Response(answer.body, answer));
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'chat failed', { error: error instanceof Error ? error.name : 'unknown', requestId }));
    return refuse(503, 'unavailable');
  }
}
