// Address of the free drawing check (roadmap WP 10.1): /{lang}/tools/<slug>, the slug in the language of the page. It
// stands beside the calculators (../tools/slugs.ts) but has its own flag, so either can be live without the other. While
// site.drawing_check is off the page is a 404 and in no sitemap, hreflang or menu. No imports besides types.
import type { Lang } from '../types';

export const DRAWING_CHECK_FLAG = 'site.drawing_check' as const;
/** lastmod in the sitemap (the page has no database row): bump it when the texts change. */
export const DRAWING_CHECK_LASTMOD = '2026-12-25';

export const DRAWING_CHECK_SLUGS: Readonly<Record<Lang, string>> = {
  en: 'drawing-check', de: 'zeichnung-pruefen', fr: 'verification-plan', es: 'revision-planos', it: 'controllo-disegno', nl: 'tekening-controleren',
  pl: 'sprawdzenie-rysunku', pt: 'verificacao-desenho', sv: 'ritningskontroll', da: 'tegningstjek', fi: 'piirustuksen-tarkistus', nb: 'tegningssjekk',
  hu: 'rajzellenorzes', cs: 'kontrola-vykresu',
};

export const drawingCheckPath = (lang: Lang): string => `/${lang}/tools/${DRAWING_CHECK_SLUGS[lang]}`;
export const isDrawingCheckSlug = (lang: string, slug: string): boolean => (DRAWING_CHECK_SLUGS as Readonly<Record<string, string>>)[lang] === slug;

/** The page in another language, for the language switcher; null when the path is not this page. */
export function translateDrawingCheckPath(pathname: string, to: Lang): string | null {
  const m = /^\/([a-z]{2})\/tools\/([^/]+)\/?$/.exec(pathname);
  return m && isDrawingCheckSlug(m[1], m[2]) ? drawingCheckPath(to) : null;
}
