// POST /api/call in microns-ops (roadmap WP 5.2): the token for a call from the browser to the telephone assistant. The
// site (workers/site/src/api/call.ts) has checked origin, burst limit and Turnstile and sends the result in call.chat.
//
//   200 {token}
//   404 the flag site.call_button is off, or offers no call from the browser: as an unknown path
//   409 busy (this visitor is in a call) | 429 visitor_limit | 503 unavailable
//
// Rules
//   - Every check that cannot be made refuses. The assistant must be on, with its number and approved opening sentence, its
//     account and the access for browser calls stored.
//   - The monthly AI cap of agent.voice: reached = no token. Callers with a telephone still reach the assistant, which then
//     only takes quote requests; a call from the browser would only cost.
//   - A token is given out only after rpc phone_web_grant has counted it. It is never logged.

import type { Hono } from 'hono';
import { browserCallsOn, CALL_FLAG, CALL_PATH } from '../../../shared/src/business/call-button';
import type { WebRefusal } from '../../../shared/src/data/rpc/phone-web';
import { jsonResponse, textResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { readFlag } from '../agents/flags';
import { monthlyCapReached } from '../agents/monthly-cap';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { VOICE_FLAG, voiceAccount, voiceSettings } from '../phone/number';
import { browserToken, newIdentity, tokenSeconds, webAccount, webLimits } from '../phone/web-call';
import { makePorts, type Ports } from '../ports/index';

const NO_STORE = { 'Cache-Control': 'no-store' };
const STATUS: Readonly<Record<WebRefusal, [number, string]>> = { busy: [409, 'busy'], visitor_limit: [429, 'visitor_limit'], hour_limit: [503, 'unavailable'], day_limit: [503, 'unavailable'] };

export interface CallDeps { ports: Pick<Ports, 'db' | 'clock' | 'telegram'> }

export async function handleCall(request: Request, env: OpsEnv, call: OpsCall, deps?: CallDeps): Promise<Response> {
  const notFound = textResponse(404, 'Not Found');
  const refuse = (status: number, error: string): Response => jsonResponse(status, { error }, NO_STORE);
  if (call.endpoint !== 'call' || !call.chat?.ipKey || request.method !== 'POST') return notFound;
  try {
    const button = await readFlag(env, CALL_FLAG);
    if (!browserCallsOn(button)) return notFound;
    // The site has required the check already; a wiring mistake there must not open the paid part.
    if (call.chat.verified !== true) return refuse(403, 'verification_required');
    const voice = await readFlag(env, VOICE_FLAG);
    const settings = voiceSettings(voice.value);
    const account = voiceAccount(env);
    const web = webAccount(env);
    if (!voice.enabled || settings.number === '' || !settings.approved || !account || !web || !env.VOICE_HOSTNAME) return refuse(503, 'unavailable');
    const { ports } = deps ?? { ports: makePorts(env) };
    if (await monthlyCapReached(env, ports, VOICE_FLAG, voice)) return refuse(503, 'unavailable');
    const identity = newIdentity();
    const granted = await ports.db.rpc<{ ok?: unknown; reason?: WebRefusal }>('phone_web_grant', { p_identity: identity, p_ip_key: call.chat.ipKey, p_limits: webLimits(button.value, settings) });
    if (granted?.ok !== true) return refuse(...((granted?.reason && STATUS[granted.reason]) || [503, 'unavailable'] as [number, string]));
    return jsonResponse(200, { token: await browserToken(account, web, identity, ports.clock.now(), tokenSeconds(settings)) }, NO_STORE);
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'call token failed', { error: error instanceof Error ? error.name : 'unknown', requestId: call.requestId }));
    return refuse(503, 'unavailable');
  }
}

export function register(app: Hono<OpsHono>): void {
  app.all(CALL_PATH, (c) => handleCall(c.req.raw, c.env, c.get('call')));
}
