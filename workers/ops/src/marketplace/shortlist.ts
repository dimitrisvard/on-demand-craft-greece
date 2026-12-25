// The morning list (roadmap WP 6.1): job 'techpilot' of cron/schedule.ts, 05:30 UTC, flag agent.techpilot (seeded off).
//
// Rules
//   - Order: the fit score (WP 4.3), then the number of rules that could be checked, then the nearest deadline, then the
//     oldest. No model; a rule without a confirmed limit is "not checked" and says so on the card.
//   - Open = the deadline is today or later. Without a readable deadline a request counts for OPEN_DAYS after its mail.
//   - The best three that were not suggested before get a card each. Nothing to suggest: no message.
//   - Before that, the waiting cards are looked at: a deadline that has passed closes the card, a cost that was missed is
//     added.
//   - One request that fails is logged by its id and does not stop the others.

import { formatLogLine } from '../../../shared/src/http/log';
import { MARKETPLACES, isMarketplace } from '../../../shared/src/business/marketplaces';
import { createDraft, withdrawDraft } from '../drafts/index';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { costOf, fitLimits, fitOf, offerDraft, offerKey, refreshOffer } from './offer';
import { TABLE, type PlatformRow } from './store';

export { SHORTLIST_AGENT } from './offer';

export const TOP = 3;
/** A technical limit, not a promise of the marketplace: how long a request without a readable deadline is kept open. */
export const OPEN_DAYS = 30;
const DAY_MS = 86_400_000;
const ROWS_MAX = 1000;

export function isOpen(row: Pick<PlatformRow, 'deadline' | 'created_at'>, now: Date): boolean {
  return row.deadline === null ? now.getTime() - Date.parse(row.created_at) <= OPEN_DAYS * DAY_MS : row.deadline >= now.toISOString().slice(0, 10);
}

/** There were requests to suggest and no card could be made: the run is 'failed', and the next morning tries again. */
class ShortlistNotShown extends Error {
  constructor() {
    super('no card could be made');
    this.name = 'ShortlistNotShown';
  }
}

async function guarded(row: PlatformRow, work: () => Promise<boolean>): Promise<boolean | null> {
  try {
    return await work();
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'marketplace request failed', { id: row.id }));
    return null;
  }
}

export async function runShortlist(env: OpsEnv, ports: Ports, runId: string): Promise<Record<string, number>> {
  const { db } = ports;
  const now = ports.clock.now();
  const counts = { open: 0, suggested: 0, closed: 0, updated: 0, failed: 0 };
  const count = (key: 'suggested' | 'closed' | 'updated', r: boolean | null): void => {
    if (r) counts[key]++;
    else if (r === null) counts.failed++;
  };

  const shown = await db.select<PlatformRow & Record<string, unknown>>(TABLE, { filters: [['shown_at', 'gte', new Date(now.getTime() - 2 * OPEN_DAYS * DAY_MS).toISOString()]], order: [{ column: 'shown_at', ascending: false }], limit: ROWS_MAX });
  for (const row of shown) {
    if (!isMarketplace(row.marketplace)) continue;
    const { channel } = MARKETPLACES[row.marketplace];
    if (row.deadline !== null && !isOpen(row, now)) count('closed', await guarded(row, () => withdrawDraft(ports, channel, offerKey(row), 'The deadline has passed')));
    else if (row.rfq_id) count('updated', await guarded(row, () => refreshOffer(env, ports, row)));
  }

  const rows = (await db.select<PlatformRow & Record<string, unknown>>(TABLE, { filters: [['shown_at', 'is', null]], order: [{ column: 'created_at', ascending: false }], limit: ROWS_MAX }))
    .filter((r) => isMarketplace(r.marketplace) && isOpen(r, now));
  counts.open = rows.length;
  if (rows.length === 0) return counts;
  const limits = await fitLimits(env, rows[0].tenant_id);
  const ranked = rows.map((row) => ({ row, fit: fitOf(row, limits) })).sort((a, b) =>
    (b.fit.score ?? -1) - (a.fit.score ?? -1) || b.fit.checked - a.fit.checked
    || (a.row.deadline ?? '9999').localeCompare(b.row.deadline ?? '9999') || a.row.created_at.localeCompare(b.row.created_at) || a.row.id.localeCompare(b.row.id));
  const before = counts.failed;
  for (const { row } of ranked) {
    if (counts.suggested >= TOP || counts.failed - before >= TOP) break;
    count('suggested', await guarded(row, async () => {
      const cost = await costOf(env, db, row, now);
      const draft = offerDraft(row, limits, cost === 'unknown' ? { lines: [{ name: row.title, quantity: null, cost: null, cost_quantity: null, lead_time_days: null, margin: null, price: null }], surcharge: null } : cost, runId);
      if (!draft) return false;
      const { created } = await createDraft(env, ports, draft);
      await db.update(TABLE, { shown_at: now.toISOString() }, { filters: [['id', 'eq', row.id]] });
      return created;
    }));
  }
  if (counts.suggested === 0 && counts.failed > before) throw new ShortlistNotShown();
  return counts;
}
