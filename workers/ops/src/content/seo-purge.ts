// Best-effort deletion of the SEO cache entries that a newly published article makes stale (KV SEO_CACHE, the
// namespace microns-site reads; key format "seo:v1:<kind>:<parts>" of workers/site/src/seo/cache.ts).
//
// Rules
//   - Keys: seo:v1:list:<lang> (recent articles of a language) and seo:v1:translations:<translation_id>.
//   - pageCacheKeys(): the entries behind one page of the site, for a repair that must show at once (roadmap WP 1.6). The
//     sources that a page reads are those of handleSeo() in workers/site/src/seo/handler.ts.
//   - Never throws: a missing binding or a KV error is counted, not raised (per-isolate copies expire on their own
//     1 h TTL, so staleness never exceeds today's).

import type { ParsedRoute } from '../../../../middleware/types';

export const SEO_KV_PREFIX = 'seo:v1';

export function listKey(lang: string): string {
  return `${SEO_KV_PREFIX}:list:${lang}`;
}

export function translationsKey(translationId: string): string {
  return `${SEO_KV_PREFIX}:translations:${translationId}`;
}

/** slugs: what the page's row is stored under (content_pages slug and localized_slug; translation_id of an article).
 *  A page that is built from code alone has no entry. */
export function pageCacheKeys(route: ParsedRoute, slugs: { translation_id?: string | null; content?: readonly string[] } = {}): string[] {
  const { lang } = route;
  const key = (kind: string, ...parts: string[]) => [SEO_KV_PREFIX, kind, lang, ...parts].join(':');
  const lists = [listKey(lang), `${SEO_KV_PREFIX}:enidx:en`];
  switch (route.type) {
    case 'blog-article':
      return [key('article', route.blogSlug ?? ''), ...(slugs.translation_id ? [translationsKey(slugs.translation_id)] : []), ...lists];
    case 'blog-index':
    case 'blog-category':
      return lists;
    case 'homepage':
      return [key('cp', 'home'), ...lists];
    case 'services-index':
      return [key('sp', 'index'), key('splist')];
    case 'service-detail':
      return [key('sp', route.serviceId ?? ''), ...lists];
    case 'content-page':
      return [route.contentSlug ?? '', ...(slugs.content ?? [])].flatMap((s) => [key('cp', s), `${SEO_KV_PREFIX}:cpalt:${s}`]);
    default:
      return [];
  }
}

export interface PurgeResult {
  deleted: number;
  failed: number;
  configured: boolean;
}

export async function purgeSeoKeys(kv: KVNamespace | undefined, keys: readonly string[]): Promise<PurgeResult> {
  const unique = [...new Set(keys)];
  if (!kv) return { deleted: 0, failed: 0, configured: false };
  let deleted = 0;
  let failed = 0;
  for (const key of unique) {
    try {
      await kv.delete(key);
      deleted++;
    } catch {
      failed++;
    }
  }
  return { deleted, failed, configured: true };
}
