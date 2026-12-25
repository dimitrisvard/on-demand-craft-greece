// What the website covers or is about to cover (roadmap WP 7.1): the titles a new topic must not repeat.

import tools from '../../../../middleware/tools/i18n/en.json';
import { TOOL_SLUGS, type ToolId } from '../../../../middleware/tools/slugs';
import { readFlag } from '../agents/flags';
import { studyGroups } from '../case-studies/articles';
import { selectAll } from '../content/paged';
import type { Db, Row } from '../db/postgrest';
import type { OpsEnv } from '../env';
import type { EmbedUsage, LlmMeta, Ports } from '../ports/index';
import { searchSite } from '../site-index/search';
import type { SiteVectors } from '../site-index/vectors';

/** Calculators count whether they are switched on or not: the page exists in the build. */
export const TOOL_TITLES: readonly string[] = Object.entries(tools.tools as Record<string, { title: string; h1: string }>).flatMap(([id, t]) => [t.title, t.h1, (TOOL_SLUGS[id as ToolId]?.en ?? '').replace(/-/g, ' ')]).filter(Boolean);

/** English articles (published and drafts) by title and slug, queued titles, earlier proposals, calculators. Without case studies: these
 *  titles go to a model, and a study's can name the customer. */
export async function existingTitles(db: Db, o: { except_draft?: string } = {}): Promise<string[]> {
  const studies = await studyGroups(db);
  const articles = (await selectAll<Row & { id: string; translation_id: string | null; title: string; slug: string }>(db, 'articles', { columns: 'translation_id,title,slug', filters: [['language', 'eq', 'en']] })).filter((a) => !studies.has(a.translation_id ?? ''));
  const queued = await selectAll<Row & { id: string; title: string }>(db, 'article_titles', { columns: 'title' });
  const proposed = await selectAll<Row & { id: string; body: string }>(db, 'drafts', { columns: 'body', filters: [['channel', 'eq', 'article_topic']] });
  return [
    ...articles.flatMap((a) => [a.title, a.slug.replace(/-/g, ' ')]),
    ...queued.map((t) => t.title),
    ...proposed.filter((d) => d.id !== o.except_draft).map((d) => d.body),
    ...TOOL_TITLES,
  ].map((t) => t.trim()).filter(Boolean);
}

/** From this score on a page of the search index is about the same subject. */
export const SAME_PAGE_SCORE = 0.8;

export type NearestPage = { url: string; title: string; score: number };

/** The nearest article or calculator page by the search index; null when the index is off, empty or not reachable. */
export async function nearestPage(env: OpsEnv, ports: Pick<Ports, 'db' | 'embed'>, vectors: () => SiteVectors, title: string, meta: LlmMeta, bill: (u: EmbedUsage) => void): Promise<NearestPage | null> {
  if (!(await readFlag(env, 'agent.site_index')).enabled) return null;
  try {
    const { hits, usage } = await searchSite({ db: ports.db, embed: ports.embed, vectors: vectors() }, { question: title, lang: 'en', topK: 5 }, meta);
    bill(usage);
    const best = hits.filter((h) => /\/(?:blog|tools)\//.test(h.url)).sort((a, b) => b.score - a.score)[0];
    return best ? { url: best.url, title: best.title, score: best.score } : null;
  } catch {
    return null;
  }
}
