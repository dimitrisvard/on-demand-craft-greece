// The checks of the site audit as microns-ops knows them (roadmap WP 1.6): a plain name for messages and the automatic
// repair of each, if there is one. Pure. The checks themselves are in scripts/seo-audit/audit.ts; a test compares the
// two lists, so a new check cannot be added without deciding here.
//
//   links      compile the links of the article again, in all its languages (content/link-pass-db.ts), and drop the page
//              from the cache
//   purge      drop the cached rows behind the page, for a page that shows an old state
//   translate  ask the translation queue for the missing language versions (article_retranslate_requests)
//   sitemap    build the sitemap again
//   null       a person decides. Titles and descriptions of articles are repaired by the nightly link job as well
//              (content/meta-repair.ts), without a finding; what is left over is listed in the digest.
//
// PAGE_CHECKS are the checks of the weekly translation check (content/translation-check-run.ts, roadmap WP 7.6) in the same
// table. The two lists share no name (a test says so): each writer closes only findings of its own checks.

import { resolvePageType } from '../../../../middleware/slugs';
import { LANGUAGES, type Lang, type ParsedRoute } from '../../../../middleware/types';
import { pageCacheKeys } from '../content/seo-purge';
import type { SiteCheck as PageCheckName } from '../content/translation-check';

export type Repair = 'links' | 'purge' | 'translate' | 'sitemap';

export interface SiteCheck {
  /** Lower case, plural: 'dead internal links'. */
  label: string;
  repair: Repair | null;
}

export const SITE_CHECKS = {
  sitemap_size: { label: 'incomplete sitemap', repair: 'sitemap' },
  server_errors: { label: 'pages with a server error', repair: null },
  unknown_404: { label: 'wrong addresses without a "not found" answer', repair: null },
  sitemap_missing: { label: 'pages missing from the sitemap', repair: 'sitemap' },
  sitemap_bad: { label: 'wrong sitemap entries', repair: 'sitemap' },
  duplicates: { label: 'duplicate addresses', repair: null },
  dead_links: { label: 'dead internal links', repair: 'links' },
  links_to_redirect: { label: 'links to a redirect', repair: 'links' },
  links_non_canonical: { label: 'links to a duplicate address', repair: 'links' },
  malformed_anchors: { label: 'articles with a broken link tag', repair: null },
  no_data_link: { label: 'links without a reference', repair: 'links' },
  target_attr: { label: 'links that open a new window', repair: 'links' },
  glued_links: { label: 'articles with a missing space at a link', repair: 'links' },
  glued_bold: { label: 'articles with a missing space at bold text', repair: 'links' },
  canonical_count: { label: 'pages without one main address', repair: null },
  hreflang: { label: 'pages with a wrong language list', repair: 'purge' },
  titles_articles: { label: 'article titles that are too long', repair: null },
  titles_topics: { label: 'topic page titles that are too long', repair: null },
  titles_main: { label: 'page titles that are too long', repair: null },
  main_h2_differs: { label: 'pages that differ from the English one', repair: null },
  main_fewer_links: { label: 'pages with fewer links than the English one', repair: null },
  service_links_25: { label: 'service pages with few links', repair: null },
  desc_articles: { label: 'article descriptions of a wrong length', repair: null },
  desc_main: { label: 'page descriptions of a wrong length', repair: null },
  h1: { label: 'pages without one main heading', repair: null },
  og_image: { label: 'pages without a preview picture of their own', repair: null },
  main_no_image: { label: 'pages with fewer pictures than the English one', repair: null },
  img_no_alt: { label: 'pictures without a description', repair: null },
  pool_sources: { label: 'articles without a source', repair: null },
  outside_pool: { label: 'articles with an unchecked outside link', repair: null },
  pool_stale: { label: 'outside sources that are dead or unchecked', repair: null },
  sales: { label: 'articles with a sales text', repair: null },
  cert: { label: 'articles that claim a certificate', repair: null },
  all_languages: { label: 'articles with a missing translation', repair: 'translate' },
  app_noindex: { label: 'app pages open to search engines', repair: null },
} as const satisfies Record<string, SiteCheck>;

/** Always for a person: the nightly repair neither counts nor tries these. */
export const PAGE_CHECKS = {
  english_leftover: { label: 'translated pages with English text', repair: null },
  decimal_separator: { label: 'pages with a wrong decimal sign', repair: null },
  unit: { label: 'pages with an imperial value only', repair: null },
  link_broken: { label: 'links that do not open', repair: null },
  page_status: { label: 'pages that do not open', repair: null },
} as const satisfies Record<PageCheckName, SiteCheck>;

export function isPageCheck(name: string): name is PageCheckName {
  return Object.prototype.hasOwnProperty.call(PAGE_CHECKS, name);
}

const UNKNOWN_CHECK: SiteCheck = Object.freeze({ label: 'other findings', repair: null });

export function siteCheck(name: string): SiteCheck {
  if (isPageCheck(name)) return PAGE_CHECKS[name];
  return Object.prototype.hasOwnProperty.call(SITE_CHECKS, name) ? SITE_CHECKS[name as keyof typeof SITE_CHECKS] : UNKNOWN_CHECK;
}

/** The page behind a path of the site; null for a path without a language or an unknown one. */
export function pageOf(url: string): ParsedRoute | null {
  const segs = url.split(/[?#]/)[0].split('/').filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  const lang = segs.shift();
  return lang && (LANGUAGES as readonly string[]).includes(lang) ? resolvePageType(lang as Lang, segs) : null;
}

/** What the nightly job can do about a finding on this page; null = a person. */
export function repairFor(check: string, url: string): Repair | null {
  const { repair } = siteCheck(check);
  if (repair === null || repair === 'sitemap') return repair;
  const page = pageOf(url);
  if (!page) return null;
  if (page.type === 'blog-article') return repair;
  // Only articles have a stored body and translations. Any other page can at most be out of date.
  return repair !== 'translate' && pageCacheKeys(page).length > 0 ? 'purge' : null;
}
