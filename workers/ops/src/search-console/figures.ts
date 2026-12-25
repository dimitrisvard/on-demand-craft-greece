// The figures of Google Search Console for the weekly report (roadmap WP 7.2): periods, reading, comparison, storage.
//
//   reportPeriods(now)         28 days ending 3 days ago, and the 28 days before them (whole weeks, final figures only)
//   refusal(e)                 the report state of an answer that repeating cannot change; null = a failure worth a retry
//   readRows(), readTotals()   one searchAnalytics.query call each
//   risingQueries()            searches that were shown clearly more often than in the period before
//   storeQueryRows()           table gsc_query_stats, the rows with the most impressions
//   latestQueries()            the newest stored period, for other jobs (roadmap WP 7.1: article topics)
//
// Rules
//   - One call per question and no paging: Google sorts by clicks and answers at most 25,000 rows
//     (developers.google.com/webmaster-tools/v1/searchanalytics/query, read 24 Dec 2026). It leaves out rare searches,
//     so the sum of the rows is below the totals.
//   - Only pages of our own host; an address with a fragment counts for its page (position weighted by impressions).
//   - A query is what a stranger typed. It is stored cleaned (showQuery) and shown as text; one that holds an address or
//     an '@' is counted but never stored, shown or sent to a model.

import type { QueryChange, ReportState } from '../../../shared/src/business/search-report';
import { LANGUAGES } from '../../../../middleware/types';
import type { Db, Filter } from '../db/postgrest';
import type { GscClient } from '../mcp/context';

export type SearchPort = Pick<GscClient, 'searchAnalytics' | 'inspectUrl' | 'inspectionRow'>;

export const PERIOD_DAYS = 28;
/** Google's figures are final after two to three days. */
const LAG_DAYS = 3;
const DAY_MS = 86_400_000;
/** Largest page of searchanalytics.query. */
export const ROW_LIMIT = 25_000;
export const STORED_ROWS = 3_000;
const STORE_CHUNK = 500;
const RISING_MAX = 15;
/** Below this a change is noise. */
const RISING_MIN = 10;
export const QUERY_MAX = 120;

export interface Period {
  start: string;
  end: string;
}

export interface Figures {
  clicks: number;
  impressions: number;
  position: number;
}

export interface QueryRow extends Figures {
  query: string;
  page: string;
}

export interface PageRow extends Figures {
  page: string;
}

export function reportPeriods(now: Date): { current: Period; before: Period } {
  const day = (back: number) => new Date(now.getTime() - back * DAY_MS).toISOString().slice(0, 10);
  const end = LAG_DAYS;
  return {
    current: { start: day(end + PERIOD_DAYS - 1), end: day(end) },
    before: { start: day(end + 2 * PERIOD_DAYS - 1), end: day(end + PERIOD_DAYS) },
  };
}

/** Thrown for a failure that may pass (network, 5xx). The text of Google's answer stays out of logs and runs. */
export class SearchUnavailable extends Error {
  constructor() {
    super('google_unavailable');
    this.name = 'SearchUnavailable';
  }
}

export function refusal(e: unknown): Exclude<ReportState, 'ok'> | null {
  const { code, status } = (e ?? {}) as { code?: unknown; status?: unknown };
  if (code === 'NOT_CONNECTED') return 'not_connected';
  if (code === 'AUTH_FAILED') return 'reconnect_needed';
  if (code === 'RATE_LIMITED') return 'rate_limited';
  return typeof status === 'number' && status >= 400 && status < 500 ? 'unavailable' : null;
}

/** The query as it may be stored and shown, or null (empty, or it holds an address). */
export function showQuery(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const q = v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!q || /@|:\/\/|(?<![\p{L}\d])[a-z0-9-]+\.[a-z]{2,}(?![\p{L}])/iu.test(q)) return null;
  return q.length > QUERY_MAX ? `${q.slice(0, QUERY_MAX - 1).trim()}…` : q;
}

/** The path of a page of our site, without query string and fragment; null for another host. */
export function ownPath(url: unknown, siteOrigin: string): string | null {
  try {
    const u = new URL(String(url));
    const bare = (h: string) => h.replace(/^www\./, '');
    return bare(u.hostname) === bare(new URL(siteOrigin).hostname) ? u.pathname : null;
  } catch {
    return null;
  }
}

export function languageOf(path: string): string | null {
  const first = path.split('/')[1] ?? '';
  return (LANGUAGES as readonly string[]).includes(first) ? first : null;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** Adds up rows with the same key. */
function merge<T extends Figures>(rows: Iterable<T>, keyOf: (r: T) => string): T[] {
  const out = new Map<string, T>();
  for (const r of rows) {
    const key = keyOf(r);
    const have = out.get(key);
    if (!have) {
      out.set(key, { ...r });
      continue;
    }
    const impressions = have.impressions + r.impressions;
    if (impressions > 0) have.position = (have.position * have.impressions + r.position * r.impressions) / impressions;
    have.impressions = impressions;
    have.clicks += r.clicks;
  }
  return [...out.values()];
}

type RawRow = Record<string, unknown> & { keys?: unknown };

async function ask(gsc: SearchPort, period: Period, dimensions: string[]): Promise<RawRow[]> {
  const answer = await gsc.searchAnalytics({ startDate: period.start, endDate: period.end, dimensions, rowLimit: ROW_LIMIT });
  return Array.isArray(answer?.rows) ? (answer.rows as RawRow[]) : [];
}

const figures = (r: RawRow): Figures => ({ clicks: num(r.clicks), impressions: num(r.impressions), position: num(r.position) });
const keys = (r: RawRow): unknown[] => (Array.isArray(r.keys) ? r.keys : []);

/** Search and page. truncated: Google had more rows than one answer holds. */
export async function readQueryRows(gsc: SearchPort, period: Period, siteOrigin: string): Promise<{ rows: QueryRow[]; truncated: boolean }> {
  const raw = await ask(gsc, period, ['query', 'page']);
  const rows: QueryRow[] = [];
  for (const r of raw) {
    const query = showQuery(keys(r)[0]);
    const page = ownPath(keys(r)[1], siteOrigin);
    if (query && page) rows.push({ query, page, ...figures(r) });
  }
  return { rows: merge(rows, (r) => `${r.query}\n${r.page}`), truncated: raw.length >= ROW_LIMIT };
}

export async function readPageRows(gsc: SearchPort, period: Period, siteOrigin: string): Promise<PageRow[]> {
  const rows = (await ask(gsc, period, ['page'])).flatMap((r) => {
    const page = ownPath(keys(r)[0], siteOrigin);
    return page ? [{ page, ...figures(r) }] : [];
  });
  return merge(rows, (r) => r.page);
}

/** Without a dimension Google answers one row, or none when the site was never shown. */
export async function readTotals(gsc: SearchPort, period: Period): Promise<{ clicks: number; impressions: number }> {
  const [r] = await ask(gsc, period, []);
  return { clicks: num(r?.clicks), impressions: num(r?.impressions) };
}

export const round1 = (n: number): number => Math.round(n * 10) / 10;

export function risingQueries(current: readonly QueryRow[], before: { rows: readonly QueryRow[]; truncated: boolean }): QueryChange[] {
  const earlier = new Map(merge(before.rows, (r) => r.query).map((r) => [r.query, r.impressions]));
  const top = new Map<string, QueryRow>();
  for (const r of current) if ((top.get(r.query)?.impressions ?? -1) < r.impressions) top.set(r.query, r);
  return merge(current, (r) => r.query)
    // Missing from a cut answer is not the same as never shown.
    .filter((r) => earlier.has(r.query) || !before.truncated)
    .map((r) => ({ query: r.query, page: top.get(r.query)!.page, impressions: r.impressions, impressions_before: earlier.get(r.query) ?? 0, clicks: r.clicks, position: round1(r.position) }))
    .filter((r) => r.impressions - r.impressions_before >= Math.max(RISING_MIN, r.impressions_before * 0.25))
    .sort((a, b) => b.impressions - b.impressions_before - (a.impressions - a.impressions_before) || a.query.localeCompare(b.query))
    .slice(0, RISING_MAX);
}

export async function storeQueryRows(db: Db, period: Period, rows: readonly QueryRow[]): Promise<number> {
  const kept = [...rows].sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks).slice(0, STORED_ROWS);
  for (let i = 0; i < kept.length; i += STORE_CHUNK) {
    await db.insert('gsc_query_stats', kept.slice(i, i + STORE_CHUNK).map((r) => ({
      period_start: period.start, period_end: period.end, query: r.query, page: r.page, language: languageOf(r.page), clicks: r.clicks, impressions: r.impressions, position: round1(r.position),
    })), { onConflict: ['period_end', 'query', 'page'] });
  }
  return kept.length;
}

export interface StoredQuery extends QueryRow {
  language: string | null;
}

const PAGE = 1000;

/** Rows of the newest stored period, most impressions first (at most 1,000). Empty before the first report. The query
 *  is untrusted text: into a model only inside a data block. */
export async function latestQueries(db: Db, o: { position?: readonly [from: number, to: number]; min_impressions?: number; page?: string; language?: string; limit?: number } = {}): Promise<StoredQuery[]> {
  const [newest] = await db.select<{ period_end: string }>('gsc_query_stats', { columns: 'period_end', order: [{ column: 'period_end', ascending: false }], limit: 1 });
  if (!newest) return [];
  const filters: Filter[] = [['period_end', 'eq', newest.period_end]];
  if (o.min_impressions) filters.push(['impressions', 'gte', o.min_impressions]);
  if (o.page) filters.push(['page', 'eq', o.page]);
  if (o.language) filters.push(['language', 'eq', o.language]);
  // Both ends in the query, or rows outside the range would use up the limit. Stored positions have one decimal.
  if (o.position) filters.push(['position', 'gte', o.position[0]], ['position', 'lt', round1(o.position[1]) + 0.05]);
  const rows = await db.select<StoredQuery & Record<string, unknown>>('gsc_query_stats', {
    columns: 'query,page,language,clicks,impressions,position', filters, order: [{ column: 'impressions', ascending: false }, { column: 'query' }], limit: Math.min(o.limit ?? PAGE, PAGE),
  });
  return rows.map((r) => ({ ...r, position: Number(r.position) }));
}
