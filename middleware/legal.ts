// Legal pages: one URL per page and language (rebuild Phase 4, step p4-misc-pages).
//
// Shared by the Worker / middleware.ts (canonical paths, the 301 for old legal-notice aliases) and React (footer,
// cookie banner, quote consent line, language switch), so every in-site link points at the URL the crawler HTML
// declares as canonical.
//
//   legal-notice    /{lang}/legal-notice     (cs: /cs/pravni-informace, the row's localized_slug)
//   privacy-policy  /{lang}/privacy-policy   (cs: /cs/zasady-ochrany-osobnich-udaju, the row's localized_slug)
//   cookie-policy   /{lang}/cookie-policy    (page copy in middleware/labels/legalLabels.ts, no row)
//   terms           /{lang}/terms            (placeholder until the owner supplies the text, manual item M-16)
//
// The two row-backed slugs above copy content_pages.localized_slug as it is on 13 Dec 2026 (checked with the
// public REST API); the Worker still takes the row's value for its canonical, so a changed row wins there.
import { LANGUAGES, type Lang } from './types';
import { URL_SLUGS } from '../src/i18n-url-slugs';
import rowLinkAliases from './data/rowLinkAliases.json';
import { renamedServiceRedirectTarget } from './slugs';

export const LEGAL_PAGES = ['legal-notice', 'privacy-policy', 'cookie-policy', 'terms'] as const;
export type LegalPage = typeof LEGAL_PAGES[number];

/** Segments that differ from the English slug, per language (content_pages.localized_slug). */
const LEGAL_SEGMENT_OVERRIDES: Partial<Record<Lang, Partial<Record<LegalPage, string>>>> = {
  cs: { 'legal-notice': 'pravni-informace', 'privacy-policy': 'zasady-ochrany-osobnich-udaju' },
};

function asLang(lang: string): Lang {
  return (LANGUAGES as readonly string[]).includes(lang) ? (lang as Lang) : 'en';
}

/** The URL segment of a legal page in a language (no slashes). */
export function legalSegment(lang: string, page: LegalPage): string {
  return LEGAL_SEGMENT_OVERRIDES[asLang(lang)]?.[page] ?? page;
}

/** The canonical path of a legal page, e.g. /de/legal-notice, /cs/pravni-informace, /fr/cookie-policy. */
export function legalPath(lang: string, page: LegalPage): string {
  return `/${asLang(lang)}/${legalSegment(lang, page)}`;
}

/** The legal page whose canonical segment in `lang` is `segment`, or null. */
export function legalPageForSegment(lang: string, segment: string): LegalPage | null {
  for (const page of LEGAL_PAGES) {
    if (legalSegment(lang, page) === segment) return page;
  }
  return null;
}

const LANG_SEGMENT_RE = /^\/(en|de|fr|es|it|nl|pl|pt|sv|da|fi|nb|hu|cs)\/([^/]+)\/?$/;

/**
 * Target of the 301 for old legal-notice addresses: /{lang}/impressum and /{lang}/<url_slug_impressum>
 * (/de/impressum, /fr/mentions-legales, /cs/pravni-upozorneni ...) go to the canonical legal-notice URL. These were
 * client-only addresses (the React router rendered the page, the crawler HTML had no document), while the sitemap
 * and the canonical name /{lang}/legal-notice. null for every other path, and for the canonical address itself.
 */
export function legalAliasRedirectTarget(pathname: string): string | null {
  const m = pathname.match(LANG_SEGMENT_RE);
  if (!m) return null;
  const lang = m[1] as Lang;
  let seg = m[2];
  try { seg = decodeURIComponent(seg); } catch { /* keep the raw segment */ }
  const canonical = legalSegment(lang, 'legal-notice');
  if (seg === canonical) return null;
  const aliases = new Set(['impressum', URL_SLUGS[lang]?.url_slug_impressum].filter(Boolean) as string[]);
  return aliases.has(seg) ? `/${lang}/${canonical}` : null;
}

// ---------------------------------------------------------------------------------------------------------
// Education page (i18n-public-audit, 14 Dec 2026). Same problem the legal notice had: the React router
// translated the segment (/de/bildung, /es/educacion ...), so the footer linked a client-only address whose
// crawler HTML was the untranslated shell (English title and description, lang="en"), while the row, the sitemap
// and the canonical name /{lang}/education (cs: /cs/vzdelavani, the row's localized_slug). One URL per language
// now: in-site links use educationPath, the old translated segments get a 301.
// ---------------------------------------------------------------------------------------------------------

const EDUCATION_SEGMENT_OVERRIDES: Partial<Record<Lang, string>> = { cs: 'vzdelavani' };

/** The URL segment of the education page in a language (content_pages.localized_slug as on 14 Dec 2026). */
export function educationSegment(lang: string): string {
  return EDUCATION_SEGMENT_OVERRIDES[asLang(lang)] ?? 'education';
}

/** The canonical path of the education page, e.g. /de/education, /cs/vzdelavani. */
export function educationPath(lang: string): string {
  return `/${asLang(lang)}/${educationSegment(lang)}`;
}

/**
 * Target of the 301 for the old translated education addresses (/{lang}/<url_slug_education>: /de/bildung,
 * /it/istruzione ...). null for every other path, and for the canonical address itself.
 */
export function educationAliasRedirectTarget(pathname: string): string | null {
  const m = pathname.match(LANG_SEGMENT_RE);
  if (!m) return null;
  const lang = m[1] as Lang;
  let seg = m[2];
  try { seg = decodeURIComponent(seg); } catch { /* keep the raw segment */ }
  const canonical = educationSegment(lang);
  if (seg === canonical) return null;
  return seg === URL_SLUGS[lang]?.url_slug_education ? `/${lang}/${canonical}` : null;
}

// ---------------------------------------------------------------------------------------------------------
// Dead addresses the rows linked to (middleware/data/rowLinkAliases.json): /de/referenzen, /da/ydelser/3d-print,
// /es/solicitar-presupuesto ... The crawler HTML carried these links, the router never had the routes, so they
// showed the not-found page. Migration 0004 corrects the links; the old addresses answer with a 301.
// ---------------------------------------------------------------------------------------------------------

const SERVICE_SLUG_KEYS: Record<string, string> = {
  'cnc-machining': 'url_slug_cnc_machining', 'sheet-metal': 'url_slug_sheet_metal', '3d-printing': 'url_slug_3d_printing',
  'injection-molding': 'url_slug_injection_molding', 'surface-finishes': 'url_slug_surface_finishes',
  'rapid-prototyping': 'url_slug_rapid_prototyping',
};

/**
 * The address of a page in a language, as the navigation, the sitemap and the canonical tag have it. `page` is
 * 'home', 'services', 'service:<id>', 'about', 'contact', 'quote', 'industries', 'blog', 'our-work', 'education',
 * 'legal-notice' or 'privacy-policy'. null for anything else.
 */
export function sitePagePath(lang: string, page: string): string | null {
  const l = asLang(lang);
  const u = URL_SLUGS[l] as Record<string, string> | undefined;
  if (!u) return null;
  if (page === 'home') return `/${l}`;
  if (page === 'services') return `/${l}/${u.url_slug_services}`;
  if (page.startsWith('service:')) {
    const key = SERVICE_SLUG_KEYS[page.slice(8)];
    return key && u[key] ? `/${l}/${u.url_slug_services}/${u[key]}` : null;
  }
  if (page === 'our-work') return `/${l}/${u.url_slug_our_work}`;
  if (page === 'education') return educationPath(l);
  if (page === 'legal-notice' || page === 'privacy-policy') return legalPath(l, page);
  if (page === 'about' || page === 'contact' || page === 'quote' || page === 'industries' || page === 'blog') return `/${l}/${u[`url_slug_${page}`]}`;
  return null;
}

const ROW_LINK_ALIASES = (rowLinkAliases as { aliases: Record<string, Record<string, string>> }).aliases;
const LANG_PATH_RE = /^\/(en|de|fr|es|it|nl|pl|pt|sv|da|fi|nb|hu|cs)(?:\/[^/]+){1,2}\/?$/;

/** Target of the 301 for a dead address that rows linked to. null for every other path. */
export function rowLinkAliasRedirectTarget(pathname: string): string | null {
  const m = pathname.match(LANG_PATH_RE);
  if (!m) return null;
  let path = pathname.replace(/\/$/, '');
  try { path = decodeURIComponent(path); } catch { /* keep the raw path */ }
  const page = ROW_LINK_ALIASES[m[1]]?.[path];
  if (!page) return null;
  const target = sitePagePath(m[1], page);
  return target && target !== path ? target : null;
}

/**
 * Old addresses of row-backed pages that answer with a 301: the legal-notice aliases, the translated education
 * segments, the dead addresses the rows linked to and the renamed service slugs (step fix-slugs).
 */
export function contentAliasRedirectTarget(pathname: string): string | null {
  return legalAliasRedirectTarget(pathname) ?? educationAliasRedirectTarget(pathname) ?? rowLinkAliasRedirectTarget(pathname)
    ?? renamedServiceRedirectTarget(pathname);
}
