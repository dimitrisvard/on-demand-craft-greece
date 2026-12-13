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
