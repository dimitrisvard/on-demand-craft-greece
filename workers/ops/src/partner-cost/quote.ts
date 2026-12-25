// Partner costs on the draft of a quote (roadmap WP 4.1, 4.2): each pricing line gets the partner's cost, lead time and
// note for its quantity, and, when the owner entered the rule margin_on_partner_cost, the price it makes
// (pricing/calc.ts attachPartnerCosts). Without that rule no price changes.
//
// Rules
//   - Cost and margin are for staff; the offer PDF, the mails to the customer and the portal print named fields and never
//     these ones.
//   - A cost that changes the prices of a draft somebody may be looking at raises pricing.revision. The quote Workflow
//     applies an approval only to the revision the person saw (workflows/quote.ts, step apply-edits).
//   - The partner's note is free text: it lives on the row and never in a step result (withoutPartnerNotes).
//   - A replacement part that needs a person's check gets no price from a cost (business/replacement.ts); the cost itself
//     stays on the request page.
//   - The flag quote.partner_cost_link off, or costs that cannot be read: the pricing stays as it is. A quote never waits
//     for this.

import { PARTNER_COST_FLAG, type LinePartnerCost, type PartnerLineCost } from '../../../shared/src/business/partner-cost';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import { isPersonOnly } from '../business/replacement';
import type { Db } from '../db/postgrest';
import { answeredLineCosts } from '../db/repos/partner-costs';
import { loadActiveRules } from '../db/repos/pricing';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { attachPartnerCosts, samePrices } from '../pricing/calc';
import type { PricingV1 } from '../pricing/types';

/** What partners answered for the request, for the first calculation; null when there is nothing to say. */
export async function partnerCostsFor(env: OpsEnv, db: Db, rfqId: string, tenantId: string): Promise<PartnerLineCost[] | null> {
  if (!(await readFlag(env, PARTNER_COST_FLAG, tenantId)).enabled) return null;
  try {
    return (await isPersonOnly(db, rfqId)) ? null : await answeredLineCosts(db, rfqId);
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'partner costs not read'), describeError(error));
    return null;
  }
}

/** The pricing with the costs that count now, for a draft nobody has seen yet. */
export async function addPartnerCosts(env: OpsEnv, db: Db, rfqId: string, tenantId: string, pricing: PricingV1, at: Date): Promise<PricingV1> {
  const costs = await partnerCostsFor(env, db, rfqId, tenantId);
  return costs ? attachPartnerCosts(pricing, costs, await loadActiveRules(db, tenantId, at)) : pricing;
}

/** The pricing as a step result of the Workflow: everything but what partners wrote in the note. */
export function withoutPartnerNotes(pricing: PricingV1): PricingV1 {
  const plain = <T extends { partner_cost?: LinePartnerCost }>(x: T): T => (x.partner_cost?.note ? { ...x, partner_cost: { ...x.partner_cost, note: '' } } : x);
  return { ...pricing, lines: pricing.lines.map((l) => (l.options ? { ...plain(l), options: { ...l.options, breaks: l.options.breaks.map(plain) } } : plain(l))) };
}

const OPEN_DRAFT = ['pricing', 'awaiting_approval'] as const;
const TRIES = 3;

/** Puts the costs on the draft that waits for approval, if there is one. 'prices': the prices of the draft changed. */
export async function attachToOpenQuote(db: Db, rfqId: string, at: Date): Promise<'none' | 'costs' | 'prices'> {
  for (let i = 0; i < TRIES; i++) {
    const rows = await db.select<{ id: string; tenant_id: string; pricing: PricingV1 | null; updated_at: string }>('quote_workflows', {
      columns: 'id,tenant_id,pricing,updated_at',
      filters: [['rfq_id', 'eq', rfqId], ['status', 'in', [...OPEN_DRAFT]]],
      order: [{ column: 'quote_version', ascending: false }],
      limit: 1,
    });
    const row = rows[0];
    if (!row || !Array.isArray(row.pricing?.lines) || (await isPersonOnly(db, rfqId))) return 'none';
    const pricing = attachPartnerCosts(row.pricing, await answeredLineCosts(db, rfqId), await loadActiveRules(db, row.tenant_id, at));
    if (pricing === row.pricing) return 'none';
    const repriced = !samePrices(row.pricing, pricing);
    const patch = repriced ? { pricing: { ...pricing, revision: (row.pricing.revision ?? 0) + 1 }, total_amount: pricing.total_net } : { pricing };
    const written = await db.update('quote_workflows', patch, { filters: [['id', 'eq', row.id], ['updated_at', 'eq', row.updated_at], ['status', 'in', [...OPEN_DRAFT]]], returning: 'id' });
    if (written.length > 0) return repriced ? 'prices' : 'costs';
  }
  return 'none';
}

/** Before a card goes out: a cost whose write crossed a write of the Workflow is put on the draft again. */
export async function refreshOpenQuote(env: OpsEnv, db: Db, rfqId: string, tenantId: string, at: Date): Promise<void> {
  if (!(await readFlag(env, PARTNER_COST_FLAG, tenantId)).enabled) return;
  try {
    await attachToOpenQuote(db, rfqId, at);
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'partner costs not refreshed'), describeError(error));
  }
}
