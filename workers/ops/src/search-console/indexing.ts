// Which of our pages Google has in its index (roadmap WP 7.2).
//
// The list of pages is what the sitemap would hold now (content/sitemap-xml.ts): static, material and category pages,
// the calculators that are live (content/live-tools.ts) and the published articles. gsc_monitored_urls is not used: it lacks the static pages and keeps articles that are gone.
// Google's API has no list of indexed pages, only
// one question per address (URL Inspection: 2,000 a day and 600 a minute per site,
// developers.google.com/webmaster-tools/limits, read 24 Dec 2026), so a part of the pages is asked every week, never
// asked ones first, and the answers stay in gsc_inspection_cache.
//
// A page counts as
//   indexed       it was shown in Google search in the period, or Google's last answer was PASS
//   not indexed   Google's last answer was something else; the reason is Google's own wording
//   not checked   never shown and never asked

import type { ToolId } from '../../../../middleware/tools/slugs';
import type { SearchSummary } from '../../../shared/src/business/search-report';
import type { Db, Filter } from '../db/postgrest';
import { selectAll } from '../content/paged';
import { SITEMAP_ARTICLE_COLUMNS, sitemapUrls, sortLikeLive, type SitemapArticle } from '../content/sitemap-xml';
import { ownPath, refusal, type SearchPort } from './figures';

export const INSPECT_CHUNK = 50;
const PARALLEL = 5;
const REASONS_MAX = 8;
const EXAMPLES_MAX = 15;
const PAGE = 1000;

interface Checked extends Record<string, unknown> {
  url: string;
  indexing_state: string | null;
  coverage_state: string | null;
  inspected_at: string;
}

async function checkedPages(db: Db): Promise<Map<string, Checked>> {
  const out = new Map<string, Checked>();
  let last: string | null = null;
  for (;;) {
    const filters: Filter[] = last === null ? [] : [['url', 'gte', last]];
    const rows: Checked[] = await db.select<Checked>('gsc_inspection_cache', { columns: 'url,indexing_state,coverage_state,inspected_at', filters, order: [{ column: 'url' }], limit: PAGE });
    for (const r of rows) out.set(r.url, r);
    if (rows.length < PAGE || rows[rows.length - 1].url === last) return out;
    last = rows[rows.length - 1].url;
  }
}

async function sitePages(db: Db, siteOrigin: string, tools: readonly ToolId[]): Promise<string[]> {
  const articles = await selectAll<SitemapArticle & { id: string }>(db, 'articles', { columns: SITEMAP_ARTICLE_COLUMNS, filters: [['status', 'eq', 'published']] });
  return sitemapUrls(sortLikeLive(articles), siteOrigin.replace(/\/+$/, ''), tools);
}

/** The addresses to ask Google about now: not shown in the period; never asked, then the oldest answers. */
export async function inspectionPlan(db: Db, shown: ReadonlySet<string>, siteOrigin: string, tools: readonly ToolId[], limit: number): Promise<string[]> {
  if (limit <= 0) return [];
  const checked = await checkedPages(db);
  const at = (url: string) => checked.get(url)?.inspected_at ?? '';
  return (await sitePages(db, siteOrigin, tools))
    .filter((url) => {
      const path = ownPath(url, siteOrigin);
      return path !== null && !shown.has(path);
    })
    .sort((a, b) => at(a).localeCompare(at(b)))
    .slice(0, limit);
}

/** Asks Google and keeps the answers. Stops at the first refusal: the rest waits for the next week. An address whose
 *  question fails is left out, never repeated. */
export async function inspectPages(db: Db, gsc: SearchPort, urls: readonly string[]): Promise<{ checked: number; stopped: boolean }> {
  let checked = 0;
  let stopped = false;
  for (let i = 0; i < urls.length && !stopped; i += PARALLEL) {
    const rows = (await Promise.all(urls.slice(i, i + PARALLEL).map(async (url) => {
      try {
        return gsc.inspectionRow(url, await gsc.inspectUrl(url));
      } catch (e) {
        const state = refusal(e);
        if (state !== null && state !== 'unavailable') stopped = true;
        return null;
      }
    }))).filter((r): r is Record<string, unknown> => r !== null);
    if (rows.length > 0) await db.insert('gsc_inspection_cache', rows, { onConflict: ['url'], ignoreDuplicates: false });
    // A whole group without an answer: Google is not there.
    else stopped = true;
    checked += rows.length;
  }
  return { checked, stopped };
}

export async function indexSummary(db: Db, shown: ReadonlySet<string>, siteOrigin: string, tools: readonly ToolId[], checkedNow: number): Promise<SearchSummary['index']> {
  const checked = await checkedPages(db);
  const reasons = new Map<string, number>();
  const out: Checked[] = [];
  let known = 0;
  let indexed = 0;
  let notChecked = 0;
  for (const url of await sitePages(db, siteOrigin, tools)) {
    known++;
    const path = ownPath(url, siteOrigin);
    const c = checked.get(url);
    if ((path !== null && shown.has(path)) || c?.indexing_state === 'PASS') indexed++;
    else if (!c) notChecked++;
    else {
      out.push(c);
      const reason = c.coverage_state ?? 'No reason given';
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    }
  }
  return {
    known,
    indexed,
    not_indexed: out.length,
    not_checked: notChecked,
    checked_now: checkedNow,
    reasons: [...reasons].map(([reason, pages]) => ({ reason, pages })).sort((a, b) => b.pages - a.pages || a.reason.localeCompare(b.reason)).slice(0, REASONS_MAX),
    examples: out.sort((a, b) => b.inspected_at.localeCompare(a.inspected_at)).slice(0, EXAMPLES_MAX).map((c) => ({ page: ownPath(c.url, siteOrigin) ?? c.url, reason: c.coverage_state ?? 'No reason given' })),
  };
}
