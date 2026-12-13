// Document titles shared by the Worker (middleware/meta.ts, workers/site/src/seo/handler.ts) and the React pages
// (rebuild Phase 2 item 2: the Worker is the one source of head tags; React only sets document.title on client
// navigation, and it must be the same string the Worker sends). Fallback titles come from the per-language table
// middleware/labels/page-meta.json (Phase 2 item 4), not from the translation files, so the Worker and React agree
// without a translation merge.
import type { ServiceId } from './types';
import { pageMetaTitle, type PageMetaId } from './labels/pageMetaLabels';

export const BRAND = 'Microns Hub';

export function withBrand(title: string): string {
  return title.includes(BRAND) ? title : `${title} | ${BRAND}`;
}

export type StaticTitleType =
  | 'homepage' | 'services-index' | 'industries' | 'blog-index'
  | 'about' | 'contact' | 'quote' | 'our-work';

const STATIC_TITLE_IDS: Record<StaticTitleType, PageMetaId> = {
  'homepage': 'home', 'services-index': 'services-index', 'industries': 'industries', 'blog-index': 'blog',
  'about': 'about', 'contact': 'contact', 'quote': 'quote', 'our-work': 'our-work',
};

/**
 * Title of a page that has no database row (or whose row is missing). Same text as the row title written by
 * workers/ops/migrations/0003_rebuild_meta_positioning.sql (middleware/labels/page-meta.json), so the fallback and
 * the row agree; the blog index and the quote page have no row and always use it.
 */
export function staticPageTitle(type: StaticTitleType, lang: string): string {
  return pageMetaTitle(STATIC_TITLE_IDS[type], lang);
}

/** Title of a content page (education, legal notice, privacy policy ...) whose row is missing. */
export function contentFallbackTitle(slug: PageMetaId, lang: string): string {
  return pageMetaTitle(slug, lang);
}

/** Title of a service page without a service_pages row. */
export function serviceFallbackTitle(serviceId: ServiceId, lang: string): string {
  return pageMetaTitle(serviceId, lang);
}

/** Title of a page backed by a content_pages or service_pages row: the row title with the brand appended once. */
export function rowTitle(title: string): string {
  return withBrand(title);
}

/** Title of a blog article: the meta title when set, else the article title (as the Worker has always sent it). */
export function articleDocumentTitle(article: { meta_title?: string | null; title: string }): string {
  return article.meta_title || article.title;
}

/**
 * Title of page N of a paginated listing (blog index, blog category): " (Page N)" before the brand suffix, so every
 * page of the listing has its own title. Page 1 keeps the plain title.
 */
export function pagedTitle(title: string, page: number, pageWord: string): string {
  if (page <= 1) return title;
  const suffix = ` | ${BRAND}`;
  const marker = ` (${pageWord} ${page})`;
  return title.endsWith(suffix) ? `${title.slice(0, -suffix.length)}${marker}${suffix}` : `${title}${marker}`;
}
