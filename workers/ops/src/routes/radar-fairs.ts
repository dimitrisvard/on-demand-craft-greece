// POST /api/agent/radar-fairs (roadmap WP 10.3), staff session (gate AG-9): FairsBody -> FairsAnswer.
//   create   a trade fair; the same name and first day again answers with the fair that is there
//   import   one part of its list of exhibitors, with counts and the places of names that can be a person's
// A fair is deleted by the page itself (staff may delete rows of radar_fairs; its companies go with it, data/hooks.ts).
//
// Rules
//   - Works with the radar switched off too: a list is also there for the owner's own visits. Proposing is up to the
//     switch agent.lead_radar and its source "fairs".
//   - Logs hold the operation and counts, never a name.

import type { Context } from 'hono';
import type { AgentApiError } from '../../../shared/src/agent-api';
import { isFairsBody, type FairsAnswer } from '../../../shared/src/business/fairs';
import { jsonResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import { LOG_PREFIX, type OpsHono } from '../env';
import type { Ports } from '../ports/index';
import { createFair, importExhibitors } from '../radar/fairs';

const BODY_MAX_BYTES = 65_536;
const answer = (status: number, body: unknown) => jsonResponse(status, body, { 'Cache-Control': 'no-store' });
const refuse = (status: number, error: AgentApiError) => answer(status, { error });

export async function handleRadarFairs(c: Context<OpsHono>, ports: Pick<Ports, 'db' | 'clock'>): Promise<Response> {
  const principal = c.var.call.principal;
  if (principal.class !== 'STAFF' && principal.class !== 'ADMIN') return refuse(403, 'forbidden');
  const text = await c.req.text();
  if (new TextEncoder().encode(text).length > BODY_MAX_BYTES) return refuse(413, 'payload_too_large');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return refuse(400, 'bad_request');
  }
  if (!isFairsBody(body)) return refuse(400, 'bad_request');
  const now = ports.clock.now();
  if (body.op === 'create') {
    const id = await createFair(ports.db, body, now);
    if (!id) return refuse(400, 'bad_request');
    return answer(200, { v: 1, ok: true, fair_id: id, added: 0, completed: 0, duplicates: 0, persons: [], unusable: 0, competitors: 0 } satisfies FairsAnswer);
  }
  const counts = await importExhibitors(ports.db, body, now);
  if (!counts) return refuse(404, 'not_found');
  console.log(formatLogLine(LOG_PREFIX, 'radar fair import', { added: counts.added, duplicates: counts.duplicates }));
  return answer(200, { v: 1, ok: true, fair_id: body.fair_id, ...counts } satisfies FairsAnswer);
}
