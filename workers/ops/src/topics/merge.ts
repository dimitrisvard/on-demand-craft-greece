// The monthly merge list (roadmap WP 7.1): pairs of English articles that answer the same question and are hardly seen, as
// one card with the redirect plan. Flag agent.content_daily, value.topics. No model.
//
// Rules
//   - Nothing is merged or redirected by this code: the card is a plan to hand over (channel article_merge). An approval
//     only records the decision.
//   - A pair needs the same subject by its titles, or searches that show both pages. At least one of the two is weak:
//     fewer than WEAK_IMPRESSIONS in the 28 stored days. Only articles older than 90 days count, and no
//     case studies (case-studies/articles.ts).
//   - The one with more impressions stays; with the same number the older one. A pair is proposed once.
//   - The plan on the card is complete: a pair that no longer fits into the text comes with the next month's card.
//   - Figures come from the stored Search Console rows (the most shown ones); a page without a row counts as 0. Without any
//     stored period there is no list.

import { studyGroups } from '../case-studies/articles';
import { selectAll } from '../content/paged';
import { blogSegment } from '../content/languages';
import { contentFlag, engineSettings, MERGE_AGENT } from '../content/engine';
import { tenantOf } from '../content/flag';
import { DRAFT_BODY_MAX } from '../../../shared/src/business/drafts';
import type { Row } from '../db/postgrest';
import { createDraft } from '../drafts/index';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { latestQueries, type StoredQuery } from '../search-console/figures';
import { overlap, subjectOf } from './duplicates';

export const PAIRS_PER_MONTH = 5;
export const WEAK_IMPRESSIONS = 50;
const MIN_AGE_MS = 90 * 86_400_000;

export interface MergeArticle { id: string; translation_id: string; title: string; slug: string; created_at: string }
export interface MergePair { keep: MergeArticle; drop: MergeArticle; impressions: [keep: number, drop: number]; searches: string[] }

export const pairKey = (a: string, b: string): string => [a, b].sort().join('+');

export function mergePairs(articles: readonly MergeArticle[], figures: readonly StoredQuery[], done: ReadonlySet<string>): MergePair[] {
  const seen = new Map<string, number>();
  const queries = new Map<string, Set<string>>();
  for (const f of figures) {
    seen.set(f.page, (seen.get(f.page) ?? 0) + f.impressions);
    queries.set(f.page, (queries.get(f.page) ?? new Set()).add(f.query));
  }
  const list = articles.map((a) => ({ a, subject: subjectOf(a.title), n: seen.get(`/en/blog/${a.slug}`) ?? 0, q: queries.get(`/en/blog/${a.slug}`) ?? new Set<string>() }));
  const pairs: Array<MergePair & { score: number }> = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [x, y] = [list[i], list[j]];
      if (Math.min(x.n, y.n) >= WEAK_IMPRESSIONS || done.has(pairKey(x.a.id, y.a.id))) continue;
      const o = overlap(x.subject, y.subject);
      const searches = [...x.q].filter((q) => y.q.has(q));
      if (!(o.jaccard >= 0.6 && o.shared >= 3) && !(searches.length > 0 && o.shared >= 2)) continue;
      const [keep, drop] = x.n > y.n || (x.n === y.n && x.a.created_at <= y.a.created_at) ? [x, y] : [y, x];
      pairs.push({ keep: keep.a, drop: drop.a, impressions: [keep.n, drop.n], searches, score: o.jaccard + Math.min(3, searches.length) / 3 });
    }
  }
  const used = new Set<string>();
  const out: MergePair[] = [];
  for (const { score: _score, ...p } of pairs.sort((a, b) => b.score - a.score || a.impressions[1] - b.impressions[1])) {
    if (out.length === PAIRS_PER_MONTH || used.has(p.keep.id) || used.has(p.drop.id)) continue;
    used.add(p.keep.id).add(p.drop.id);
    out.push(p);
  }
  return out;
}

type Version = Row & { id: string; translation_id: string | null; language: string; slug: string };

/** The plan of one pair: every address of the dropped article and where it leads. */
export function redirectPlan(n: number, p: MergePair, versions: readonly Version[]): string {
  const path = (language: string, slug: string): string => `/${language}/${language === 'en' ? 'blog' : blogSegment(language)}/${slug}`;
  const kept = new Map(versions.filter((v) => v.translation_id === p.keep.translation_id).map((v) => [v.language, v.slug]));
  const lines = versions.filter((v) => v.translation_id === p.drop.translation_id).sort((a, b) => (a.language === 'en' ? -1 : b.language === 'en' ? 1 : a.language.localeCompare(b.language)))
    .map((v) => `301 ${path(v.language, v.slug)} -> ${kept.has(v.language) ? path(v.language, kept.get(v.language)!) : path('en', p.keep.slug)}`);
  return [
    `${n}. Keep: ${p.keep.title} (shown ${p.impressions[0]} times in 28 days)`,
    `   Merge into it: ${p.drop.title} (shown ${p.impressions[1]} times)`,
    ...(p.searches.length > 0 ? [`   ${p.searches.length} search(es) show both`] : []),
    ...lines.map((l) => `   ${l}`),
  ].join('\n');
}

export async function runMergeList(env: OpsEnv, ports: Ports, o: { run_id: string; month: string }): Promise<Record<string, unknown>> {
  const { db } = ports;
  if (!engineSettings(await contentFlag(env)).topics) return { skipped: 'flag_off' };
  const figures = await latestQueries(db, { language: 'en' });
  if (figures.length === 0) return { skipped: 'no_figures' };
  const before = new Date(ports.clock.now().getTime() - MIN_AGE_MS).toISOString();
  const studies = await studyGroups(db);
  const articles = (await selectAll<Row & { id: string; translation_id: string | null; title: string; slug: string; created_at: string }>(db, 'articles', { columns: 'translation_id,title,slug,created_at', filters: [['language', 'eq', 'en'], ['status', 'eq', 'published'], ['created_at', 'lt', before]] }))
    .filter((a): a is typeof a & MergeArticle => a.translation_id !== null && !studies.has(a.translation_id));
  const earlier = await selectAll<Row & { id: string; meta: { pairs?: unknown } | null }>(db, 'drafts', { columns: 'meta', filters: [['channel', 'eq', 'article_merge']] });
  const done = new Set(earlier.flatMap((d) => (Array.isArray(d.meta?.pairs) ? d.meta.pairs.map(String) : [])));
  const pairs = mergePairs(articles, figures, done);
  if (pairs.length === 0) return { articles: articles.length, pairs: 0 };
  const versions = await db.select<Version>('articles', { columns: 'id,translation_id,language,slug', filters: [['translation_id', 'in', pairs.flatMap((p) => [p.keep.translation_id, p.drop.translation_id])], ['status', 'eq', 'published']], limit: 500 });
  let body = 'Plan only, nothing changes by itself. For each pair: move what is worth keeping into the first article, then redirect the addresses of the second one.';
  const shown: MergePair[] = [];
  for (const p of pairs) {
    const plan = `\n\n${redirectPlan(shown.length + 1, p, versions)}`;
    if (body.length + plan.length > DRAFT_BODY_MAX) continue;
    body += plan;
    shown.push(p);
  }
  const later = pairs.length - shown.length;
  if (shown.length === 0) return { articles: articles.length, pairs: 0, later };
  await createDraft(env, ports, {
    channel: 'article_merge',
    source: MERGE_AGENT,
    dedupe_key: o.month,
    title: `${shown.length} pair(s) of articles that could become one (${o.month})`,
    body,
    language: 'en',
    target_url: new URL('/dashboard/blog', env.SITE_ORIGIN).href,
    meta: { pairs: shown.map((p) => pairKey(p.keep.id, p.drop.id)) },
    parent_run_id: o.run_id,
    trigger: 'cron',
    tenant_id: tenantOf(env),
  });
  return { articles: articles.length, pairs: shown.length, ...(later > 0 ? { later } : {}) };
}
