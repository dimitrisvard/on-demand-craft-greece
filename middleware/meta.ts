import { t } from './i18n';
import { Lang, PageMeta, ParsedRoute, DEFAULT_IMAGE } from './types';
import { BRAND, withBrand, staticPageTitle, serviceFallbackTitle } from './titles';
import { pageMetaDescription } from './labels/pageMetaLabels';
import { SERVICES } from './services';
import { labelsFor, serviceHeadMeta } from './labels/servicePageLabels';

// Titles come from middleware/titles.ts, which the React pages use too (same string on client navigation).
// Fallback titles and descriptions (no database row, or no row exists for the page: blog index, quote) come from
// middleware/labels/page-meta.json, the same text the rows carry since migration 0003 (Phase 2 item 4).

interface ServicePageMetaOverride {
  title: string;
  meta_description: string;
}

/**
 * Builds localized <head> metadata for a parsed route from the per-language table
 * middleware/labels/page-meta.json (validated by scripts/rebuild/validate-meta.mjs).
 *
 * For services-index and service-detail, a Supabase service_pages row may be
 * passed as a second argument; its title / meta_description take precedence
 * over the table. Callers that don't have the row pass undefined and the
 * table text applies.
 */
export function getMeta(route: ParsedRoute, servicePage?: ServicePageMetaOverride | null): PageMeta {
  const { lang, type } = route;

  if (servicePage && (type === 'services-index' || type === 'service-detail')) {
    // Rule 8 filter on the row's title and description (shared with the React pages).
    const head = serviceHeadMeta(type === 'services-index' ? 'index' : route.serviceId!, servicePage, labelsFor(lang),
      (k, d) => t(lang, k, d));
    if (head) {
      return {
        title: withBrand(head.title),
        description: head.description,
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };
    }
  }

  switch (type) {
    case 'homepage':
      return {
        title: staticPageTitle('homepage', lang),
        description: pageMetaDescription('home', lang),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'services-index':
      return {
        title: staticPageTitle('services-index', lang),
        description: pageMetaDescription('services-index', lang),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'service-detail': {
      return {
        title: serviceFallbackTitle(route.serviceId!, lang),
        description: pageMetaDescription(route.serviceId!, lang),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };
    }

    case 'industries':
      return {
        title: staticPageTitle('industries', lang),
        description: pageMetaDescription('industries', lang),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'blog-index':
      return {
        title: staticPageTitle('blog-index', lang),
        description: pageMetaDescription('blog', lang),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'about':
      return {
        title: staticPageTitle('about', lang),
        description: pageMetaDescription('about', lang),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'contact':
      return {
        title: staticPageTitle('contact', lang),
        description: pageMetaDescription('contact', lang),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'quote':
      return {
        title: staticPageTitle('quote', lang),
        description: pageMetaDescription('quote', lang),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'our-work':
      return {
        title: staticPageTitle('our-work', lang),
        description: pageMetaDescription('our-work', lang),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    default:
      return {
        title: withBrand(BRAND),
        description: pageMetaDescription('home', lang),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };
  }
}
