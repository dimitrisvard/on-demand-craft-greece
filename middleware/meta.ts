import { t } from './i18n';
import { Lang, PageMeta, ParsedRoute, DEFAULT_IMAGE } from './types';
import { SERVICES } from './services';
import { BRAND, withBrand, staticPageTitle, serviceFallbackTitle } from './titles';
import { QUOTE_DESCRIPTION, ABOUT_DESCRIPTION } from './labels/metaLabels';

// Titles come from middleware/titles.ts, which the React pages use too (same string on client navigation).
const tr = (lang: Lang) => (key: string, fallback: string) => t(lang, key, fallback);

interface ServicePageMetaOverride {
  title: string;
  meta_description: string;
}

/**
 * Builds localized <head> metadata for a parsed route. All strings are pulled
 * from src/locales/<lang>/translation.json (clean UTF-8), replacing the old
 * hardcoded mojibake maps that lived in middleware.ts.
 *
 * For services-index and service-detail, a Supabase service_pages row may be
 * passed as a second argument; its title / meta_description take precedence
 * over the i18n keys. Callers that don't have the row pass undefined and the
 * original i18n-based behavior applies.
 */
export function getMeta(route: ParsedRoute, servicePage?: ServicePageMetaOverride | null): PageMeta {
  const { lang, type } = route;

  if (servicePage && (type === 'services-index' || type === 'service-detail')) {
    return {
      title: withBrand(servicePage.title),
      description: servicePage.meta_description,
      ogType: 'website',
      image: DEFAULT_IMAGE,
    };
  }

  switch (type) {
    case 'homepage':
      return {
        title: staticPageTitle('homepage', tr(lang)),
        description: t(lang, 'home_subtitle',
          'Direct manufacturer of custom parts: CNC machining, sheet metal, 3D printing, injection molding.'),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'services-index':
      return {
        title: staticPageTitle('services-index', tr(lang)),
        description: t(lang, 'seo_services_description',
          'Comprehensive manufacturing solutions including CNC machining, 3D printing, sheet metal fabrication, injection molding, and more.'),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'service-detail': {
      const svc = SERVICES[route.serviceId!];
      return {
        title: serviceFallbackTitle(route.serviceId!, tr(lang)),
        description: t(lang, `seo_${svc.seoKeyBase}_description`,
          t(lang, `service_${svc.translationKey}_hero_subtitle`, '')),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };
    }

    case 'industries':
      return {
        title: staticPageTitle('industries', tr(lang)),
        description: t(lang, 'seo_industries_description',
          'Manufacturing solutions for aerospace, automotive, medical, electronics, and more.'),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'blog-index':
      return {
        title: staticPageTitle('blog-index', tr(lang)),
        description: t(lang, 'blog_subtitle',
          'Insights, news, and technical articles about manufacturing and engineering.'),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'about':
      return {
        title: staticPageTitle('about', tr(lang)),
        // Not seo_about_description: it calls Microns Hub a "platform" with "state-of-the-art facilities" (unconfirmed).
        description: ABOUT_DESCRIPTION[lang] ?? ABOUT_DESCRIPTION.en,
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'contact':
      return {
        title: staticPageTitle('contact', tr(lang)),
        description: t(lang, 'seo_contact_description',
          'Get in touch with Microns Hub. Contact our team for manufacturing inquiries, quotes, and support.'),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'quote':
      return {
        title: staticPageTitle('quote', tr(lang)),
        // Not seo_quote_description: it promises a quote "within 24 hours" (unconfirmed, docs/rebuild/FACTS.md).
        description: QUOTE_DESCRIPTION[lang] ?? QUOTE_DESCRIPTION.en,
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    case 'our-work':
      return {
        title: staticPageTitle('our-work', tr(lang)),
        description: t(lang, 'seo_our_work_description',
          'View our portfolio of manufacturing projects across CNC machining, sheet metal, injection molding, and more.'),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };

    default:
      return {
        title: withBrand(BRAND),
        description: t(lang, 'home_subtitle', ''),
        ogType: 'website',
        image: DEFAULT_IMAGE,
      };
  }
}
