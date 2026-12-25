// Address of the page for design offices (roadmap WP 10.8): /{lang}/<slug>, the slug in the language of the page. While
// portal.design_office is off the page is a 404 and in no sitemap, hreflang or menu. No imports besides types.
import type { Lang } from '../types';

/** lastmod in the sitemap (the page has no database row): bump it when the texts change. */
export const DESIGN_OFFICES_LASTMOD = '2026-12-25';

export const DESIGN_OFFICES_SLUGS: Readonly<Record<Lang, string>> = {
  en: 'design-offices', de: 'konstruktionsbueros', fr: 'bureaux-etudes', es: 'oficinas-tecnicas', it: 'studi-di-progettazione',
  nl: 'ingenieursbureaus', pl: 'biura-konstrukcyjne', pt: 'gabinetes-de-projeto', sv: 'konstruktionsbyraer', da: 'ingenioerfirmaer',
  fi: 'suunnittelutoimistot', nb: 'ingeniorfirmaer', hu: 'tervezoirodak', cs: 'konstrukcni-kancelare',
};

export const designOfficesPath = (lang: Lang): string => `/${lang}/${DESIGN_OFFICES_SLUGS[lang]}`;
export const isDesignOfficesSlug = (lang: string, slug: string): boolean => (DESIGN_OFFICES_SLUGS as Readonly<Record<string, string>>)[lang] === slug;

/** The page in another language, for the language switcher; null when the path is not this page. */
export function translateDesignOfficesPath(pathname: string, to: Lang): string | null {
  const m = /^\/([a-z]{2})\/([^/]+)\/?$/.exec(pathname);
  return m && isDesignOfficesSlug(m[1], m[2]) ? designOfficesPath(to) : null;
}
