// Writer of quote_outcomes (roadmap WP 2.3; codes and precedence: shared/src/business/quote-outcomes.ts).

import type { LostReason, OutcomeSource } from '../../../shared/src/business/quote-outcomes';
import type { Db } from '../db/postgrest';

export const OUTCOMES_TABLE = 'quote_outcomes';

export interface NewOutcome {
  rfq_id: string;
  quote_version: number;
  quote_workflow_id: string;
  reason: LostReason;
  source: Exclude<OutcomeSource, 'staff'>;
  /** The customer wrote more than the code says (it stays in the mailbox). */
  free_text: boolean;
  /** When the quote was lost or expired: the month the reason counts in. */
  ended_at: string | null;
}

/** The first answer of each source stays; false when there was one already. */
export async function recordOutcome(db: Db, o: NewOutcome): Promise<boolean> {
  const rows = await db.insert(OUTCOMES_TABLE, { ...o }, { onConflict: ['rfq_id', 'quote_version', 'source'], ignoreDuplicates: true, returning: 'id' });
  return rows.length > 0;
}

/** True when the reason of this quote is known, from whatever source (or only from `source`). */
export async function hasOutcome(db: Db, q: { rfq_id: string; quote_version: number }, source?: OutcomeSource): Promise<boolean> {
  const rows = await db.select(OUTCOMES_TABLE, {
    columns: 'id',
    filters: [['rfq_id', 'eq', q.rfq_id], ['quote_version', 'eq', q.quote_version], ...(source ? [['source', 'eq', source] as const] : [])],
    limit: 1,
  });
  return rows.length > 0;
}
