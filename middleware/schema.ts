import { DIRECT_MANUFACTURER_TEXT } from './labels/directManufacturer';
import { Lang, SITE_BASE, DEFAULT_IMAGE, ServiceId } from './types';
import { t } from './i18n';
import { SERVICES } from './services';
import { localizedPath } from './slugs';
import { COMPANY } from './company';
import { serviceHeroPhoto } from './servicePhotos';
import { authorPerson } from './author';

// One Organization node per page (rebuild Phase 2 item 3). Every other node points at it by @id instead of
// repeating a second Organization object (provider of a Service, publisher of an Article, mainEntity of About).
export const ORGANIZATION_ID = `${SITE_BASE}/#organization`;
const ORG_REF = { '@id': ORGANIZATION_ID };

/**
 * The Organization node: confirmed legal facts only (middleware/company.ts, docs/rebuild/FACTS.md). No lead time
 * (F-08 removed, unconfirmed), no sameAs (no confirmed public profiles), no ratings or certifications.
 */
export function organizationObject(): Record<string, unknown> {
  return {
    '@type': 'Organization',
    '@id': ORGANIZATION_ID,
    name: COMPANY.name,
    legalName: COMPANY.legalName,
    url: SITE_BASE,
    logo: { '@type': 'ImageObject', url: `${SITE_BASE}/logo.png` },
    // Same wording as the About page (work order Phase 5.4 and 6.2).
    description: DIRECT_MANUFACTURER_TEXT.en,
    address: {
      '@type': 'PostalAddress',
      streetAddress: COMPANY.streetAddress,
      postalCode: COMPANY.postalCode,
      addressLocality: COMPANY.locality,
      addressRegion: COMPANY.region,
      addressCountry: COMPANY.country,
    },
    vatID: COMPANY.vatId,
    identifier: { '@type': 'PropertyValue', propertyID: 'GEMI', value: COMPANY.gemi },
    telephone: COMPANY.telephone,
    email: COMPANY.email,
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'sales',
      telephone: COMPANY.telephone,
      email: COMPANY.email,
      areaServed: 'Europe',
    },
    areaServed: { '@type': 'Place', name: 'Europe' },
  };
}

export function organizationSchema(): string {
  return JSON.stringify({ '@context': 'https://schema.org', ...organizationObject() });
}

const AREA_SERVED = { '@type': 'Place', name: 'Europe' };

export function breadcrumbSchema(lang: Lang, items: { name: string; path: string }[]): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: `${SITE_BASE}${item.path}`,
    })),
  });
}

export function itemListSchema(items: { name: string; url: string }[]): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      url: item.url,
    })),
  });
}

export function serviceSchema(lang: Lang, serviceId: ServiceId): string {
  const svc = SERVICES[serviceId];
  const name = t(lang, `service_${svc.translationKey}_hero_title`, svc.id);
  const description = t(lang, `service_${svc.translationKey}_hero_subtitle`, '') ||
    t(lang, `seo_${svc.seoKeyBase}_description`, '');
  const detailUrl = `${SITE_BASE}${localizedPath(lang, 'service-detail', serviceId)}`;

  // i18n fallback (no service_pages row): no offer catalog, because the fallback capability strings carry
  // unconfirmed tolerance claims (rule 8). No Offer either: there is no price and no stock.
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Service',
    name,
    serviceType: name,
    description,
    provider: ORG_REF,
    areaServed: AREA_SERVED,
    url: detailUrl,
    // SEO audit Phase 5.4: the own hero photo, never the old stock picture (none for 3D printing).
    ...(serviceHeroPhoto(serviceId) ? { image: `${SITE_BASE}${serviceHeroPhoto(serviceId)!.src}` } : {}),
    inLanguage: lang,
  });
}

interface ServicePageRowLite {
  h1: string;
  meta_description: string;
  faq?: Array<{ question: string; answer: string }>;
  capabilities?: Array<{ label: string; detail?: string }> | null;
}

export function serviceSchemaFromRow(row: ServicePageRowLite, canonicalUrl: string, lang: Lang, image?: string): string {
  const subProcesses = (Array.isArray(row.capabilities) ? row.capabilities : [])
    .filter((c) => c && typeof c.label === 'string' && c.label.trim() !== '');
  const base: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: row.h1,
    serviceType: row.h1,
    description: row.meta_description,
    provider: ORG_REF,
    areaServed: AREA_SERVED,
    url: canonicalUrl,
    inLanguage: lang,
    // SEO audit Phase 5.4: the page's own hero photo (none for 3D printing, which has no own photo yet).
    ...(image ? { image } : {}),
  };
  if (subProcesses.length) {
    base.hasOfferCatalog = {
      '@type': 'OfferCatalog',
      name: row.h1,
      itemListElement: subProcesses.map((c) => ({
        '@type': 'Offer',
        itemOffered: {
          '@type': 'Service',
          name: c.label,
          ...(c.detail ? { description: c.detail } : {}),
        },
      })),
    };
  }
  return JSON.stringify(base);
}

export function faqPageSchemaFromRow(faq: Array<{ question: string; answer: string }> | undefined): string | null {
  const items = (faq ?? []).filter((f) => f && f.question && f.answer);
  if (items.length === 0) return null;
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  });
}

interface ContentPageRowLite {
  language: string;
  title: string;
  meta_description: string;
  schema_type?: string | null;
  structured_data?: {
    contactPoints?: Array<Record<string, unknown>>;
    organization?: Record<string, unknown>;
    website?: Record<string, unknown>;
  } | null;
}

// Page types a content_pages row may ask for. Anything else (including "Organization", which would add a second
// Organization node) falls back to WebPage.
const PAGE_TYPES = new Set(['WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'FAQPage', 'ItemPage']);

export function contentPageSchemaFromRow(row: ContentPageRowLite, canonicalUrl: string): string {
  const type = row.schema_type && PAGE_TYPES.has(row.schema_type) ? row.schema_type : 'WebPage';
  const base: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': type,
    name: row.title,
    description: row.meta_description,
    url: canonicalUrl,
    inLanguage: row.language,
    isPartOf: {
      '@type': 'WebSite',
      name: 'Microns Hub',
      url: SITE_BASE,
    },
  };

  // About and Contact point at the page's single Organization node (emitted by the handler on every page), which
  // already carries the confirmed address, phone and e-mail. structured_data.organization / contactPoints from the
  // row are not copied: they would form a second Organization and may hold unconfirmed claims.
  if (type === 'AboutPage' || type === 'ContactPage') base.mainEntity = ORG_REF;

  return JSON.stringify(base);
}

/**
 * WebSite node of the home page. No SearchAction: the site has no /search route (rebuild Phase 2 item 3).
 * Only name/alternateName/description overrides of content_pages.home.structured_data.website are honoured.
 */
export function websiteSchemaFromRow(row: ContentPageRowLite | null): string {
  const override = row?.structured_data?.website || {};
  const allowed: Record<string, unknown> = {};
  for (const key of ['name', 'alternateName', 'description']) {
    if (typeof override[key] === 'string') allowed[key] = override[key];
  }
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Microns Hub',
    url: SITE_BASE,
    inLanguage: row?.language || 'en',
    publisher: ORG_REF,
    ...allowed,
  });
}

/**
 * Article node. headline is the article title (not the meta title with a brand suffix); author is a Person when the
 * row names one, else the Organization; image only when the article has a real image (never the logo or the
 * default share image); dateModified is the row's updated_at (created_at when missing).
 */
export function articleSchema(params: {
  lang: Lang; headline: string; description: string;
  createdAt: string; updatedAt: string | null; image: string | null; url: string;
  authorName?: string | null;
  section?: string | null;
  /** Words of the body (SEO work order 2026-12-15, Phase 5.4). */
  wordCount?: number;
  /** The outbound sources of the body (middleware/articleExtras.ts articleSources). */
  citations?: ReadonlyArray<{ href: string; publisher: string; title: string }>;
}): string {
  const out: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: params.headline,
    description: params.description,
    inLanguage: params.lang,
    datePublished: params.createdAt,
    dateModified: params.updatedAt || params.createdAt,
    // Named author on every article (owner request 18-19 Dec 2026): Person with the LinkedIn profile as url/sameAs.
    author: params.authorName ? { '@type': 'Person', name: params.authorName } : { ...authorPerson(), worksFor: ORG_REF },
    publisher: ORG_REF,
    mainEntityOfPage: params.url,
  };
  if (params.section) out.articleSection = params.section;
  if (params.wordCount && params.wordCount > 0) out.wordCount = params.wordCount;
  if (params.citations && params.citations.length > 0) {
    out.citation = params.citations.map((c) => ({
      '@type': 'CreativeWork',
      url: c.href,
      ...(c.title ? { name: c.title } : {}),
      ...(c.publisher ? { publisher: { '@type': 'Organization', name: c.publisher } } : {}),
    }));
  }
  if (params.image && params.image !== DEFAULT_IMAGE && !/\/logo\d*\.png$/.test(params.image)) out.image = params.image;
  return JSON.stringify(out);
}

/**
 * CollectionPage of a blog listing (index or category page, rebuild Phase 2 item 8): the page itself with its
 * articles of this page as an ItemList, part of the site, published by the Organization.
 */
export function collectionPageSchema(params: {
  lang: Lang; name: string; description: string; url: string;
  items: { name: string; url: string }[];
}): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: params.name,
    description: params.description,
    url: params.url,
    inLanguage: params.lang,
    isPartOf: { '@type': 'WebSite', name: 'Microns Hub', url: SITE_BASE },
    publisher: ORG_REF,
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: params.items.map((item, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: item.name,
        url: item.url,
      })),
    },
  });
}

/**
 * TechArticle node of a material page (SEO audit Phase 5.4): headline, description, the material it is about, the
 * company as author and publisher. No dates: the pages are static text without a recorded edit date.
 */
export function materialTechArticleSchema(input: { lang: Lang; headline: string; description: string; url: string; about: string; image?: string }): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: input.headline,
    description: input.description,
    inLanguage: input.lang,
    url: input.url,
    mainEntityOfPage: input.url,
    about: { '@type': 'Thing', name: input.about },
    author: ORG_REF,
    publisher: ORG_REF,
    ...(input.image ? { image: input.image } : {}),
  });
}

/**
 * Service node of a service sub-page (SEO work order Phase 6.2): the process as a Service offered by the
 * Organization, linked to its parent service page with isRelatedTo. No offer, price or rating.
 */
export function serviceSubSchema(input: { lang: Lang; name: string; description: string; url: string; parentName: string; parentUrl: string; image?: string }): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: input.name,
    serviceType: input.name,
    description: input.description,
    provider: ORG_REF,
    areaServed: AREA_SERVED,
    url: input.url,
    isRelatedTo: { '@type': 'Service', name: input.parentName, url: input.parentUrl },
    ...(input.image ? { image: input.image } : {}),
    inLanguage: input.lang,
  });
}
