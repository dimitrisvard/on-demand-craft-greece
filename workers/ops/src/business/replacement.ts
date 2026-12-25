// Which requests no agent may work on (roadmap WP 10.7): a replacement part whose failure can hurt somebody, or where the
// visitor was not sure, needs a drawing and a person's check. Asked by everything that makes a suggestion, a quote or a
// price by itself: rfq-suggest/, the start of a quote (routes/agent-admin.ts, also for the MCP tool), workflows/quote.ts,
// partner-cost/quote.ts, missing-info/. A read that fails throws: the caller stops or tries again, it never goes on.
//
// A request with a part of that page but without a row of answers (a copy made in the customer portal) counts as unanswered,
// so it needs a person as well, whatever the first request said.
//
// There is no release: staff quote such a request by hand. The answer never changes (shared/src/business/replacement-part.ts).

import { hasReplacementPart, needsPerson } from '../../../shared/src/business/replacement-part';
import type { Db } from '../db/postgrest';

/** The ids among `rfqIds` (at most 100) that need a drawing and a person's check. */
export async function personOnly(db: Db, rfqIds: readonly string[]): Promise<Set<string>> {
  if (rfqIds.length === 0) return new Set();
  const rows = await db.select<{ rfq_id: string; safety: string }>('replacement_requests', { columns: 'rfq_id,safety', filters: [['rfq_id', 'in', [...rfqIds]]], limit: 100 });
  const out = new Set(rows.filter((r) => needsPerson(r.safety)).map((r) => r.rfq_id));
  const answered = new Set(rows.map((r) => r.rfq_id));
  const open = rfqIds.filter((id) => !answered.has(id));
  if (open.length === 0) return out;
  const rfqs = await db.select<{ id: string; parts_details: unknown }>('rfqs', { columns: 'id,parts_details', filters: [['id', 'in', open]], limit: 100 });
  for (const r of rfqs) if (hasReplacementPart(r.parts_details)) out.add(r.id);
  return out;
}

export async function isPersonOnly(db: Db, rfqId: string): Promise<boolean> {
  return (await personOnly(db, [rfqId])).has(rfqId);
}
