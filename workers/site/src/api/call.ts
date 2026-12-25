// The call button of the website on microns-site (roadmap WP 5.2). What the flag means: shared/src/business/call-button.ts.
//
//   readCallOffer(env)     what a visitor is offered, or null. Off costs one KV read, on costs a second one (agent.voice)
//   callHead(offer)        the head tag <meta name="mh-call"> the React header reads (src/lib/callOffer.ts): the button is
//                          there with the first paint, without a request and without a shift. null = ''
//   withMicrophone(...)    Permissions-Policy of a page that offers a call from the browser
//   handleCall(...)        POST /api/call: the token of one call (workers/ops/src/routes/call.ts), or null = not offered:
//                          the router goes on, so the address answers as any unknown /api path
//
// Rules
//   - Only on the site's own host and on previews; a tenant's domain is another company.
//   - Fail closed: a KV error, a missing or malformed record or a read slower than SITE_FLAGS_TIMEOUT_MS = nothing is
//     offered. That holds for agent.voice too, also while it is off: without its record nobody knows which number is the
//     assistant's, and a person could be promised there. The mirror writes the record of every flag, on or off.
//   - The microphone is refused by the header of every page (preview.ts SECURITY_HEADERS). It is allowed for this site
//     itself only on pages that offer the browser call. The Content-Security-Policy has no rule for scripts or
//     connections, so it needs no change.
//   - The checks of POST /api/call, in this order: method, origin and Sec-Fetch-Site, burst limit per network address,
//     Turnstile (action 'call', always enforced). No body is read, nothing of the visitor goes on but a keyed hash of his
//     network address and the day. No answer carries a CORS grant.
// Refusals: {"error": "method_not_allowed" | "forbidden" | "rate_limited" | "turnstile_failed" | "turnstile_unavailable" |
// "busy" | "visitor_limit" | "unavailable"}.

import { escapeHtml } from '../../../../middleware/inject';
import { CALL_FLAG, CALL_PATH, callOffer, type CallOffer, type FlagState } from '../../../shared/src/business/call-button';
import { isAllowedOrigin } from '../../../shared/src/http/cors';
import { jsonResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../../shared/src/http/rpc';
import { allowlistFor, checkTurnstile } from '../auth/turnstile';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { isPreviewHost, SECURITY_HEADERS, withoutCors } from '../preview';
import { readSiteFlags, SITE_FLAGS_TIMEOUT_MS } from '../site-flags';
import { ipKeyOf, networkOf } from './chat';
import { forwardToVercel } from './forward';

export const TURNSTILE_ACTION = 'call';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** agent.* flags are not page flags (site-flags.ts), and nothing of this one but "is it ready" and its number is used. */
async function readVoice(env: Pick<Env, 'FLAGS'>): Promise<FlagState | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), SITE_FLAGS_TIMEOUT_MS); });
    const raw: unknown = await Promise.race([env.FLAGS.get('agent.voice', { type: 'json', cacheTtl: 60 }), deadline]);
    return isObj(raw) && isObj(raw.value) ? { enabled: raw.enabled === true, value: raw.value } : null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Never throws. */
export async function readCallOffer(env: Pick<Env, 'FLAGS' | 'SITE_ORIGIN' | 'PREVIEW_HOSTNAMES'>, url: URL): Promise<CallOffer | null> {
  try {
    if (url.hostname !== new URL(env.SITE_ORIGIN).hostname && !isPreviewHost(url.hostname, env as Env)) return null;
    const flags = await readSiteFlags(env, [CALL_FLAG]);
    if (!flags.on(CALL_FLAG)) return null;
    const voice = await readVoice(env);
    return voice && callOffer({ enabled: true, value: flags.value(CALL_FLAG) }, voice);
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'call button not shown', { reason: 'flag_read_failed' }));
    return null;
  }
}

export const callHead = (offer: CallOffer | null): string => (offer ? `  <meta name="mh-call" content="${escapeHtml(JSON.stringify(offer))}" />\n` : '');

/** The header of every page, with the microphone allowed for this site itself. */
export const MICROPHONE_POLICY = (SECURITY_HEADERS.find(([name]) => name === 'Permissions-Policy') as readonly [string, string])[1].replace('microphone=()', 'microphone=(self)');

export const withMicrophone = (offer: CallOffer | null): Record<string, string> => (offer?.browser ? { 'Permissions-Policy': MICROPHONE_POLICY } : {});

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
