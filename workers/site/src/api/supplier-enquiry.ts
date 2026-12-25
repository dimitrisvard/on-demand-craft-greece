// POST /api/supplier-enquiry on microns-site (roadmap WP 9.5): the public side of the supplier enquiry form. Fields and
// their checks: shared/src/business/supplier-enquiry.ts; limits, storage and the message to the owner are in microns-ops
// (workers/ops/src/routes/supplier-enquiry.ts).
//
//   handleSupplierEnquiry(...)   null while the form is not offered (flag site.supplier_form off, missing or unreadable, or
//                                another company's domain): the router goes on, so the address answers as any unknown /api path
//
// Checks, in this order: method, origin and Sec-Fetch-Site, burst limit per network address, Turnstile (always enforced),
// size, honeypot, fields; then microns-ops counts per visitor and per day.
//
// Rules
//   - The answer to a stored enquiry, to one from an address that is already known and to a filled honeypot is the same.
//   - microns-ops gets no cookie, credential or address of the visitor, only a keyed hash of his network and the day.
//   - Log lines carry a code and the request id only.
// Refusals: {"error": "method_not_allowed" | "forbidden" | "rate_limited" | "turnstile_failed" | "turnstile_unavailable" |
// "payload_too_large" | "invalid" (with "fields") | "visitor_limit" | "day_limit" | "unavailable"}.

import { checkEnquiry, SUPPLIER_ACTION, SUPPLIER_BODY_MAX, SUPPLIER_FLAG, SUPPLIER_PATH, SUPPLIER_TRAP } from '../../../shared/src/business/supplier-enquiry';
import { isAllowedOrigin } from '../../../shared/src/http/cors';
import { jsonResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../../shared/src/http/rpc';
import { LANGUAGES } from '../../../../middleware/types';
import { allowlistFor, checkTurnstile } from '../auth/turnstile';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { withoutCors } from '../preview';
import { readSiteFlags } from '../site-flags';
import { supplierFormOn } from '../supplier-form';
import { readBodyCapped } from './body';
import { ipKeyOf, networkOf } from './chat';
import { forwardToVercel } from './forward';

export async function handleSupplierEnquiry(request: Request, url: URL, env: Env): Promise<Response | null> {
  if (!supplierFormOn((await readSiteFlags(env, [SUPPLIER_FLAG])).on(SUPPLIER_FLAG), env, url)) return null;
  const requestId = crypto.randomUUID();
  const answer = (status: number, body: unknown, headers: HeadersInit = {}): Response => withoutCors(jsonResponse(status, body, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers }));
  const refuse = (status: number, error: string, headers: HeadersInit = {}): Response => answer(status, { error }, headers);
  const problem = (): Response => {
    console.error(formatLogLine(LOG_PREFIX, 'supplier enquiry refused', { code: 'not_configured', requestId }));
    return refuse(503, 'unavailable');
  };
  try {
    if (request.method !== 'POST') return refuse(405, 'method_not_allowed', { Allow: 'POST' });
    const origin = request.headers.get('Origin');
    const from = request.headers.get('Sec-Fetch-Site');
    if (origin === null || !isAllowedOrigin(origin, allowlistFor(url, env)) || (from !== null && from !== 'same-origin')) return refuse(403, 'forbidden');
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip || !env.API_RATE_LIMIT_MAIL || !env.TURNSTILE_SECRET_KEY || !env.OPS) return problem();
    const { success } = await env.API_RATE_LIMIT_MAIL.limit({ key: `supplier:${networkOf(ip)}` });
    if (!success) return refuse(429, 'rate_limited', { 'Retry-After': '60' });
    const check = await checkTurnstile(request, env, url, [SUPPLIER_ACTION]);
    if (check.kind === 'config') return problem();
    if (check.kind === 'deny') return refuse(check.status, check.code);

    const read = await readBodyCapped(request, SUPPLIER_BODY_MAX);
    if (!read.ok) return refuse(413, 'payload_too_large');
    let body: Record<string, unknown> | null = null;
    try {
      body = JSON.parse(new TextDecoder().decode(read.bytes)) as Record<string, unknown> | null;
    } catch {
      // answered as a form without any field
    }
    const checked = checkEnquiry(body, LANGUAGES);
    if (!checked.ok) return answer(422, { error: 'invalid', fields: checked.fields });
    const trap = body?.[SUPPLIER_TRAP];
    if (trap !== undefined && trap !== '') return answer(200, { ok: true });

    const call: OpsCall = {
      v: 1,
      requestId,
      endpoint: 'supplier-enquiry',
      action: 'post',
      functionUrl: SUPPLIER_PATH,
      principal: { class: 'ANON' },
      chat: { ipKey: await ipKeyOf(env.TURNSTILE_SECRET_KEY, ip, new Date().toISOString().slice(0, 10), 'supplier-ip'), verified: true },
    };
    const inner = new Request(new URL(SUPPLIER_PATH, url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(checked.value) });
    const result = await (env.OPS as Fetcher & OpsApiRpc).handle(inner, call);
    // microns-ops already reads the switch as off: the answer of an unknown path. The body is used up and not needed there.
    if (result.status === 404) {
      result.body?.cancel().catch(() => {});
      return await forwardToVercel(new Request(url, { method: 'POST', headers: request.headers }), env, null);
    }
    return withoutCors(new Response(result.body, result));
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'supplier enquiry failed', { error: error instanceof Error ? error.name : 'unknown', requestId }));
    return refuse(503, 'unavailable');
  }
}
