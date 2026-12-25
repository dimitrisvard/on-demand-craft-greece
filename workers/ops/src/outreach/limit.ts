// The daily limit of first mails to companies that do not know us (PLAN section 8: one limit for all sources; roadmap
// WP 6.2, and WP 10.2 uses it as well).
//
//   reserveFirstDraft(db, row, { max, now })   the only way to a row in outreach_prospects that leads to a draft
//
// Rules
//   - DAILY_HARD_LIMIT is code. A setting can lower it, never raise it.
//   - The row is written before the draft and counted together with the others (as enrichment/companies.ts does), so jobs
//     that run at the same time can stop early but never go over. It is also the claim: one row per company, for ever
//     or until the clean-up, and the domain goes into outreach_suppressions with it.
//   - A row with status 'skipped' (nothing was drafted) does not count.

import { DbError, type Db } from '../db/postgrest';

export const DAILY_HARD_LIMIT = 10;
export const DAILY_DEFAULT = 5;

export function dailyLimit(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), DAILY_HARD_LIMIT) : DAILY_DEFAULT;
}

/** First drafts since midnight UTC, whoever made them; counts no further than the hard limit needs. */
export async function firstDraftsToday(db: Db, now: Date): Promise<number> {
  const rows = await db.select('outreach_prospects', {
    columns: 'id', filters: [['created_at', 'gte', `${now.toISOString().slice(0, 10)}T00:00:00.000Z`], ['status', 'in', ['reserved', 'drafted', 'followed_up', 'replied', 'closed']]], limit: DAILY_HARD_LIMIT + 5,
  });
  return rows.length;
}

export interface ReservedRow extends Record<string, unknown> {
  id: string;
  domain: string;
  source: string;
  company_name: string;
  country: string;
  language: string;
}

export async function reserveFirstDraft(db: Db, row: ReservedRow, o: { max: number; now: Date }): Promise<'reserved' | 'limit' | 'known'> {
  const max = Math.min(o.max, DAILY_HARD_LIMIT);
  if ((await firstDraftsToday(db, o.now)) >= max) return 'limit';
  try {
    await db.insert('outreach_prospects', { ...row, status: 'reserved', created_at: o.now.toISOString() });
  } catch (e) {
    if (e instanceof DbError && e.code === '23505') return 'known';
    throw e;
  }
  if ((await firstDraftsToday(db, o.now)) > max) {
    await db.update('outreach_prospects', { status: 'skipped', closed_reason: 'limit', closed_at: o.now.toISOString() }, { filters: [['id', 'eq', row.id]] });
    return 'limit';
  }
  await suppressDomain(db, row.domain, 'contacted');
  return 'reserved';
}

export type SuppressionReason = 'contacted' | 'replied' | 'bounced' | 'declined';

/** Nobody writes to this domain again. A later reason replaces 'contacted'. */
export async function suppressDomain(db: Db, domain: string, reason: SuppressionReason): Promise<void> {
  await db.insert('outreach_suppressions', { domain, reason }, { onConflict: ['domain'], ignoreDuplicates: reason === 'contacted' });
}
