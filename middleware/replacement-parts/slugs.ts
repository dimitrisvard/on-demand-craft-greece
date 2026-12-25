// Address of the page "Part no longer available?" (roadmap WP 10.7): /{lang}/<slug>, the slug in the language of the page.
// While site.replacement_parts is off the page is a 404 and in no sitemap, hreflang or menu. No imports besides types.
import type { Lang } from '../types';

/** lastmod in the sitemap (the page has no database row): bump it when the texts change. */
export const REPLACEMENT_LASTMOD = '2026-12-25';

export const REPLACEMENT_SLUGS: Readonly<Record<Lang, string>> = {
  en: 'replacement-parts', de: 'ersatzteile-fertigen', fr: 'pieces-de-rechange', es: 'recambios-descatalogados', it: 'ricambi-fuori-produzione',
  nl: 'vervangende-onderdelen', pl: 'czesci-zamienne', pt: 'pecas-de-substituicao', sv: 'utgangna-reservdelar', da: 'udgaaede-reservedele',
  fi: 'varaosat', nb: 'utgatte-reservedeler', hu: 'potalkatreszek', cs: 'nahradni-dily',
};

export const replacementPath = (lang: Lang): string => `/${lang}/${REPLACEMENT_SLUGS[lang]}`;
export const isReplacementSlug = (lang: string, slug: string): boolean => (REPLACEMENT_SLUGS as Readonly<Record<string, string>>)[lang] === slug;

/** The page in another language, for the language switcher; null when the path is not this page. */
export function translateReplacementPath(pathname: string, to: Lang): string | null {
  const m = /^\/([a-z]{2})\/([^/]+)\/?$/.exec(pathname);
  return m && isReplacementSlug(m[1], m[2]) ? replacementPath(to) : null;
}
