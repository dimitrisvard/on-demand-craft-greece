// Address of the bend data page (roadmap WP 10.5): /{lang}/tools/<slug>, the slug in the language of the page. It stands
// beside the calculators (../tools/slugs.ts) with a flag of its own. The page and its downloads exist only while
// site.bend_data is on AND data/bend-rules.json holds the workshop's own valid values (./source.ts); otherwise they are a
// 404 and in no sitemap, hreflang or menu. No imports besides types.
import type { Lang } from '../types';

export const BEND_DATA_FLAG = 'site.bend_data' as const;
/** The downloads: /api/bend-data/<file name of ./files.ts>. */
export const BEND_DATA_FILES_PATH = '/api/bend-data/';

export const BEND_DATA_SLUGS: Readonly<Record<Lang, string>> = {
  en: 'bend-data', de: 'biegedaten-cad', fr: 'donnees-pliage-cao', es: 'datos-plegado-cad', it: 'dati-piegatura-cad', nl: 'buigdata-cad',
  pl: 'dane-giecia-cad', pt: 'dados-quinagem-cad', sv: 'bockningsdata-cad', da: 'bukkedata-cad', fi: 'taivutustiedot-cad', nb: 'bukkedata-cad',
  hu: 'hajlitasi-adatok-cad', cs: 'ohybova-data-cad',
};

export const bendDataPath = (lang: Lang): string => `/${lang}/tools/${BEND_DATA_SLUGS[lang]}`;
export const isBendDataSlug = (lang: string, slug: string): boolean => (BEND_DATA_SLUGS as Readonly<Record<string, string>>)[lang] === slug;

/** The page in another language, for the language switcher; null when the path is not this page. */
export function translateBendDataPath(pathname: string, to: Lang): string | null {
  const m = /^\/([a-z]{2})\/tools\/([^/]+)\/?$/.exec(pathname);
  return m && isBendDataSlug(m[1], m[2]) ? bendDataPath(to) : null;
}
