// /api/drawing-check and /api/drawing-check/mail on microns-site (roadmap WP 10.1): the public side of the free drawing
// check. Bodies and answers: shared/src/business/drawing-check.ts; limits, reading, result and mail are in microns-ops
// (workers/ops/src/routes/drawing-check.ts).
//
//   drawingCheckEnabled(env)   flag site.drawing_check. Off, missing or unreadable: the router goes on as if this file
//                              did not exist, so the address answers as any unknown /api path and nothing is stored.
//   handleDrawingCheck(...)    the checks below, then the file goes to the private bucket and microns-ops reads it
//
// Checks, in this order (all must pass; one that cannot be made refuses):
//   1. POST; Origin is one of the site's own and Sec-Fetch-Site, when sent, is not another site
//   2. burst limit per network address (binding API_RATE_LIMIT_MAIL)
//   3. Turnstile, action TURNSTILE_ACTION, on every request. Always enforced: quote.turnstile_enforce and
//      API_GATES_MODE do not apply to an address that costs money.
//   4. the size, declared and real; the kind by the bytes, never by name or header; the pixels of a picture
//   5. in microns-ops: one check at a time per file, checks per address and day, checks per day, monthly cap
// Only then is the file stored, under the random name microns-ops chose, and read. The pages of a PDF are counted there
// before the model is called.
//
// Rules
//   - microns-ops gets no cookie, credential or address of the visitor: only a keyed hash of the network and the day,
//     and for the consent row of the news box the country.
//   - The name the visitor gave the file is not taken over anywhere. Log lines carry a code and the request id only.

import { CHECK_KINDS, CHECK_MAX_BYTES, type CheckError, type CheckKind, type CheckMailBody } from '../../../shared/src/business/drawing-check';
import { isAllowedOrigin } from '../../../shared/src/http/cors';
import { jsonResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../../shared/src/http/rpc';
import { sha256Hex } from '../../../shared/src/sha256';
import { cleanPicture, kindOfContent } from '../../../shared/src/storage/pictures';
import { LANGUAGES } from '../../../../middleware/types';
import { allowlistFor, checkTurnstile } from '../auth/turnstile';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { withoutCors } from '../preview';
import { readSiteFlags } from '../site-flags';
import { readBodyCapped } from './body';
import { ipKeyOf, networkOf } from './chat';
import { storeChecked } from './checked-upload';
import { forwardToVercel } from './forward';
import { readBody, takeMemory } from './picture-memory';

export const DRAWING_CHECK_PATH = '/api/drawing-check';
export const DRAWING_CHECK_MAIL_PATH = '/api/drawing-check/mail';
export const TURNSTILE_ACTION = 'drawing_check';
const MAIL_BODY_MAX = 2_000;
/** Longest side of a picture the reading service takes. */
export const MAX_SIDE_PIXELS = 8_000;

export const isDrawingCheckPath = (path: string): boolean => path === DRAWING_CHECK_PATH || path === DRAWING_CHECK_MAIL_PATH;
export const drawingCheckEnabled = async (env: Pick<Env, 'FLAGS'>): Promise<boolean> => (await readSiteFlags(env, ['site.drawing_check'])).on('site.drawing_check');

const refuse = (status: number, error: CheckError, headers: HeadersInit = {}): Response =>
  withoutCors(jsonResponse(status, { error }, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers }));

export async function handleDrawingCheck(request: Request, env: Env): Promise<Response> {
  const requestId = crypto.randomUUID();
  const problem = (code: string): void => console.error(formatLogLine(LOG_PREFIX, 'drawing check refused', { code, requestId }));
  try {
    const url = new URL(request.url);
    if (request.method !== 'POST') return refuse(405, 'method_not_allowed', { Allow: 'POST' });
    const origin = request.headers.get('Origin');
    const from = request.headers.get('Sec-Fetch-Site');
    if (origin === null || !isAllowedOrigin(origin, allowlistFor(url, env)) || (from !== null && from !== 'same-origin' && from !== 'same-site')) return refuse(403, 'forbidden');

    const ip = request.headers.get('CF-Connecting-IP');
    const bucket = env.PRIVATE_FILES;
    if (!ip || !env.API_RATE_LIMIT_MAIL || !env.TURNSTILE_SECRET_KEY || !env.OPS || !bucket) {
      problem('not_configured');
      return refuse(503, 'unavailable');
    }
    const { success } = await env.API_RATE_LIMIT_MAIL.limit({ key: `drawing-check:${networkOf(ip)}` });
    if (!success) return refuse(429, 'rate_limited', { 'Retry-After': '60' });
    const check = await checkTurnstile(request, env, url, [TURNSTILE_ACTION]);
    if (check.kind === 'config') {
      problem('not_configured');
      return refuse(503, 'unavailable');
    }
    if (check.kind === 'deny') return refuse(check.status, check.code);

    const country = request.headers.get('CF-IPCountry');
    const drawingCheck = {
      ipKey: await ipKeyOf(env.TURNSTILE_SECRET_KEY, ip, new Date().toISOString().slice(0, 10)),
      country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    };
    const ops = (action: 'begin' | 'read' | 'mail', body: unknown): Promise<Response> => {
      const call: OpsCall = { v: 1, requestId, endpoint: 'drawing-check', action, functionUrl: DRAWING_CHECK_PATH, principal: { class: 'ANON' }, drawingCheck };
      const inner = new Request(new URL(DRAWING_CHECK_PATH, url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return (env.OPS as Fetcher & OpsApiRpc).handle(inner, call);
    };
    /** The answer of microns-ops for the visitor. 404: it already reads the switch as off, so the answer of an unknown path. */
    const pass = async (answer: Response): Promise<Response> => {
      if (answer.status !== 404) return withoutCors(new Response(answer.body, answer));
      answer.body?.cancel().catch(() => {});
      return forwardToVercel(new Request(url, { method: 'POST', headers: request.headers }), env, null);
    };

    if (url.pathname === DRAWING_CHECK_MAIL_PATH) {
      const read = await readBodyCapped(request, MAIL_BODY_MAX);
      if (!read.ok) return refuse(413, 'payload_too_large');
      let body: Partial<CheckMailBody> | null;
      try {
        body = JSON.parse(new TextDecoder().decode(read.bytes)) as Partial<CheckMailBody> | null;
      } catch {
        return refuse(400, 'invalid_request');
      }
      return await pass(await ops('mail', { token: body?.token, email: body?.email, marketing: body?.marketing }));
    }

    const lang = url.searchParams.get('lang');
    const size = Number(request.headers.get('content-length') ?? NaN);
    if (!(LANGUAGES as readonly unknown[]).includes(lang) || !request.body || !Number.isInteger(size) || size <= 0) return refuse(400, 'invalid_request');
    if (size > CHECK_MAX_BYTES) return refuse(413, 'payload_too_large');
    const release = await takeMemory(size);
    if (!release) return refuse(503, 'unavailable');
    let token: string;
    try {
      const bytes = await readBody(request.body, size);
      if (!bytes) return refuse(400, 'invalid_request');
      const kind = kindOfContent(bytes);
      if (!(CHECK_KINDS as readonly unknown[]).includes(kind)) return refuse(415, 'content_not_accepted');
      const hash = await sha256Hex(bytes);
      if (kind !== 'pdf') {
        const picture = cleanPicture(bytes);
        if (!picture.ok || Math.max(picture.width, picture.height) > MAX_SIDE_PIXELS) return refuse(422, 'unreadable');
      }
      const begun = await ops('begin', { lang, kind: kind as CheckKind, file_sha256: hash });
      if (begun.status !== 200) return await pass(begun);
      const claim = (await begun.json()) as { token: string; object: string };
      token = claim.token;
      const stored = await storeChecked(bucket, { key: claim.object, bytes, accept: CHECK_KINDS }).catch(() => null);
      if (!stored?.ok) {
        problem('not_stored');
        // Gives the claim back; the visitor gets the refusal of this answer.
        return await pass(await ops('read', { token, stored: false }));
      }
    } finally {
      release();
    }
    return await pass(await ops('read', { token, stored: true }));
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'drawing check failed', { error: error instanceof Error ? error.name : 'unknown', requestId }));
    return refuse(503, 'unavailable');
  }
}
