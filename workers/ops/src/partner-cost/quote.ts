// Partner costs on the draft of a quote (roadmap WP 4.1): each pricing line gets the partner's cost, lead time and note
// for its quantity (lineCostOf). The price of a line is not touched: turning a cost into a price is the margin rule of
// WP 4.2. partner_cost is for staff; the offer PDF, the mails and the cards print named fields and never this one.

import { lineCostOf, PARTNER_COST_FLAG, type PartnerLineCost } from '../../../shared/src/business/partner-cost';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import type { Db } from '../db/postgrest';
import { answeredLineCosts } from '../db/repos/partner-costs';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { PricingV1 } from '../pricing/types';

/** The pricing with the costs that count now; the same object when nothing changes. */
export function withPartnerCosts(pricing: PricingV1, costs: readonly PartnerLineCost[]): PricingV1 {
  let changed = false;
  const lines = pricing.lines.map((line) => {
    const cost = lineCostOf(line, costs);
    if (JSON.stringify(cost) === JSON.stringify(line.partner_cost ?? null)) return line;
    changed = true;
    const { partner_cost: _old, ...rest } = line;
    return cost ? { ...rest, partner_cost: cost } : rest;
  });
  return changed ? { ...pricing, lines } : pricing;
}

/** For the quote Workflow: the costs partners sent for the request. Without the flag, or when they cannot be read, the
 *  pricing stays as it is: a quote never waits for this. */
export async function addPartnerCosts(env: OpsEnv, db: Db, rfqId: string, tenantId: string, pricing: PricingV1): Promise<PricingV1> {
  if (!(await readFlag(env, PARTNER_COST_FLAG, tenantId)).enabled) return pricing;
  try {
    return withPartnerCosts(pricing, await answeredLineCosts(db, rfqId));
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'partner costs not read'), describeError(error));
    return pricing;
  }
}

const OPEN_DRAFT = ['pricing', 'awaiting_approval'] as const;
const TRIES = 3;

/** Puts the costs on the draft that waits for approval, if there is one. */
export async function attachToOpenQuote(db: Db, rfqId: string): Promise<boolean> {
  for (let i = 0; i < TRIES; i++) {
    const rows = await db.select<{ id: string; pricing: PricingV1 | null; updated_at: string }>('quote_workflows', {
      columns: 'id,pricing,updated_at',
      filters: [['rfq_id', 'eq', rfqId], ['status', 'in', [...OPEN_DRAFT]]],
      order: [{ column: 'quote_version', ascending: false }],
      limit: 1,
    });
    const row = rows[0];
    if (!row || !Array.isArray(row.pricing?.lines)) return false;
    const pricing = withPartnerCosts(row.pricing, await answeredLineCosts(db, rfqId));
    if (pricing === row.pricing) return false;
    const written = await db.update('quote_workflows', { pricing }, { filters: [['id', 'eq', row.id], ['updated_at', 'eq', row.updated_at], ['status', 'in', [...OPEN_DRAFT]]], returning: 'id' });
    if (written.length > 0) return true;
  }
  return false;
}
