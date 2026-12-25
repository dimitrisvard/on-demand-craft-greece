import type { ToolId } from './tools/slugs';

export const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'] as const;
export type Lang = typeof LANGUAGES[number];

export const SERVICE_IDS = ['cnc-machining', 'sheet-metal', '3d-printing', 'injection-molding', 'surface-finishes', 'rapid-prototyping'] as const;
export type ServiceId = typeof SERVICE_IDS[number];

// Blog category slugs (rebuild Phase 2 item 8), English in every language; logic in ./blog.ts.
export const BLOG_CATEGORIES = ['cnc-machining', 'casting', 'sheet-metal', 'injection-molding', 'materials-and-surfaces'] as const;
export type BlogCategory = typeof BLOG_CATEGORIES[number];

export type PageType =
  | 'homepage'
  | 'services-index'
  | 'service-detail'
  | 'industries'
  | 'blog-index'
  | 'blog-article'
  | 'blog-category'
  | 'about'
  | 'contact'
  | 'quote'
  | 'our-work'
  | 'content-page'
  | 'cookie-policy'
  | 'terms'
  // Material pages: /{lang}/materials[/<slug>] for the languages of materialLanguages().
  | 'materials-index'
  | 'material-detail'
  // Service sub-pages (SEO work order Phase 6.2): /{lang}/<services>/<parent>/<sub> for serviceSubLanguages().
  | 'service-sub'
  // Calculators (roadmap WP 7.6): /{lang}/tools[/<slug>], live per tool (middleware/tools/slugs.ts).
  | 'tools-index'
  | 'tool-detail'
  // Free drawing check (roadmap WP 10.1): /{lang}/tools/<slug>, live with its own flag (middleware/drawing-check/slugs.ts).
  | 'drawing-check'
  // Bend data for CAD programs (roadmap WP 10.5): /{lang}/tools/<slug> (middleware/bend-data/slugs.ts).
  | 'bend-data'
  // "Part no longer available?" (roadmap WP 10.7): /{lang}/<slug>, live with its flag (middleware/replacement-parts/slugs.ts).
  | 'replacement-parts'
  // For design offices (roadmap WP 10.8): /{lang}/<slug>, live with its flag (middleware/design-offices/slugs.ts).
  | 'design-offices'
  // Supplier enquiry form (roadmap WP 9.5): /{lang}/<slug>, live with its own flag (middleware/supplier-form/slugs.ts).
  | 'supplier-form'
  | 'other';

export const CONTENT_PAGE_SLUGS = [
  'home',
  'industries', 'our-work', 'education',
  'about', 'contact', 'legal-notice', 'privacy-policy',
] as const;
export type ContentPageSlug = typeof CONTENT_PAGE_SLUGS[number];

// IETF-ish og:locale value per supported language. en_US is the Open Graph
// convention for English; other languages use the language-script-region form
// that Facebook / LinkedIn recognize.
export const OG_LOCALE: Record<Lang, string> = {
  en: 'en_US',
  de: 'de_DE',
  fr: 'fr_FR',
  es: 'es_ES',
  it: 'it_IT',
  nl: 'nl_NL',
  pl: 'pl_PL',
  pt: 'pt_PT',
  sv: 'sv_SE',
  da: 'da_DK',
  fi: 'fi_FI',
  nb: 'nb_NO',
  hu: 'hu_HU',
  cs: 'cs_CZ',
};

export interface ParsedRoute {
  lang: Lang;
  type: PageType;
  serviceId?: ServiceId;
  blogSlug?: string;
  blogCategory?: BlogCategory;
  contentSlug?: ContentPageSlug;
  materialSlug?: string;
  /** Service sub-page id (type service-sub; serviceId is its parent). */
  subId?: string;
  pathAfterLang: string;
  /** Only with type 'tool-detail'. */
  toolId?: ToolId;
}

export interface PageMeta {
  title: string;
  description: string;
  ogType: string;
  image: string;
  /** og:image:alt / twitter:image:alt; omitted when unset (SEO audit Phase 5.3). */
  imageAlt?: string;
}

export const SITE_BASE = 'https://www.micronshub.eu';
export const DEFAULT_IMAGE = 'https://www.micronshub.eu/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png';
