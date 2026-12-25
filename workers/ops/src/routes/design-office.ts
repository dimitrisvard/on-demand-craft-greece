// POST /api/design-office in microns-ops (roadmap WP 10.8): an engineering or design office applies on the website. The site
// (workers/site/src/api/design-office.ts) has checked origin, burst limit, Turnstile, size and the honeypot, and sends the
// visitor's keyed address hash in call.chat.
//
//   200 {ok: true}                        stored, or the address was already there: the answer is the same, so nobody learns
//                                         from it who is in our lists
//   422 {error: 'invalid', fields}        fields that are missing or wrong
//   429 {error: 'visitor_limit' | 'day_limit'} | 503 {error: 'unavailable'}
//   404                                   the flag portal.design_office is off: as an unknown path
//
// Rules
//   - No mail goes out: the address is not proved to be the visitor's, and a confirmation would let anybody make us write
//     to strangers. The page says that a person answers.
//   - At most one notice to the owner per day, for the first application of the day, without a word of what was sent.
//   - No text of an application goes to a model, a log line or a message.

import type { Hono } from 'hono';
import { PAGE_LANGS } from '../../../shared/src/business/call-button';
import { checkApplication, DESIGN_OFFICE_BODY_MAX, DESIGN_OFFICE_FLAG, DESIGN_OFFICE_PATH, officeLimits } from '../../../shared/src/business/design-office';
import type { DesignOfficeRefusal } from '../../../shared/src/data/rpc/design-office';
import { jsonResponse, textResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { readFlag } from '../agents/flags';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { notifyVia } from '../notify/index';
import { DIGEST_PATHS } from '../notify/rules';
import { makePorts, type Ports } from '../ports/index';

const NO_STORE = { 'Cache-Control': 'no-store' };
const errorName = (error: unknown): string => (error instanceof Error ? error.name : 'unknown');

export interface DesignOfficeDeps { ports: Pick<Ports, 'db' | 'clock' | 'telegram'> }

async function announce(env: OpsEnv, ports: DesignOfficeDeps['ports'], requestId: string): Promise<void> {
  try {
    await notifyVia(env, ports, {
      type: 'design_office_application',
      content: { text: `A design office has applied on the website. Read it under Design offices: ${new URL(DIGEST_PATHS.design_offices, env.SITE_ORIGIN).href}\nMore applications of today are not announced.` },
    });
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'design office not announced', { error: errorName(error), requestId }));
  }
}

export async function handleDesignOffice(request: Request, env: OpsEnv, call: OpsCall, later: (work: Promise<unknown>) => void, deps?: DesignOfficeDeps): Promise<Response> {
  const notFound = textResponse(404, 'Not Found');
  const refuse = (status: number, body: Record<string, unknown>): Response => jsonResponse(status, body, NO_STORE);
  if (call.endpoint !== 'design-office' || !call.chat?.ipKey || request.method !== 'POST') return notFound;
  try {
    const flag = await readFlag(env, DESIGN_OFFICE_FLAG);
    if (!flag.enabled) return notFound;
    // The site has required the check already; a wiring mistake there must not open the form.
    if (call.chat.verified !== true) return refuse(403, { error: 'verification_required' });
    const text = await request.text();
    if (text.length > DESIGN_OFFICE_BODY_MAX) return refuse(413, { error: 'payload_too_large' });
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // answered as a form without any field
    }
    const checked = checkApplication(body, PAGE_LANGS);
    if (!checked.ok) return refuse(422, { error: 'invalid', fields: checked.fields });
    const { ports } = deps ?? { ports: makePorts(env) };
    const result = await ports.db.rpc<{ ok?: unknown; reason?: DesignOfficeRefusal; first_today?: unknown }>('design_office_apply', {
      p_application: checked.value, p_ip_key: call.chat.ipKey, p_limits: officeLimits(flag.value),
    });
    if (result?.ok !== true) return result?.reason ? refuse(429, { error: result.reason }) : refuse(503, { error: 'unavailable' });
    // After the answer, so that its time does not tell a new address from a known one.
    if (result.first_today === true) later(announce(env, ports, call.requestId));
    return jsonResponse(200, { ok: true }, NO_STORE);
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'design office application failed', { error: errorName(error), requestId: call.requestId }));
    return refuse(503, { error: 'unavailable' });
  }
}

export function register(app: Hono<OpsHono>): void {
  app.all(DESIGN_OFFICE_PATH, (c) => handleDesignOffice(c.req.raw, c.env, c.get('call'), (p) => c.executionCtx.waitUntil(p)));
}
