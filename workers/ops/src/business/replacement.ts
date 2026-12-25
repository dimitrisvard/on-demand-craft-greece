// Which requests no agent may work on (roadmap WP 10.7): a replacement part whose failure can hurt somebody, or where the
// visitor was not sure, needs a drawing and a person's check. Asked by everything that makes a suggestion, a quote or a
// price by itself: rfq-suggest/, the start of a quote (routes/agent-admin.ts, also for the MCP tool), workflows/quote.ts,
// partner-cost/quote.ts, missing-info/. A read that fails throws: the caller stops or tries again, it never goes on.
//
// There is no release: staff quote such a request by hand. The answer never changes (shared/src/business/replacement-part.ts).

import { needsPerson } from '../../../shared/src/business/replacement-part';
import type { Db } from '../db/postgrest';

/** The ids among `rfqIds` (at most 100) that need a drawing and a person's check. */
export async function personOnly(db: Db, rfqIds: readonly string[]): Promise<Set<string>> {
  if (rfqIds.length === 0) return new Set();
  const rows = await db.select<{ rfq_id: string; safety: string }>('replacement_requests', { columns: 'rfq_id,safety', filters: [['rfq_id', 'in', [...rfqIds]]], limit: 100 });
  return new Set(rows.filter((r) => needsPerson(r.safety)).map((r) => r.rfq_id));
}

export async function isPersonOnly(db: Db, rfqId: string): Promise<boolean> {
  return (await personOnly(db, [rfqId])).has(rfqId);
}
