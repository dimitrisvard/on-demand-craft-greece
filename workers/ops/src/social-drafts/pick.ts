// Which article is drafted next, and in which format (roadmap WP 7.3).
//
// Rules
//   - The source is the published English articles without case studies (their consent covers the website only, case-studies/articles.ts). social_stories holds what was used: an article is used
//     once per format, for ever.
//   - The newest article that was never used comes first, so a new article is drafted soon after it appears and older ones
//     fill the days without one. New counts from published_at, which is set when a stored draft is published
//     (data-plane/functions/content.ts, article-review.ts); without it the article was published when it was created. When every article was used, the one used longest ago comes in a format it had not yet.
//   - The formats take turns: the one after the format of the last story. Only an article that already had this format, or
//     has no numbers for the numbers graphic, moves to the next one.
//   - Nothing left = no candidate, so no model call and no card.
//   - value.per_week (1 to 7, default 7) spreads its days evenly over seven.

import { hasUnconfirmedClaim } from '../../../../middleware/labels/claimFilter';
import { studyGroups } from '../case-studies/articles';
import { selectAll } from '../content/paged';
import type { Db } from '../db/postgrest';
import { FORMAT_LIST, usableSlug, type Format } from './formats';

export interface Candidate {
  id: string;
  slug: string;
  title: string;
  /** The formats it may still have, the preferred one first. */
  formats: Format[];
}

export function perWeek(value: Record<string, unknown>): number {
  const n = value.per_week;
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(7, Math.max(1, Math.round(n))) : 7;
}

/** Whether a date ('YYYY-MM-DD') is one of the n days of its seven. */
export function isDue(date: string, n: number): boolean {
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
  return Math.floor(((day + 1) * n) / 7) > Math.floor((day * n) / 7);
}

/** The formats in turn, beginning with the one after `last`. */
export function rotation(last: string | null): Format[] {
  const from = FORMAT_LIST.indexOf(last as Format) + 1;
  return [...FORMAT_LIST.slice(from), ...FORMAT_LIST.slice(0, from)];
}

export interface ArticleRow { id: string; slug: string; title: string; created_at: string | null; published_at?: string | null }
export interface StoryRow { id: string; article_id: string; format: string; created_at: string }

const time = (iso: string | null): number => Date.parse(iso ?? '') || 0;
const appeared = (a: ArticleRow): number => time(a.published_at ?? a.created_at);

export function rank(articles: readonly ArticleRow[], stories: readonly StoryRow[]): Candidate[] {
  const used = new Map<string, { formats: Set<string>; last: number }>();
  let last: StoryRow | null = null;
  for (const s of stories) {
    if (!last || time(s.created_at) > time(last.created_at)) last = s;
    const u = used.get(s.article_id) ?? { formats: new Set<string>(), last: 0 };
    u.formats.add(s.format);
    u.last = Math.max(u.last, time(s.created_at));
    used.set(s.article_id, u);
  }
  const turn = rotation(last?.format ?? null);
  return articles
    .filter((a) => usableSlug(a.slug) && a.title.trim() !== '' && !hasUnconfirmedClaim(a.title))
    .map((a) => ({ a, last: used.get(a.id)?.last ?? 0, formats: turn.filter((f) => !used.get(a.id)?.formats.has(f)) }))
    .filter((c) => c.formats.length > 0)
    .sort((x, y) => x.last - y.last || appeared(y.a) - appeared(x.a) || x.a.id.localeCompare(y.a.id))
    .map(({ a, formats }) => ({ id: a.id, slug: a.slug, title: a.title.trim(), formats }));
}

export async function candidates(db: Db): Promise<Candidate[]> {
  const articles = await selectAll<ArticleRow & { translation_id: string | null } & Record<string, unknown>>(db, 'articles', { columns: 'id,translation_id,slug,title,created_at,published_at', filters: [['status', 'eq', 'published'], ['language', 'eq', 'en']] });
  const stories = await selectAll<StoryRow & Record<string, unknown>>(db, 'social_stories', { columns: 'id,article_id,format,created_at' });
  const studies = await studyGroups(db);
  return rank(articles.filter((a) => !studies.has(a.translation_id ?? '')), stories);
}
