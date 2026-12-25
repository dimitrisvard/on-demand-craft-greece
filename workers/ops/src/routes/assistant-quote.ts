// /api/assistants/mcp in microns-ops (roadmap WP 9.2), reached only from microns-site (workers/site/src/api/assistant-mcp.ts),
// which speaks the protocol and cleans the values. Rules: src/assistant-quote/index.ts.
//
//   POST AssistantQuote   200 AssistantResult | 404 flag off or not called by the site | 503
//
// Rules
//   - The values are checked again here; a request that does not fit creates nothing.
//   - The answer never says whether an address is known. Log lines carry an outcome and the request id only.

import type { Hono } from 'hono';
import { ASSISTANT_MCP_PATH, parseAssistantQuote, type AssistantResult } from '../../../shared/src/business/assistant-quote';
import { d1Driver } from '../../../shared/src/data/driver';
import { jsonResponse, textResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { readFlag } from '../agents/flags';
import { announceRequest, ASSISTANT_FLAG, dayMax, limitNotice, takeRequest, type AssistantPorts } from '../assistant-quote/index';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { makePorts } from '../ports/index';

const answer = (r: AssistantResult): Response => jsonResponse(200, r, { 'Cache-Control': 'no-store' });

export async function handleAssistantQuote(request: Request, env: OpsEnv, call: OpsCall, waitUntil: (p: Promise<unknown>) => void, given?: AssistantPorts, fetchImpl?: typeof fetch): Promise<Response> {
  const notFound = textResponse(404, 'Not Found');
  if (call.endpoint !== 'assistant-quote' || !call.assistantQuote?.ipKey || request.method !== 'POST') return notFound;
  const unavailable = (): Response => jsonResponse(503, { error: 'unavailable' }, { 'Cache-Control': 'no-store' });
  try {
    const flag = await readFlag(env, ASSISTANT_FLAG);
    if (!flag.enabled) return notFound;
    const { DB } = env as { DB?: D1Database };
    if (!DB) return unavailable();
    const parsed = parseAssistantQuote(await request.json().catch(() => null));
    if (!parsed.ok) return answer({ ok: false, reason: 'invalid' });
    const ports = given ?? makePorts(env);
    const driver = d1Driver(DB);
    const taken = await takeRequest(driver, ports, parsed.quote, call.assistantQuote.ipKey, dayMax(flag.value));
    console.log(formatLogLine(LOG_PREFIX, 'assistant quote', { outcome: taken.kind, requestId: call.requestId }));
    if (taken.kind === 'created') waitUntil(announceRequest(env, driver, ports, taken, fetchImpl));
    if (taken.kind === 'limit') waitUntil(limitNotice(env, ports, taken));
    if (taken.kind === 'limit' || taken.kind === 'busy') return answer({ ok: false, reason: taken.kind });
    return answer({ ok: true, request_number: taken.request_number });
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'assistant quote failed', { error: error instanceof Error ? error.name : 'unknown', requestId: call.requestId }));
    return unavailable();
  }
}

export function register(app: Hono<OpsHono>): void {
  app.all(ASSISTANT_MCP_PATH, (c) => handleAssistantQuote(c.req.raw, c.env, c.get('call'), (p) => c.executionCtx.waitUntil(p)));
}
