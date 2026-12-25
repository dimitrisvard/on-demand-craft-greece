// POST /api/design-office on microns-site (roadmap WP 10.8): the public side of the application form for design offices. Fields and
// their checks: shared/src/business/design-office.ts; limits, storage and the message to the owner are in microns-ops
// (workers/ops/src/routes/design-office.ts).
//
//   handleDesignOffice(...)   null while the form is not offered (flag portal.design_office off, missing or unreadable, or
//                                another company's domain): the router goes on, so the address answers as any unknown /api path
//
// Checks, in this order: method, origin and Sec-Fetch-Site, burst limit per network address, Turnstile (always enforced),
// size, honeypot, fields; then microns-ops counts per visitor and per day.
//
// Rules
//   - The answer to a stored application, to one with an address that is already known and to a filled honeypot is the same.
//   - microns-ops gets no cookie, credential or address of the visitor, only a keyed hash of his network and the day.
//   - Log lines carry a code and the request id only.
// Refusals: {"error": "method_not_allowed" | "forbidden" | "rate_limited" | "turnstile_failed" | "turnstile_unavailable" |
// "payload_too_large" | "invalid" (with "fields") | "visitor_limit" | "day_limit" | "unavailable"}.

import { checkApplication, DESIGN_OFFICE_ACTION, DESIGN_OFFICE_BODY_MAX, DESIGN_OFFICE_FLAG, DESIGN_OFFICE_PATH, OFFICE_TRAP } from '../../../shared/src/business/design-office';
import { isAllowedOrigin } from '../../../shared/src/http/cors';
import { jsonResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../../shared/src/http/rpc';
import { LANGUAGES } from '../../../../middleware/types';
import { allowlistFor, checkTurnstile } from '../auth/turnstile';
import { ownSite } from '../design-office';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { withoutCors } from '../preview';
import { readSiteFlags } from '../site-flags';
import { readBodyCapped } from './body';
import { ipKeyOf, networkOf } from './chat';
import { forwardToVercel } from './forward';

export async function handleDesignOffice(request: Request, url: URL, env: Env): Promise<Response | null> {
  if (!ownSite(env, url) || !(await readSiteFlags(env, [DESIGN_OFFICE_FLAG])).on(DESIGN_OFFICE_FLAG)) return null;
  const requestId = crypto.randomUUID();
  const answer = (status: number, body: unknown, headers: HeadersInit = {}): Response => withoutCors(jsonResponse(status, body, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers }));
  const refuse = (status: number, error: string, headers: HeadersInit = {}): Response => answer(status, { error }, headers);
  const problem = (): Response => {
    console.error(formatLogLine(LOG_PREFIX, 'design office application refused', { code: 'not_configured', requestId }));
    return refuse(503, 'unavailable');
  };
  try {
    if (request.method !== 'POST') return refuse(405, 'method_not_allowed', { Allow: 'POST' });
    const origin = request.headers.get('Origin');
    const from = request.headers.get('Sec-Fetch-Site');
    if (origin === null || !isAllowedOrigin(origin, allowlistFor(url, env)) || (from !== null && from !== 'same-origin')) return refuse(403, 'forbidden');
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip || !env.API_RATE_LIMIT_MAIL || !env.TURNSTILE_SECRET_KEY || !env.OPS) return problem();
    const { success } = await env.API_RATE_LIMIT_MAIL.limit({ key: `design-office:${networkOf(ip)}` });
    if (!success) return refuse(429, 'rate_limited', { 'Retry-After': '60' });
    const check = await checkTurnstile(request, env, url, [DESIGN_OFFICE_ACTION]);
    if (check.kind === 'config') return problem();
    if (check.kind === 'deny') return refuse(check.status, check.code);

    const read = await readBodyCapped(request, DESIGN_OFFICE_BODY_MAX);
    if (!read.ok) return refuse(413, 'payload_too_large');
    let body: Record<string, unknown> | null = null;
    try {
      body = JSON.parse(new TextDecoder().decode(read.bytes)) as Record<string, unknown> | null;
    } catch {
      // answered as a form without any field
    }
    const checked = checkApplication(body, LANGUAGES);
    if (!checked.ok) return answer(422, { error: 'invalid', fields: checked.fields });
    const trap = body?.[OFFICE_TRAP];
    if (trap !== undefined && trap !== '') return answer(200, { ok: true });

    const call: OpsCall = {
      v: 1,
      requestId,
      endpoint: 'design-office',
      action: 'post',
      functionUrl: DESIGN_OFFICE_PATH,
      principal: { class: 'ANON' },
      chat: { ipKey: await ipKeyOf(env.TURNSTILE_SECRET_KEY, ip, new Date().toISOString().slice(0, 10), 'design-office-ip'), verified: true },
    };
    const inner = new Request(new URL(DESIGN_OFFICE_PATH, url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(checked.value) });
    const result = await (env.OPS as Fetcher & OpsApiRpc).handle(inner, call);
    // microns-ops already reads the switch as off: the answer of an unknown path. The body is used up and not needed there.
    if (result.status === 404) {
      result.body?.cancel().catch(() => {});
      return await forwardToVercel(new Request(url, { method: 'POST', headers: request.headers }), env, null);
    }
    if (result.ok) {
      // The same response as for the hidden field, headers included.
      result.body?.cancel().catch(() => {});
      return answer(200, { ok: true });
    }
    return withoutCors(new Response(result.body, result));
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'design office application failed', { error: error instanceof Error ? error.name : 'unknown', requestId }));
    return refuse(503, 'unavailable');
  }
}
