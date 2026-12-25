// The Search Console report in the weekly digest e-mail (roadmap WP 7.2): figures and page paths, never a search (the
// e-mail turns addresses into links). No report for the week, or the flag never on: no lines, and the e-mail is unchanged.

import { reportStateText, type SearchSummary } from '../../../shared/src/business/search-report';
import type { Db } from '../db/postgrest';

const PAGES_MAX = 5;

export async function searchReportLines(db: Db, isoWeek: string): Promise<string[]> {
  const [row] = await db.select<{ state: string; summary: Partial<SearchSummary> | null }>('gsc_weekly_reports', { columns: 'state,summary', filters: [['iso_week', 'eq', isoWeek]], limit: 1 });
  if (!row) return [];
  const s = row.summary;
  if (row.state !== 'ok' || !s?.index) return [reportStateText(row.state)];
  return [
    `Shown ${s.impressions} times in 4 weeks (before: ${s.impressions_before}), ${s.clicks} clicks (before: ${s.clicks_before})`,
    `In Google's index: ${s.index.indexed} of ${s.index.known} pages; not in it: ${s.index.not_indexed}; not checked yet: ${s.index.not_checked}`,
    ...(s.near ?? []).slice(0, PAGES_MAX).map((n) => `Position ${n.position}: ${n.page}${n.outcome === 'proposed' ? ' (a proposal waits in Approvals)' : ''}`),
  ];
}
