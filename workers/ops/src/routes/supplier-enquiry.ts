// POST /api/supplier-enquiry in microns-ops (roadmap WP 9.5). The site (workers/site/src/api/supplier-enquiry.ts) has
// checked origin, burst limit, Turnstile, size and the honeypot, and sends the visitor's keyed address hash in call.chat.
//
//   200 {ok: true}                        stored, or the company was already there: the answer is the same, so nobody
//                                         learns from it who is in our lists
//   422 {error: 'invalid', fields}        fields that are missing or wrong
//   429 {error: 'visitor_limit' | 'day_limit'} | 503 {error: 'unavailable'}
//   404                                   the flag site.supplier_form is off: as an unknown path
//
// Rules
//   - No mail goes out: the address is not proved to be the visitor's, and a confirmation would let anybody make us write
//     to strangers. The page says that a person answers.
//   - At most one message to the owner per day, for the first enquiry of the day, without a word of what was sent. A
//     message that fails changes nothing for the visitor; the weekly report counts what waits.
//   - No text of an enquiry goes to a model, a log line or a message.

import type { Hono } from 'hono';
import { checkEnquiry, SUPPLIER_BODY_MAX, SUPPLIER_COUNTRIES, SUPPLIER_FLAG, SUPPLIER_PATH, supplierLimits } from '../../../shared/src/business/supplier-enquiry';
import { PAGE_LANGS } from '../../../shared/src/business/call-button';
import type { SupplierRefusal } from '../../../shared/src/data/rpc/supplier-enquiry';
import { jsonResponse, textResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { readFlag } from '../agents/flags';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { notifyVia } from '../notify/index';
import { DIGEST_PATHS } from '../notify/rules';
import { makePorts, type Ports } from '../ports/index';

const NO_STORE = { 'Cache-Control': 'no-store' };

export interface SupplierDeps { ports: Pick<Ports, 'db' | 'clock' | 'telegram'> }

async function announce(env: OpsEnv, ports: SupplierDeps['ports'], requestId: string): Promise<void> {
  try {
    await notifyVia(env, ports, {
      type: 'supplier_enquiry',
      content: { text: `A company has introduced itself as a supplier on the website. Read it under Suppliers, "Enquiries from the website": ${new URL(DIGEST_PATHS.suppliers, env.SITE_ORIGIN).href}\nMore enquiries of today are not announced.` },
    });
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'supplier enquiry not announced', { error: error instanceof Error ? error.name : 'unknown', requestId }));
  }
}

export async function handleSupplierEnquiry(request: Request, env: OpsEnv, call: OpsCall, later: (work: Promise<unknown>) => void, deps?: SupplierDeps): Promise<Response> {
  const notFound = textResponse(404, 'Not Found');
  const refuse = (status: number, body: Record<string, unknown>): Response => jsonResponse(status, body, NO_STORE);
  if (call.endpoint !== 'supplier-enquiry' || !call.chat?.ipKey || request.method !== 'POST') return notFound;
  try {
    const flag = await readFlag(env, SUPPLIER_FLAG);
    if (!flag.enabled) return notFound;
    // The site has required the check already; a wiring mistake there must not open the form.
    if (call.chat.verified !== true) return refuse(403, { error: 'verification_required' });
    const text = await request.text();
    if (text.length > SUPPLIER_BODY_MAX) return refuse(413, { error: 'payload_too_large' });
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // answered as a form without any field
    }
    const checked = checkEnquiry(body, PAGE_LANGS);
    if (!checked.ok) return refuse(422, { error: 'invalid', fields: checked.fields });
    const { ports } = deps ?? { ports: makePorts(env) };
    const result = await ports.db.rpc<{ ok?: unknown; reason?: SupplierRefusal; first_today?: unknown }>('supplier_apply', {
      p_enquiry: { ...checked.value, country_name: SUPPLIER_COUNTRIES[checked.value.country] }, p_ip_key: call.chat.ipKey, p_limits: supplierLimits(flag.value),
    });
    if (result?.ok !== true) return result?.reason ? refuse(429, { error: result.reason }) : refuse(503, { error: 'unavailable' });
    // After the answer, so that its time does not tell a new company from a known one.
    if (result.first_today === true) later(announce(env, ports, call.requestId));
    return jsonResponse(200, { ok: true }, NO_STORE);
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'supplier enquiry failed', { error: error instanceof Error ? error.name : 'unknown', requestId: call.requestId }));
    return refuse(503, { error: 'unavailable' });
  }
}

export function register(app: Hono<OpsHono>): void {
  app.all(SUPPLIER_PATH, (c) => handleSupplierEnquiry(c.req.raw, c.env, c.get('call'), (p) => c.executionCtx.waitUntil(p)));
}
