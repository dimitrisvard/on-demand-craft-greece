// What changes on the website when a case study is published or taken offline (roadmap WP 7.4): the article rows, the SEO
// cache of their pages and the sitemap.

import type { ParsedRoute } from '../../../../middleware/types';
import { isAlreadyExists } from '../agents/ids';
import { pageCacheKeys, purgeSeoKeys } from '../content/seo-purge';
import type { Db } from '../db/postgrest';
import type { OpsEnv } from '../env';

export async function refreshSitemap(env: OpsEnv, now: Date, why: string): Promise<void> {
  if (!env.SITEMAP) return;
  const date = now.toISOString().slice(0, 10);
  const refresh = `case-study-${why}`.slice(0, 40);
  await env.SITEMAP.create({ id: `sitemap-${date}-${refresh}`, params: { date, refresh } }).catch((e: unknown) => {
    if (!isAlreadyExists(e)) throw e;
  });
}

interface PageRow extends Record<string, unknown> { id: string; language: string; slug: string; translation_id: string }

export async function purgePages(env: OpsEnv, rows: readonly PageRow[]): Promise<void> {
  const keys = rows.flatMap((r) => pageCacheKeys({ lang: r.language as ParsedRoute['lang'], type: 'blog-article', blogSlug: r.slug, pathAfterLang: '' }, { translation_id: r.translation_id }));
  const done = await purgeSeoKeys(env.SEO_CACHE, keys);
  if (done.failed > 0) throw new Error('purge_failed');
}

/** Every published language version leaves the website; the number of pages. */
export async function unpublish(env: OpsEnv, db: Db, translationId: string | null): Promise<number> {
  if (!translationId) return 0;
  const rows = await db.select<PageRow>('articles', { columns: 'id,language,slug,translation_id', filters: [['translation_id', 'eq', translationId], ['status', 'eq', 'published']], limit: 50 });
  if (rows.length === 0) return 0;
  await db.update('articles', { status: 'draft' }, { filters: [['translation_id', 'eq', translationId], ['status', 'eq', 'published']] });
  await purgePages(env, rows);
  return rows.length;
}
