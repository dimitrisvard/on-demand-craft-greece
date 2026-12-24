// Why a quote was not ordered (table quote_outcomes, roadmap WP 2.3). Pure: no database, no import, so the dashboard uses
// it as well.
//
// Rules
//   - One row per request, quote version and source. When sources disagree, staff knows best, then the link the customer
//     pressed, then the reading of the customer's e-mail (SOURCE_RANK).
//   - A reason counts in the month the quote ended (ended_at), not in the month somebody answered or typed it. A later
//     answer or correction never moves it: the earliest date of the rows of a quote counts.
//   - Codes only: what the customer wrote stays in the mailbox; free_text says that there is something to read.
//   - reason has no CHECK in the database; a new reason = one entry in LOST_REASONS. The four of LINK_REASONS are the
//     ones the closing question offers as links.

/** Reason -> English label (dashboard, cards). */
export const LOST_REASONS = {
  price: 'Price',
  delivery_time: 'Delivery time',
  went_elsewhere: 'Went elsewhere',
  project_stopped: 'Project stopped',
  other: 'Other',
} as const;
export type LostReason = keyof typeof LOST_REASONS;
export const LOST_REASON_KEYS = Object.keys(LOST_REASONS) as readonly LostReason[];

export const LINK_REASONS = ['price', 'delivery_time', 'went_elsewhere', 'project_stopped'] as const satisfies readonly LostReason[];
export type LinkReason = (typeof LINK_REASONS)[number];

/** Public address of the answer links: REASON_PATH + token (workers/ops/src/outcomes/links.ts). */
export const REASON_PATH = '/api/quote-reason/';

export type OutcomeSource = 'reply' | 'link' | 'staff';
const SOURCE_RANK: Readonly<Record<OutcomeSource, number>> = { staff: 3, link: 2, reply: 1 };

export interface QuoteOutcomeRow {
  rfq_id: string;
  quote_version: number;
  reason: string;
  source: OutcomeSource;
  /** When the quote was lost or expired; null when unknown. */
  ended_at: string | null;
  created_at: string;
}

export function isLostReason(v: unknown): v is LostReason {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(LOST_REASONS, v);
}

export function isLinkReason(v: unknown): v is LinkReason {
  return (LINK_REASONS as readonly unknown[]).includes(v);
}

/** The row that counts for each request and quote version. */
export function countedOutcomes<T extends QuoteOutcomeRow>(rows: readonly T[]): T[] {
  const best = new Map<string, T>();
  for (const row of rows) {
    const key = `${row.rfq_id}:${row.quote_version}`;
    const known = best.get(key);
    if (!known || (SOURCE_RANK[row.source] ?? 0) > (SOURCE_RANK[known.source] ?? 0)) best.set(key, row);
  }
  return [...best.values()];
}

export interface ReasonMonth {
  /** YYYY-MM (UTC). */
  month: string;
  total: number;
  counts: Record<LostReason, number>;
}

/** `<rfq_id>:<quote_version>` -> when the quote ended (ms): the earliest ended_at of its rows, else the first answer. */
export function endedAtByQuote(rows: readonly QuoteOutcomeRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const field of ['ended_at', 'created_at'] as const) {
    const found = new Map<string, number>();
    for (const row of rows) {
      const at = Date.parse(row[field] ?? '');
      const key = `${row.rfq_id}:${row.quote_version}`;
      if (!Number.isNaN(at) && !out.has(key)) found.set(key, Math.min(at, found.get(key) ?? at));
    }
    for (const [key, at] of found) out.set(key, at);
  }
  return out;
}

/** Lost reasons by month in which the quote ended, newest month first; an unknown code counts as 'other'. */
export function reasonsByMonth(rows: readonly QuoteOutcomeRow[]): ReasonMonth[] {
  const months = new Map<string, ReasonMonth>();
  const endedAt = endedAtByQuote(rows);
  for (const row of countedOutcomes(rows)) {
    const at = endedAt.get(`${row.rfq_id}:${row.quote_version}`);
    if (at === undefined) continue;
    const month = new Date(at).toISOString().slice(0, 7);
    const entry = months.get(month) ?? { month, total: 0, counts: Object.fromEntries(LOST_REASON_KEYS.map((k) => [k, 0])) as Record<LostReason, number> };
    entry.counts[isLostReason(row.reason) ? row.reason : 'other']++;
    entry.total++;
    months.set(month, entry);
  }
  return [...months.values()].sort((a, b) => (a.month < b.month ? 1 : -1));
}
