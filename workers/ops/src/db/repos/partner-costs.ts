// partner_cost_requests: what production partners were asked and what they answered (roadmap WP 4.1).
//
// Rules
//   - answeredLineCosts() is the way to read costs (the quote draft here, the margin rule of WP 4.2 later): one entry
//     per answered line of an RFQ, of every partner; lineCostOf() (shared/src/business/partner-cost.ts) picks the one
//     that counts. A withdrawn request no longer counts.
//   - Status changes are compare-and-set, so a partner, staff and the reminder job never overwrite each other.
//   - A partner's address and the link are never written to the row.

import type { PartnerAnswer, PartnerContent, PartnerCostStatus, PartnerLineCost } from '../../../../shared/src/business/partner-cost';
import type { Db } from '../postgrest';

/** Requests read for one RFQ at most. */
export const REQUESTS_MAX = 50;

export interface PartnerCostRow {
  id: string;
  tenant_id: string;
  rfq_id: string;
  partner_id: string | null;
  status: PartnerCostStatus;
  language: string;
  content: PartnerContent;
  answers: PartnerAnswer[];
  answer_version: number;
  remind: boolean;
  expires_at: string;
  sent_at: string | null;
  reminded_at: string | null;
  submitted_at: string | null;
  last_error: string | null;
  created_by: string | null;
  created_at: string;
}

export type NewPartnerCostRow = Pick<PartnerCostRow, 'id' | 'tenant_id' | 'rfq_id' | 'partner_id' | 'language' | 'content' | 'remind' | 'expires_at' | 'created_by'>;
export type PartnerCostPatch = Partial<Pick<PartnerCostRow, 'status' | 'answers' | 'answer_version' | 'sent_at' | 'reminded_at' | 'submitted_at' | 'last_error'>>;

export async function getPartnerCost(db: Db, id: string): Promise<PartnerCostRow | null> {
  const rows = await db.select<PartnerCostRow & Record<string, unknown>>('partner_cost_requests', { filters: [['id', 'eq', id]], limit: 1 });
  return rows[0] ?? null;
}

/** Stores a request; an id that exists already is left as it is. */
export async function insertPartnerCost(db: Db, row: NewPartnerCostRow): Promise<void> {
  await db.insert('partner_cost_requests', { ...row, status: 'draft' }, { onConflict: ['id'], ignoreDuplicates: true });
}

/** Changes a row while its status is one of `from` (and, when given, its answer version is `version`). */
export async function patchPartnerCost(db: Db, id: string, patch: PartnerCostPatch, from: readonly PartnerCostStatus[], version?: number): Promise<boolean> {
  const rows = await db.update('partner_cost_requests', patch as Record<string, unknown>, {
    filters: [['id', 'eq', id], ['status', 'in', [...from]], ...(version === undefined ? [] : ([['answer_version', 'eq', version]] as const))],
    returning: 'id',
  });
  return rows.length > 0;
}

/** The requests of an RFQ, newest first. */
export async function partnerCostsOf(db: Db, rfqId: string): Promise<PartnerCostRow[]> {
  return db.select<PartnerCostRow & Record<string, unknown>>('partner_cost_requests', { filters: [['rfq_id', 'eq', rfqId]], order: [{ column: 'created_at', ascending: false }], limit: REQUESTS_MAX });
}

/** Every line cost partners gave for an RFQ (see the rules above). */
export async function answeredLineCosts(db: Db, rfqId: string): Promise<PartnerLineCost[]> {
  const rows = (await partnerCostsOf(db, rfqId)).filter((r) => r.status === 'answered' && r.submitted_at);
  return rows.flatMap((r) => r.answers.map((a) => ({ ...a, request_id: r.id, partner_id: r.partner_id, submitted_at: r.submitted_at as string })));
}

/** Requests without an answer or reminder that were sent before `before` and are still open. */
export async function dueReminders(db: Db, before: Date, now: Date, limit: number): Promise<PartnerCostRow[]> {
  return db.select<PartnerCostRow & Record<string, unknown>>('partner_cost_requests', {
    filters: [['status', 'eq', 'sent'], ['remind', 'is', true], ['reminded_at', 'is', null], ['sent_at', 'lt', before.toISOString()], ['expires_at', 'gte', now.toISOString()]],
    order: [{ column: 'sent_at', ascending: true }],
    limit,
  });
}

/** Marks the reminder as taken by this tick; false when another one was faster or an answer came. */
export async function claimReminder(db: Db, id: string, at: Date): Promise<boolean> {
  const rows = await db.update('partner_cost_requests', { reminded_at: at.toISOString() }, { filters: [['id', 'eq', id], ['status', 'eq', 'sent'], ['reminded_at', 'is', null]], returning: 'id' });
  return rows.length > 0;
}
