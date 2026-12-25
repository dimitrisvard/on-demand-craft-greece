// Where and when the quote popup may appear (rebuild Phase 2, item 5). Pure functions, so they
// can be tested without a browser (tests/node/quotePopupRules.test.ts).
import { DESIGN_OFFICES_SLUGS } from '../../../middleware/design-offices/slugs.ts';
import { REPLACEMENT_SLUGS } from '../../../middleware/replacement-parts/slugs.ts';
import { SUPPLIER_FORM_SLUGS } from '../../../middleware/supplier-form/slugs.ts';
import { URL_SLUGS } from '../../i18n-url-slugs.ts';

export const LAST_SHOWN_KEY = 'mh_quote_popup_last_shown';
export const MIN_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
export const DESKTOP_QUERY = '(min-width: 1024px)';
/** Share of an article the reader must have scrolled through before the popup may appear. */
export const ARTICLE_SCROLL_SHARE = 0.5;

const LANGS = new Set(Object.keys(URL_SLUGS));
const BLOG_SEGMENTS = new Set(['blog', 'blogg', 'blogi', ...Object.values(URL_SLUGS).map((s) => s.url_slug_blog)]);

// Path segments (in any position) that never get the popup: the quote flow in every language,
// legal pages, and the portal or admin areas.
const BLOCKED_SEGMENTS = new Set<string>([
  'quote', 'quote-request', 'checkout', 'success', 'thank-you', 'thankyou',
  'privacy-policy', 'legal-notice', 'impressum', 'cookie-policy', 'terms', 'terms-and-conditions',
  'dashboard', 'customer', 'customers', 'partner', 'partners', 'calendar', 'products',
  'rfq', 'rfq-details', 'rfq-management', 'orders', 'login', 'register', 'reset-password',
  ...Object.values(URL_SLUGS).flatMap((s) => [s.url_slug_quote, s.url_slug_impressum]),
  // forms of their own (roadmap WP 9.5, 10.7 and 10.8)
  ...Object.values(REPLACEMENT_SLUGS), ...Object.values(DESIGN_OFFICES_SLUGS), ...Object.values(SUPPLIER_FORM_SLUGS),
]);

function segments(pathname: string): string[] {
  return pathname.split('/').filter(Boolean).map((s) => {
    try { return decodeURIComponent(s).toLowerCase(); } catch { return s.toLowerCase(); }
  });
}

/** False on the quote flow, legal pages, and dashboard or portal routes. */
export function isPopupRoute(pathname: string): boolean {
  return !segments(pathname).some((s) => BLOCKED_SEGMENTS.has(s));
}

/** True for a blog article (/:lang/blog/:slug), not for the blog index or a category page. */
export function isArticlePath(pathname: string): boolean {
  const seg = segments(pathname);
  if (seg.length >= 1 && LANGS.has(seg[0])) seg.shift();
  return seg.length === 2 && BLOG_SEGMENTS.has(seg[0]) && seg[1] !== 'category';
}

/** At most once per seven days. A missing or unreadable timestamp allows it. */
export function shownRecently(lastShown: string | null, now: number): boolean {
  const t = lastShown ? Number(lastShown) : NaN;
  return Number.isFinite(t) && now - t < MIN_INTERVAL_MS && t <= now;
}

/** On an article: only once the reader is past half of the page and past the first screen. */
export function scrolledPastHalf(scrollY: number, viewportHeight: number, documentHeight: number): boolean {
  if (scrollY < viewportHeight) return false;
  return (scrollY + viewportHeight) / Math.max(documentHeight, 1) >= ARTICLE_SCROLL_SHARE;
}
