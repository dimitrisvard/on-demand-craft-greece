// /api/drawing-check in microns-ops (roadmap WP 10.1), reached only from microns-site (workers/site/src/api/drawing-check.ts),
// which checks origin, burst limit, Turnstile, size and kind of the file first and stores it. Rules: src/drawing-check/index.ts.
//
//   action begin  {lang, kind, file_sha256}      200 {token, object} | 409 busy | 429 ip_limit | 503 day_limit, month_cap
//   action read   {token, stored}                200 CheckAnswer | 410 expired | 422 unreadable, encrypted, too_many_pages | 503 unavailable
//   action mail   {token, email, marketing}      200 {ok: true} | 400 | 410 expired | 429 rate_limited | 503 unavailable
//
// Rules
//   - Without call.drawingCheck, with the flag site.drawing_check off or unreadable: 404, as an unknown path. A mail for a check that
//     was made is still sent only while the flag is on.
//   - Every check that cannot be made refuses. No paid call happens before rpc drawing_check_begin has claimed it.
//   - Reading goes on when the visitor leaves, so the run is always closed.

import type { Hono } from 'hono';
import { LANGUAGES } from '../../../../middleware/types';
import { CHECK_KINDS, CHECK_TOKEN_RE, type CheckAnswer, type CheckError, type CheckKind } from '../../../shared/src/business/drawing-check';
import { cleanNdaEmail } from '../../../shared/src/business/nda';
import type { CheckRefusal } from '../../../shared/src/data/rpc/drawing-check';
import { jsonResponse, textResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { readFlag } from '../agents/flags';
import { monthKey, sendCapNotice, sendMonthlyCapNotice } from '../agents/monthly-cap';
import { allowAuth } from '../data-plane/auth/rate-limit';
import { beginCheck, mailCheck, readCheck, type CheckBucket } from '../drawing-check/index';
import { CHECK_FLAG, checkSettings, type CheckSettings } from '../drawing-check/settings';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { makePorts, type Ports } from '../ports/index';

export type DrawingCheckPorts = Pick<Ports, 'db' | 'llm' | 'mailer' | 'clock' | 'telegram'>;

const NO_STORE = { 'Cache-Control': 'no-store' };
const REFUSED: Readonly<Record<CheckRefusal, number>> = { busy: 409, ip_limit: 429, day_limit: 503, month_cap: 503 };
const UNREAD = { expired: 410, unreadable: 422, encrypted: 422, too_many_pages: 422, unavailable: 503 } as const;
const refuse = (status: number, error: CheckError): Response => jsonResponse(status, { error }, NO_STORE);

async function limitNotice(env: OpsEnv, ports: DrawingCheckPorts, reason: 'day_limit' | 'month_cap', s: CheckSettings): Promise<void> {
  const now = ports.clock.now();
  if (reason === 'month_cap') return sendMonthlyCapNotice(env, ports, CHECK_FLAG, s.month_cents, monthKey(now));
  const day = now.toISOString().slice(0, 10);
  return sendCapNotice(env, ports, {
    flag: CHECK_FLAG,
    runKey: `day-limit:${CHECK_FLAG}:${day}`,
    text: `The free drawing check has made its ${s.day} checks for ${day}. Its page offers the quote form until midnight UTC. Unusually many checks can also mean misuse. You can change the number in the dashboard: Approvals, Agent switches.`,
    output: { flag: CHECK_FLAG, day, checks: s.day },
  });
}

export async function handleDrawingCheck(request: Request, env: OpsEnv, call: OpsCall, waitUntil: (p: Promise<unknown>) => void, given?: DrawingCheckPorts): Promise<Response> {
  const notFound = textResponse(404, 'Not Found');
  if (call.endpoint !== 'drawing-check' || !call.drawingCheck?.ipKey || request.method !== 'POST') return notFound;
  try {
    const flag = await readFlag(env, CHECK_FLAG);
    if (!flag.enabled) return notFound;
    const bucket = env.PRIVATE_FILES as CheckBucket | undefined;
    if (!bucket) return refuse(503, 'unavailable');
    const parsed: unknown = await request.json().catch(() => null);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return refuse(400, 'invalid_request');
    const body = parsed as Record<string, unknown>;
    const ports = given ?? makePorts(env);

    if (call.action === 'begin') {
      const { lang, kind, file_sha256: hash } = body;
      if (!(LANGUAGES as readonly unknown[]).includes(lang) || !(CHECK_KINDS as readonly unknown[]).includes(kind) || typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) return refuse(400, 'invalid_request');
      const settings = checkSettings(flag.value);
      const r = await beginCheck(env, ports.db, settings, { ipKey: call.drawingCheck.ipKey, lang: lang as string, kind: kind as CheckKind, fileSha256: hash });
      if (r.ok) return jsonResponse(200, { token: r.token, object: r.object }, NO_STORE);
      if (r.reason === 'day_limit' || r.reason === 'month_cap') waitUntil(limitNotice(env, ports, r.reason, settings));
      return refuse(REFUSED[r.reason], r.reason);
    }

    const { token } = body;
    if (typeof token !== 'string' || !CHECK_TOKEN_RE.test(token)) return refuse(400, 'invalid_request');
    if (call.action === 'read') {
      const work = readCheck(env, ports, bucket, token, body.stored === true);
      waitUntil(work.catch(() => undefined));
      const r = await work;
      return r.ok ? jsonResponse(200, { v: 1, token, result: r.result } satisfies CheckAnswer, NO_STORE) : refuse(UNREAD[r.error], r.error);
    }
    if (call.action === 'mail') {
      const email = cleanNdaEmail(body.email);
      if (!email || typeof body.marketing !== 'boolean') return refuse(400, 'invalid_request');
      // A failing limiter throws and refuses, as for the sign-in links.
      const { AUTH_RATE_LIMIT_EMAIL } = env as { AUTH_RATE_LIMIT_EMAIL?: RateLimit };
      if (!(await allowAuth(AUTH_RATE_LIMIT_EMAIL, 'AUTH_RATE_LIMIT_EMAIL', `drawing-check:${email}`))) return refuse(429, 'rate_limited');
      const sent = await mailCheck(ports, { token, email, marketing: body.marketing, country: call.drawingCheck.country });
      if (sent === 'sent') return jsonResponse(200, { ok: true }, NO_STORE);
      return sent === 'expired' ? refuse(410, 'expired') : sent === 'limited' ? refuse(429, 'rate_limited') : refuse(503, 'unavailable');
    }
    return refuse(400, 'invalid_request');
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'drawing check failed', { error: error instanceof Error ? error.name : 'unknown', requestId: call.requestId }));
    return refuse(503, 'unavailable');
  }
}

export function register(app: Hono<OpsHono>): void {
  app.all('/api/drawing-check', (c) => handleDrawingCheck(c.req.raw, c.env, c.get('call'), (p) => c.executionCtx.waitUntil(p)));
}
