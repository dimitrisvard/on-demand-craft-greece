// /api/addin-handover in microns-ops (roadmap WP 10.6), reached only from microns-site (workers/site/src/api/addin-handover.ts),
// which checks burst limit, declared size and names first, then claims (begin), reads, checks and stores the files (stored). Rules: src/addin-handover/index.ts.
//
//   action begin   {files: [{name, kind, size}]}   200 {token, objects} | 429 ip_limit | 503 day_limit
//   action stored  {token, stored}                 200 {ok} | 410 expired
//   action open    {token, key}                    200 {files: [{name, kind, size, object}]} | 410 expired
//
// Rules
//   - Without call.addinHandover, with the flag site.addin_handover off or unreadable: 404, as an unknown path.
//   - The answers go to microns-site only; it passes on neither object names nor why a token does not work.
//   - The first upload refused by the daily total sends the owner one notice a day.

import type { Hono } from 'hono';
import { HANDOVER_TOKEN_RE, type HandoverError, type HandoverFile, type HandoverKind } from '../../../shared/src/business/addin-handover';
import type { HandoverRefusal } from '../../../shared/src/data/rpc/addin-handover';
import { jsonResponse, textResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { beginHandover, HANDOVER_FLAG, handoverLimits, openHandover, storedHandover } from '../addin-handover/index';
import { readFlag } from '../agents/flags';
import { sendCapNotice } from '../agents/monthly-cap';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { makePorts, type Ports } from '../ports/index';

export type HandoverPorts = Pick<Ports, 'db' | 'llm' | 'mailer' | 'clock' | 'telegram'>;

const NO_STORE = { 'Cache-Control': 'no-store' };
const REFUSED: Readonly<Record<HandoverRefusal, number>> = { ip_limit: 429, day_limit: 503 };
const refuse = (status: number, error: HandoverError): Response => jsonResponse(status, { error }, NO_STORE);
const isToken = (v: unknown): v is string => typeof v === 'string' && HANDOVER_TOKEN_RE.test(v);

async function dayNotice(env: OpsEnv, ports: HandoverPorts, uploads: number): Promise<void> {
  const day = ports.clock.now().toISOString().slice(0, 10);
  await sendCapNotice(env, ports, {
    flag: HANDOVER_FLAG,
    runKey: `day-limit:${HANDOVER_FLAG}:${day}`,
    text: `The Fusion add-in has sent its ${uploads} uploads for ${day}. Until midnight UTC it offers its users the normal quote form. Unusually many uploads can also mean misuse. You can change the number in the dashboard: Approvals, Agent switches.`,
    output: { flag: HANDOVER_FLAG, day, uploads },
  });
}

export async function handleAddinHandover(request: Request, env: OpsEnv, call: OpsCall, waitUntil: (p: Promise<unknown>) => void, given?: HandoverPorts): Promise<Response> {
  const notFound = textResponse(404, 'Not Found');
  if (call.endpoint !== 'addin-handover' || !call.addinHandover?.ipKey || request.method !== 'POST') return notFound;
  try {
    const flag = await readFlag(env, HANDOVER_FLAG);
    if (!flag.enabled) return notFound;
    const parsed: unknown = await request.json().catch(() => null);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return refuse(400, 'invalid_request');
    const body = parsed as Record<string, unknown>;
    const ports = given ?? makePorts(env);

    if (call.action === 'begin') {
      if (!Array.isArray(body.files) || body.files.length === 0) return refuse(400, 'invalid_request');
      const limits = handoverLimits(flag.value);
      const r = await beginHandover(ports.db, limits, { ipKey: call.addinHandover.ipKey, files: body.files as Array<HandoverFile & { kind: HandoverKind }> });
      if (r.ok) return jsonResponse(200, { token: r.token, objects: r.objects }, NO_STORE);
      if (r.reason === 'day_limit') waitUntil(dayNotice(env, ports, limits.day));
      return refuse(REFUSED[r.reason], r.reason);
    }
    if (!isToken(body.token)) return refuse(400, 'invalid_request');
    if (call.action === 'stored') {
      return (await storedHandover(ports.db, body.token, body.stored === true)) ? jsonResponse(200, { ok: true }, NO_STORE) : refuse(410, 'expired');
    }
    if (call.action === 'open') {
      if (!isToken(body.key)) return refuse(400, 'invalid_request');
      const files = await openHandover(ports.db, body.token, body.key);
      return files ? jsonResponse(200, { files }, NO_STORE) : refuse(410, 'expired');
    }
    return refuse(400, 'invalid_request');
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'add-in handover failed', { error: error instanceof Error ? error.name : 'unknown', requestId: call.requestId }));
    return refuse(503, 'unavailable');
  }
}

export function register(app: Hono<OpsHono>): void {
  app.all('/api/addin-handover', (c) => handleAddinHandover(c.req.raw, c.env, c.get('call'), (p) => c.executionCtx.waitUntil(p)));
}
