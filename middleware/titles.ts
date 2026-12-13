// Document titles shared by the Worker (middleware/meta.ts, workers/site/src/seo/handler.ts) and the React pages
// (rebuild Phase 2 item 2: the Worker is the one source of head tags; React only sets document.title on client
// navigation, and it must be the same string the Worker sends). No i18n import here: callers pass their own
// translate function (middleware/i18n.ts t() on the Worker, i18next t() in React), both read the same
// src/locales/<lang>/translation.json files and both fall back to English, then to the inline default.
import { SERVICES } from './services';
import type { ServiceId } from './types';
import { homeCopy, type Translate } from './labels/homeLabels';

export const BRAND = 'Microns Hub';

export function withBrand(title: string): string {
  return title.includes(BRAND) ? title : `${title} | ${BRAND}`;
}

export type StaticTitleType =
  | 'homepage' | 'services-index' | 'industries' | 'blog-index'
  | 'about' | 'contact' | 'quote' | 'our-work';

/** Title of a page that has no database row (or whose row is missing): i18n key plus English default. */
export function staticPageTitle(type: StaticTitleType, t: Translate): string {
  switch (type) {
    case 'homepage': return withBrand(homeCopy(t).h1);
    case 'services-index': return withBrand(t('seo_services_title', 'Manufacturing Services'));
    case 'industries': return withBrand(t('seo_industries_title', 'Industries We Serve'));
    case 'blog-index': return withBrand(t('blog_title', 'Blog'));
    case 'about': return withBrand(t('seo_about_title', 'About Us'));
    case 'contact': return withBrand(t('seo_contact_title', 'Contact Us'));
    case 'quote': return withBrand(t('seo_quote_title', 'Get a Manufacturing Quote'));
    case 'our-work': return withBrand(t('seo_our_work_title', 'Our Work'));
  }
}

/** Title of a service page without a service_pages row (i18n fallback). */
export function serviceFallbackTitle(serviceId: ServiceId, t: Translate): string {
  const svc = SERVICES[serviceId];
  return withBrand(t(`seo_${svc.seoKeyBase}_title`, t(`service_${svc.translationKey}_hero_title`, svc.id)));
}

/** Title of a page backed by a content_pages or service_pages row: the row title with the brand appended once. */
export function rowTitle(title: string): string {
  return withBrand(title);
}

/** Title of a blog article: the meta title when set, else the article title (as the Worker has always sent it). */
export function articleDocumentTitle(article: { meta_title?: string | null; title: string }): string {
  return article.meta_title || article.title;
}
