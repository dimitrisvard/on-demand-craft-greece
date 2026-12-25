// What changes on the website when a case study is published or taken offline (roadmap WP 7.4): the article rows, the SEO
// cache of their pages, the search index of the website assistant, drafts made from the article, and the sitemap.

import type { ParsedRoute } from '../../../../middleware/types';
import { isAlreadyExists } from '../agents/ids';
import { pageCacheKeys, purgeSeoKeys } from '../content/seo-purge';
import type { Db } from '../db/postgrest';
import { withdrawDraft } from '../drafts/index';
import type { DraftChannel } from '../../../shared/src/business/drafts';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { dropPages, indexedArticles } from '../site-index/sync';
import { makeSiteVectors, type SiteVectors } from '../site-index/vectors';

export async function refreshSitemap(env: OpsEnv, now: Date, why: string): Promise<void> {
  if (!env.SITEMAP) return;
  const date = now.toISOString().slice(0, 10);
  const refresh = `case-study-${why}`.slice(0, 40);
  await env.SITEMAP.create({ id: `sitemap-${date}-${refresh}`, params: { date, refresh } }).catch((e: unknown) => {
    if (!isAlreadyExists(e)) throw e;
  });
}

interface PageRow extends Record<string, unknown> { id: string; language: string; slug: string; translation_id: string; status?: string }

export async function purgePages(env: OpsEnv, rows: readonly PageRow[]): Promise<void> {
  const keys = rows.flatMap((r) => pageCacheKeys({ lang: r.language as ParsedRoute['lang'], type: 'blog-article', blogSlug: r.slug, pathAfterLang: '' }, { translation_id: r.translation_id }));
  const done = await purgeSeoKeys(env.SEO_CACHE, keys);
  if (done.failed > 0) throw new Error('purge_failed');
}

/** Every published language version leaves the website; the number of its pages. The caches of all of them are emptied,
 *  also of those that are a draft by now: an earlier attempt may have stopped between the two steps. The assistant's
 *  search index forgets them now, not at the next nightly run, and drafts about them that wait for a tap are taken back. */
export async function unpublish(env: OpsEnv, ports: Ports, translationId: string | null, vectors: () => SiteVectors = () => makeSiteVectors(env)): Promise<number> {
  const { db } = ports;
  if (!translationId) return 0;
  const rows = await db.select<PageRow>('articles', { columns: 'id,language,slug,translation_id,status', filters: [['translation_id', 'eq', translationId]], limit: 50 });
  if (rows.length === 0) return 0;
  if (rows.some((r) => r.status === 'published')) await db.update('articles', { status: 'draft' }, { filters: [['translation_id', 'eq', translationId], ['status', 'eq', 'published']] });
  await purgePages(env, rows);
  const indexed = await indexedArticles(db, rows.map((r) => r.id));
  if (indexed.length > 0) await dropPages({ db, vectors: vectors(), now: () => ports.clock.now() }, indexed);
  const waiting = await db.select<{ channel: DraftChannel; dedupe_key: string }>('drafts', { columns: 'channel,dedupe_key', filters: [['subject_type', 'eq', 'article'], ['subject_id', 'in', rows.map((r) => r.id)], ['status', 'eq', 'pending']], limit: 100 });
  for (const d of waiting) await withdrawDraft(ports, d.channel, d.dedupe_key, 'The article is offline');
  return rows.length;
}
