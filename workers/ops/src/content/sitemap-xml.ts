// sitemap-complete.xml as the deployed sitemap generator (version 19) builds it: 18 static pages x 14 languages
// first (page-major order), then the blog articles grouped by translation_id in first-seen order, then articles
// without a translation_id. Port of the builders, constants and encoders, byte for byte (the test compares the
// output with a copy of the live builders in test/oracles/).
//
// Rules
//   - Input rows come in the live query order: language ascending, updated_at descending (sortLikeLive).
//   - Languages are trimmed and lower-cased; a row whose language is not one of the 14 is left out (it still counts
//     as an article in the run output, as the live stats do).
//   - Rebuild Phase 2 item 4 (deliberate changes from version 19): /quote-request is no longer listed (the Worker
//     answers it with a 301 to the quote page); a static page's lastmod is the date of its own row's updated_at
//     (content_pages / service_pages, passed in as pageDates; the blog index takes its newest article) and is
//     left out when the page has no row, instead of the build date; an article with a real featured image gets an
//     <image:image> entry, and each service page with a workshop photo gets that photo.
//   - Rebuild Phase 2 item 8: after the static pages come the five blog category pages
//     (/{lang}/{blog}/category/<slug>, category-major) for every language that has at least one published article;
//     lastmod = the newest article of the language, hreflang among those languages. Featured images on the dead
//     Amazon S3 article bucket (any amazonaws host) are not listed.
//   - Material pages: between the static pages and the blog category pages come the material pages (MATERIAL_PAGES)
//     of every language with a complete text file (MATERIAL_SITEMAP_LANGUAGES), hreflang among those languages
//     plus x-default, lastmod MATERIAL_PAGES_LASTMOD (they have no row).
//   - Article lastmod = the date part of updated_at, else created_at.
//   - hreflang links come after <priority> (sitemap schema order); a group of one article has none.
//   - The XML never leaves the step that builds it (6 MB against the 1 MiB step-result limit).

import { SLUGS as ROUTE_SLUGS, localizedPath } from '../../../../middleware/slugs';
import { SERVICE_SUB_IDS, SERVICE_SUB_PAGES_LASTMOD, serviceSubLanguages } from '../../../../middleware/data/serviceSubs';
import { bendDataPath } from '../../../../middleware/bend-data/slugs';
import { bendData } from '../../../../middleware/bend-data/source';
import { DRAWING_CHECK_LASTMOD, drawingCheckPath } from '../../../../middleware/drawing-check/slugs';
import { DESIGN_OFFICES_LASTMOD, designOfficesPath } from '../../../../middleware/design-offices/slugs';
import { REPLACEMENT_LASTMOD, replacementPath } from '../../../../middleware/replacement-parts/slugs';
import { TOOL_PAGES_LASTMOD, toolPath, toolsIndexPath, type ToolId } from '../../../../middleware/tools/slugs';
import type { Lang } from '../../../../middleware/types';

export const SITEMAP_LANGUAGES: readonly string[] = Object.freeze(['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs']);

/**
 * Content-page slugs that have no entry in the route table (education, legal notice, privacy policy): the English
 * slug in every language except Czech, whose rows carry localized slugs.
 */
const CONTENT_PAGE_SLUGS: Readonly<Record<string, { education: string; legalNotice: string; privacyPolicy: string }>> = Object.freeze({
  cs: { education: 'vzdelavani', legalNotice: 'pravni-informace', privacyPolicy: 'zasady-ochrany-osobnich-udaju' },
});

/**
 * URL slugs per language, derived from the route table the site serves (middleware/slugs.ts SLUGS), so the sitemap
 * and the site cannot drift (SEO work order 2026-12-15, Phase 3.2), plus the content-page slugs above.
 */
export const SLUGS: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze(Object.fromEntries(
  SITEMAP_LANGUAGES.map((lang) => {
    const r = ROUTE_SLUGS[lang as Lang];
    const c = CONTENT_PAGE_SLUGS[lang] ?? { education: 'education', legalNotice: 'legal-notice', privacyPolicy: 'privacy-policy' };
    return [lang, Object.freeze({
      services: r.services, about: r.about, contact: r.contact, quote: r.quote, industries: r.industries, ourWork: r.ourWork, blog: r.blog,
      cnc: r.serviceDetail['cnc-machining'], sheetMetal: r.serviceDetail['sheet-metal'], printing: r.serviceDetail['3d-printing'],
      injection: r.serviceDetail['injection-molding'], surface: r.serviceDetail['surface-finishes'], rapid: r.serviceDetail['rapid-prototyping'],
      ...c,
    })];
  }),
));

export interface PageDef {
  key: string;
  path: (s: Readonly<Record<string, string>>) => string;
  priority: string;
  changefreq: string;
}

export const STATIC_PAGES: readonly PageDef[] = Object.freeze([
  { key: 'home', path: () => '', priority: '1.0', changefreq: 'weekly' },
  { key: 'services', path: (s) => `/${s.services}`, priority: '0.9', changefreq: 'weekly' },
  { key: 'cnc', path: (s) => `/${s.services}/${s.cnc}`, priority: '0.9', changefreq: 'weekly' },
  { key: 'sheetMetal', path: (s) => `/${s.services}/${s.sheetMetal}`, priority: '0.9', changefreq: 'weekly' },
  { key: 'printing', path: (s) => `/${s.services}/${s.printing}`, priority: '0.9', changefreq: 'weekly' },
  { key: 'injection', path: (s) => `/${s.services}/${s.injection}`, priority: '0.9', changefreq: 'weekly' },
  { key: 'surface', path: (s) => `/${s.services}/${s.surface}`, priority: '0.8', changefreq: 'weekly' },
  { key: 'rapid', path: (s) => `/${s.services}/${s.rapid}`, priority: '0.8', changefreq: 'weekly' },
  { key: 'industries', path: (s) => `/${s.industries}`, priority: '0.8', changefreq: 'weekly' },
  { key: 'about', path: (s) => `/${s.about}`, priority: '0.7', changefreq: 'monthly' },
  { key: 'contact', path: (s) => `/${s.contact}`, priority: '0.7', changefreq: 'monthly' },
  { key: 'ourWork', path: (s) => `/${s.ourWork}`, priority: '0.7', changefreq: 'monthly' },
  { key: 'quote', path: (s) => `/${s.quote}`, priority: '0.8', changefreq: 'weekly' },
  { key: 'blog', path: (s) => `/${s.blog}`, priority: '0.8', changefreq: 'daily' },
  { key: 'education', path: (s) => `/${s.education}`, priority: '0.7', changefreq: 'monthly' },
  { key: 'legalNotice', path: (s) => `/${s.legalNotice}`, priority: '0.3', changefreq: 'yearly' },
  { key: 'privacyPolicy', path: (s) => `/${s.privacyPolicy}`, priority: '0.3', changefreq: 'yearly' },
  // Indexable since rebuild Phase 4, the same slug in every language (SEO work order 2026-12-15, Phase 3.2).
  // /{lang}/terms stays out: it is noindex.
  { key: 'cookiePolicy', path: () => '/cookie-policy', priority: '0.2', changefreq: 'yearly' },
] satisfies PageDef[]);

/** Blog category slugs, English in every language (same list and order as middleware/types.ts BLOG_CATEGORIES). */
export const BLOG_CATEGORY_SLUGS: readonly string[] = Object.freeze(['cnc-machining', 'casting', 'sheet-metal', 'injection-molding', 'materials-and-surfaces']);

/**
 * Material pages: /{lang}/materials and /{lang}/materials/<slug>, the same segment and slugs in every language,
 * for the languages that have a complete text file. One <url> per language and page, after the static pages, with
 * hreflang for those languages and x-default (English). Copies of middleware/data/materialSlugs.ts MATERIAL_SLUGS
 * and middleware/data/materialLanguages.ts MATERIAL_LANGUAGES; workers/site/test/p4-materials.test.ts fails when
 * they differ. MATERIAL_SITEMAP_LANGUAGES is rewritten by `node scripts/rebuild/materials-i18n.mjs --write`.
 */
export const MATERIAL_SITEMAP_SLUGS: readonly string[] = Object.freeze([
  'aluminium-6061', 'aluminium-6082', 'aluminium-7075', 'stainless-steel-304', 'stainless-steel-316l',
  'structural-steel-s235-s355', 'steel-c45', 'titanium-grade-5', 'brass-cuzn39pb3', 'copper-cu-etp',
  'pom-acetal', 'peek', 'pa12-nylon',
]);

export const MATERIAL_SITEMAP_LANGUAGES: readonly string[] = Object.freeze(['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs']);

/** Material pages without the language prefix: the index, then one page per slug. */
export const MATERIAL_PAGES: readonly { path: string; priority: string; changefreq: string }[] = Object.freeze([
  { path: '/materials', priority: '0.7', changefreq: 'monthly' },
  ...MATERIAL_SITEMAP_SLUGS.map((slug) => ({ path: `/materials/${slug}`, priority: '0.6', changefreq: 'monthly' })),
]);

/**
 * lastmod of the material pages. They have no database row (the copy lives in middleware/data/materials.ts and
 * middleware/data/materials-i18n/), and the build date is not a modification date (rebuild Phase 2 item 4), so
 * this is the date the material copy last changed: bump it when the data or a language file changes.
 */
export const MATERIAL_PAGES_LASTMOD = '2026-12-15';

/** Number of material <url> entries: every material page in every language that has material pages. */
export const MATERIAL_URL_COUNT = MATERIAL_PAGES.length * MATERIAL_SITEMAP_LANGUAGES.length;

/**
 * Service sub-pages (SEO work order 2026-12-15, Phase 6.2): /{lang}/<services>/<parent>/<sub> for every language that
 * has the sub-pages (middleware/data/serviceSubs.ts, the module the router reads), hreflang among those languages
 * plus x-default (English), lastmod SERVICE_SUB_PAGES_LASTMOD (they have no row). Counted with the material pages.
 */
export function serviceSubEntries(siteUrl: string, languages: readonly string[] = serviceSubLanguages()): string[] {
  if (!languages.includes('en')) return [];
  const entries: string[] = [];
  for (const id of SERVICE_SUB_IDS) {
    const urlFor = (lang: string) => escapeXml(encodeSitemapUrl(`${siteUrl}${localizedPath(lang as Lang, 'service-sub', id)}`));
    const hreflang = [
      ...languages.map((lang) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${urlFor(lang)}"/>`),
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${urlFor('en')}"/>`,
    ].join('\n');
    for (const lang of languages) {
      entries.push(`  <url>
    <loc>${urlFor(lang)}</loc>
    <lastmod>${SERVICE_SUB_PAGES_LASTMOD}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
${hreflang}
  </url>`);
    }
  }
  return entries;
}

/** Number of service sub-page <url> entries. */
export const SERVICE_SUB_URL_COUNT = serviceSubLanguages().includes('en') ? SERVICE_SUB_IDS.length * serviceSubLanguages().length : 0;

/** A page with a switch that is live now (./live-tools.ts): under /{lang}/tools, or /{lang}/<slug> for replacement parts and design offices. */
export type LivePage = ToolId | 'drawing-check' | 'bend-data' | 'replacement-parts' | 'design-offices';

/**
 * Calculators (roadmap WP 7.6): /{lang}/tools and one page per live tool, in all languages with hreflang and x-default
 * (English), lastmod TOOL_PAGES_LASTMOD (they have no row). No live tool = no entry, so the sitemap is unchanged while
 * site.calculators is off. The free drawing check (roadmap WP 10.1) has one page under the same folder and a flag of its
 * own, and so do the bend data (WP 10.5; lastmod = date of the values) and "Part no longer available?" (WP 10.7) and the page for design offices (WP 10.8). Counted with
 * the material pages.
 */
export function toolEntries(siteUrl: string, live: readonly LivePage[]): string[] {
  const tools = live.filter((id): id is ToolId => id !== 'drawing-check' && id !== 'bend-data' && id !== 'replacement-parts' && id !== 'design-offices');
  const bend = live.includes('bend-data') ? bendData() : null;
  const pages: Array<{ path: (lang: Lang) => string; priority: string; lastmod: string }> = [
    ...(tools.length > 0 ? [toolsIndexPath, ...tools.map((id) => (lang: Lang) => toolPath(lang, id))] : []).map((path) => ({ path, priority: '0.7', lastmod: TOOL_PAGES_LASTMOD })),
    ...(live.includes('drawing-check') ? [{ path: drawingCheckPath, priority: '0.7', lastmod: DRAWING_CHECK_LASTMOD }] : []),
    ...(bend ? [{ path: bendDataPath, priority: '0.7', lastmod: bend.date }] : []),
    ...(live.includes('replacement-parts') ? [{ path: replacementPath, priority: '0.7', lastmod: REPLACEMENT_LASTMOD }] : []),
    ...(live.includes('design-offices') ? [{ path: designOfficesPath, priority: '0.6', lastmod: DESIGN_OFFICES_LASTMOD }] : []),
  ];
  return pages.flatMap((page) => {
    const urlFor = (lang: string) => escapeXml(encodeSitemapUrl(`${siteUrl}${page.path(lang as Lang)}`));
    const hreflang = [
      ...SITEMAP_LANGUAGES.map((lang) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${urlFor(lang)}"/>`),
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${urlFor('en')}"/>`,
    ].join('\n');
    return SITEMAP_LANGUAGES.map((lang) => `  <url>
    <loc>${urlFor(lang)}</loc>
    <lastmod>${page.lastmod}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>${page.priority}</priority>
${hreflang}
  </url>`);
  });
}

/** Number of static <url> entries (18 pages x 14 languages; the material pages are not counted). */
export const STATIC_URL_COUNT = STATIC_PAGES.length * SITEMAP_LANGUAGES.length;

/** Select list of the article read (id added by the paged reader). */
export const SITEMAP_ARTICLE_COLUMNS = 'slug,language,updated_at,created_at,translation_id,featured_image';

/**
 * Where each static page's row lives (its updated_at is the page's lastmod). quote has no row: no lastmod. blog
 * takes the newest article of its language.
 */
export const PAGE_ROWS: Readonly<Record<string, { table: 'content_pages' | 'service_pages'; slug: string }>> = Object.freeze({
  home: { table: 'content_pages', slug: 'home' },
  services: { table: 'service_pages', slug: 'index' },
  cnc: { table: 'service_pages', slug: 'cnc-machining' },
  sheetMetal: { table: 'service_pages', slug: 'sheet-metal' },
  printing: { table: 'service_pages', slug: '3d-printing' },
  injection: { table: 'service_pages', slug: 'injection-molding' },
  surface: { table: 'service_pages', slug: 'surface-finishes' },
  rapid: { table: 'service_pages', slug: 'rapid-prototyping' },
  industries: { table: 'content_pages', slug: 'industries' },
  about: { table: 'content_pages', slug: 'about' },
  contact: { table: 'content_pages', slug: 'contact' },
  ourWork: { table: 'content_pages', slug: 'our-work' },
  education: { table: 'content_pages', slug: 'education' },
  legalNotice: { table: 'content_pages', slug: 'legal-notice' },
  privacyPolicy: { table: 'content_pages', slug: 'privacy-policy' },
});

/** Columns of the page-row read (content_pages and service_pages). */
export const SITEMAP_PAGE_COLUMNS = 'slug,language,updated_at';

/** Workshop photos the service pages show (public/images/workshop, docs/rebuild/IMAGES.md); path from the site root. */
export const PAGE_IMAGES: Readonly<Record<string, string>> = Object.freeze({
  cnc: '/images/workshop/cnc-machining-hero-1600.webp',
  sheetMetal: '/images/workshop/sheet-metal-hero-1600.webp',
  injection: '/images/workshop/injection-molding-hero-1600.webp',
  surface: '/images/workshop/surface-finishes-hero-1600.webp',
  rapid: '/images/workshop/rapid-prototyping-hero-800.webp',
});

/** lastmod source per language and page key: an ISO timestamp (only the date part is used). */
export type PageDates = Readonly<Record<string, Readonly<Record<string, string | null | undefined>>>>;

export type SitemapPageRow = { slug: string; language: string; updated_at: string | null };

/** pageDates from published content_pages and service_pages rows (languages trimmed and lower-cased). */
export function pageDatesFromRows(contentRows: readonly SitemapPageRow[], serviceRows: readonly SitemapPageRow[]): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  const byTable = { content_pages: contentRows, service_pages: serviceRows };
  for (const [key, ref] of Object.entries(PAGE_ROWS)) {
    for (const row of byTable[ref.table]) {
      if (row.slug !== ref.slug || !row.updated_at) continue;
      const lang = (row.language || '').trim().toLowerCase();
      if (!SITEMAP_LANGUAGES.includes(lang)) continue;
      (out[lang] ??= {})[key] = row.updated_at;
    }
  }
  return out;
}

export type SitemapArticle = {
  slug: string;
  language: string;
  updated_at: string;
  created_at?: string | null;
  translation_id?: string | null;
  featured_image?: string | null;
};

/** Escape special XML characters in text content. */
export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Percent-encodes non-ASCII characters of the path segments (e.g. the Finnish service slugs). */
export function encodeSitemapUrl(url: string): string {
  try {
    const urlObj = new URL(url);
    urlObj.pathname = urlObj.pathname
      .split('/')
      .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
      .join('/');
    return urlObj.toString();
  } catch {
    return encodeURI(url);
  }
}

function normLang(language: string | null | undefined, fallback: string): string {
  return (language || fallback).trim().toLowerCase();
}

function buildPageUrl(siteUrl: string, lang: string, page: PageDef): string {
  const s = SLUGS[lang];
  return encodeSitemapUrl(`${siteUrl}/${lang}${page.path(s)}`);
}

function buildStaticPageHreflang(siteUrl: string, page: PageDef): string {
  const links = SITEMAP_LANGUAGES.map((lang) => {
    const url = escapeXml(buildPageUrl(siteUrl, lang, page));
    return `    <xhtml:link rel="alternate" hreflang="${lang}" href="${url}"/>`;
  });
  const englishUrl = escapeXml(buildPageUrl(siteUrl, 'en', page));
  links.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${englishUrl}"/>`);
  return links.join('\n');
}

function dateOf(ts: string | null | undefined): string | null {
  if (!ts) return null;
  const day = String(ts).split('T')[0];
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/** True for a URL on an amazonaws host (the suspended article bucket odc-articles.s3.eu-north-1.amazonaws.com). */
export function isDeadImageHost(src: string): boolean {
  try {
    const host = new URL(src).hostname.toLowerCase();
    return host === 'amazonaws.com' || host.endsWith('.amazonaws.com');
  } catch {
    return false;
  }
}

/** Absolute URL of a real image, or null (relative paths are resolved against the site; data:, blank and the dead bucket ignored). */
function imageUrl(siteUrl: string, src: string | null | undefined): string | null {
  const v = (src || '').trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return isDeadImageHost(v) ? null : encodeSitemapUrl(v);
  if (v.startsWith('/')) return encodeSitemapUrl(`${siteUrl}${v}`);
  return null;
}

function imageBlock(url: string | null): string {
  return url ? `\n    <image:image>\n      <image:loc>${escapeXml(url)}</image:loc>\n    </image:image>` : '';
}

function buildStaticUrlEntry(siteUrl: string, lang: string, page: PageDef, lastmod: string | null, hreflang: string): string {
  const loc = escapeXml(buildPageUrl(siteUrl, lang, page));
  const lastmodLine = lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : '';
  const image = imageBlock(imageUrl(siteUrl, PAGE_IMAGES[page.key]));
  return `  <url>
    <loc>${loc}</loc>${lastmodLine}
    <changefreq>${page.changefreq}</changefreq>
    <priority>${page.priority}</priority>
${hreflang}${image}
  </url>`;
}

/** Public URL of a blog category page. */
export function categoryUrl(siteUrl: string, lang: string, category: string): string {
  return encodeSitemapUrl(`${siteUrl}/${lang}/${SLUGS[lang]?.blog || 'blog'}/category/${category}`);
}

/** Category page entries: category-major, languages in SITEMAP_LANGUAGES order, only languages with articles. */
function buildCategoryEntries(siteUrl: string, newestArticle: Readonly<Record<string, string>>, langs: readonly string[]): string[] {
  const out: string[] = [];
  for (const category of BLOG_CATEGORY_SLUGS) {
    const links = langs.length > 1
      ? [
        ...langs.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${escapeXml(categoryUrl(siteUrl, l, category))}"/>`),
        ...(langs.includes('en') ? [`    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(categoryUrl(siteUrl, 'en', category))}"/>`] : []),
      ].join('\n')
      : '';
    for (const lang of langs) {
      const lastmod = newestArticle[lang] ? `\n    <lastmod>${newestArticle[lang]}</lastmod>` : '';
      out.push(`  <url>
    <loc>${escapeXml(categoryUrl(siteUrl, lang, category))}</loc>${lastmod}
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>${links ? `\n${links}` : ''}
  </url>`);
    }
  }
  return out;
}

/** Public URL of a blog article (blog segment per language, non-ASCII percent-encoded). */
export function articleUrl(siteUrl: string, language: string, slug: string): string {
  const lang = normLang(language, 'en');
  const blogSlug = SLUGS[lang]?.blog || 'blog';
  return encodeSitemapUrl(`${siteUrl}/${lang}/${blogSlug}/${slug}`);
}

function buildBlogHreflang(siteUrl: string, siblings: readonly SitemapArticle[]): string {
  const links = siblings.map((sibling) => {
    const lang = normLang(sibling.language, 'en');
    const url = escapeXml(articleUrl(siteUrl, lang, sibling.slug));
    return `    <xhtml:link rel="alternate" hreflang="${lang}" href="${url}"/>`;
  });
  const englishSibling = siblings.find((s) => (s.language || '').trim().toLowerCase() === 'en');
  if (englishSibling) {
    const url = escapeXml(encodeSitemapUrl(`${siteUrl}/en/${SLUGS.en.blog}/${englishSibling.slug}`));
    links.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${url}"/>`);
  }
  return links.join('\n');
}

function buildBlogUrlEntry(siteUrl: string, article: SitemapArticle, siblings: readonly SitemapArticle[], today: string): string {
  const loc = escapeXml(articleUrl(siteUrl, article.language, article.slug));
  const lastmod = (article.updated_at || article.created_at || today).split('T')[0];
  const hreflang = siblings.length > 1 ? `\n${buildBlogHreflang(siteUrl, siblings)}` : '';
  const image = imageBlock(imageUrl(siteUrl, article.featured_image));
  return `  <url>
    <loc>${loc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.6</priority>${hreflang}${image}
  </url>`;
}

export interface SitemapBuild {
  xml: string;
  /** <url> entries (static + material pages + blog categories + articles). */
  urls: number;
  /** Blog category <url> entries (5 per language with articles); not counted by the regression guard. */
  categoryUrls: number;
  /** Material and service sub-page <url> entries (0 with materialPages: false); not counted by the regression guard. */
  materialUrls: number;
  /** Rows read (every language, as the live stats count them). */
  articles: number;
  groups: number;
  orphans: number;
}

/**
 * The <url> entries of the material pages: page by page, one entry per language of `languages` (site order), each
 * with hreflang links to every language of the list and x-default (English). lastmod is the same for all.
 */
export function materialEntries(
  siteUrl: string,
  lastmod: string = MATERIAL_PAGES_LASTMOD,
  languages: readonly string[] = MATERIAL_SITEMAP_LANGUAGES,
): string[] {
  const entries: string[] = [];
  for (const page of MATERIAL_PAGES) {
    const urlFor = (lang: string) => escapeXml(encodeSitemapUrl(`${siteUrl}/${lang}${page.path}`));
    const hreflang = [
      ...languages.map((lang) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${urlFor(lang)}"/>`),
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${urlFor('en')}"/>`,
    ].join('\n');
    for (const lang of languages) {
      entries.push(`  <url>
    <loc>${urlFor(lang)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${page.changefreq}</changefreq>
    <priority>${page.priority}</priority>
${hreflang}
  </url>`);
    }
  }
  return entries;
}

/**
 * The complete sitemap for rows in live query order; today = YYYY-MM-DD (UTC) of the generation, used only for an
 * article without dates. pageDates: lastmod of the static pages from their rows (pageDatesFromRows).
 * materialPages (default true) adds the material pages after the static pages (before the blog category pages);
 * tools: the live calculators (content/live-tools.ts), after the material pages; none by default.
 * materialPages false leaves both out (the oracle tests, which compare with the generator v19 output plus the Phase 2 changes).
 */
export function buildSitemapXml(
  articles: readonly SitemapArticle[],
  o: { siteUrl: string; today: string; pageDates?: PageDates; materialPages?: boolean; tools?: readonly LivePage[] },
): SitemapBuild {
  const { siteUrl, today } = o;
  const pageDates = o.pageDates ?? {};
  // Blog index: the newest updated_at (else created_at) among the published articles of its language.
  const newestArticle: Record<string, string> = {};
  const hasArticles = new Set<string>();
  for (const article of articles) {
    const lang = (article.language || '').trim().toLowerCase();
    hasArticles.add(lang);
    const day = dateOf(article.updated_at || article.created_at);
    if (day && (!newestArticle[lang] || day > newestArticle[lang])) newestArticle[lang] = day;
  }
  const staticEntries: string[] = [];
  for (const page of STATIC_PAGES) {
    const hreflang = buildStaticPageHreflang(siteUrl, page);
    for (const lang of SITEMAP_LANGUAGES) {
      const lastmod = page.key === 'blog' ? (newestArticle[lang] ?? null) : dateOf(pageDates[lang]?.[page.key]);
      staticEntries.push(buildStaticUrlEntry(siteUrl, lang, page, lastmod, hreflang));
    }
  }
  let materialUrls = 0;
  if (o.materialPages !== false) {
    const entries = [...materialEntries(siteUrl, MATERIAL_PAGES_LASTMOD), ...serviceSubEntries(siteUrl), ...toolEntries(siteUrl, o.tools ?? [])];
    materialUrls = entries.length;
    staticEntries.push(...entries);
  }

  const categoryEntries = buildCategoryEntries(siteUrl, newestArticle, SITEMAP_LANGUAGES.filter((l) => hasArticles.has(l)));
  for (const entry of categoryEntries) staticEntries.push(entry);

  const translationGroups = new Map<string, SitemapArticle[]>();
  const orphanArticles: SitemapArticle[] = [];
  for (const article of articles) {
    const normalizedLang = (article.language || '').trim().toLowerCase();
    if (!SITEMAP_LANGUAGES.includes(normalizedLang)) continue;
    if (article.translation_id) {
      let group = translationGroups.get(article.translation_id);
      if (!group) {
        group = [];
        translationGroups.set(article.translation_id, group);
      }
      group.push(article);
    } else {
      orphanArticles.push(article);
    }
  }

  const blogEntries: string[] = [];
  for (const [, siblings] of translationGroups) {
    for (const article of siblings) blogEntries.push(buildBlogUrlEntry(siteUrl, article, siblings, today));
  }
  for (const article of orphanArticles) blogEntries.push(buildBlogUrlEntry(siteUrl, article, [article], today));

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${staticEntries.join('\n')}
${blogEntries.join('\n')}
</urlset>`;

  return { xml, urls: staticEntries.length + blogEntries.length, categoryUrls: categoryEntries.length, materialUrls, articles: articles.length, groups: translationGroups.size, orphans: orphanArticles.length };
}

/** Number of <url> elements of an XML text (the live stats count). */
export function countUrlElements(xml: string): number {
  return (xml.match(/<url>/g) || []).length;
}

/** Every page address of the sitemap for these articles and live calculators, each once, in sitemap order (static pages first). Read from the
 *  built XML, so a page kind that is added to the sitemap is in this list as well. */
export function sitemapUrls(articles: readonly SitemapArticle[], siteUrl: string, tools: readonly LivePage[] = []): string[] {
  const { xml } = buildSitemapXml(articles, { siteUrl, today: '1970-01-01', tools });
  return [...new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&(?:lt|gt|quot|apos|#39|amp);/g, (e) => UNESCAPED[e])))];
}

const UNESCAPED: Readonly<Record<string, string>> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'", '&amp;': '&' };

export type MonitoredUrlRow = {
  url: string;
  label: string;
  language: string;
  service_type: 'blog_article';
  priority: 5;
};

/** gsc_monitored_urls rows of the articles (languages outside the 14 left out). */
export function monitoredUrlRows(articles: readonly SitemapArticle[], siteUrl: string): MonitoredUrlRow[] {
  const rows: MonitoredUrlRow[] = [];
  for (const article of articles) {
    const lang = (article.language || '').trim().toLowerCase();
    if (!SITEMAP_LANGUAGES.includes(lang)) continue;
    const blogSlug = SLUGS[lang]?.blog || 'blog';
    rows.push({
      url: encodeSitemapUrl(`${siteUrl}/${lang}/${blogSlug}/${article.slug}`),
      label: `${lang.toUpperCase()} — ${article.slug}`.slice(0, 200),
      language: lang,
      service_type: 'blog_article',
      priority: 5,
    });
  }
  return rows;
}

/** Sort key of a PostgreSQL timestamptz text (microseconds since the epoch; null for an unreadable value). */
export function instantKey(ts: string | null | undefined): number | null {
  if (!ts) return null;
  const ms = Date.parse(ts);
  if (!Number.isFinite(ms)) return null;
  const fraction = /\.(\d+)/.exec(ts)?.[1] ?? '';
  const micro = Number((fraction + '000000').slice(3, 6));
  return ms * 1000 + micro;
}

/** Rows in the live query order: language ascending, then updated_at descending (NULLs first, as PostgreSQL). */
export function sortLikeLive<T extends SitemapArticle>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const la = a.language ?? '';
    const lb = b.language ?? '';
    if (la !== lb) return la < lb ? -1 : 1;
    const ka = instantKey(a.updated_at);
    const kb = instantKey(b.updated_at);
    if (ka === kb) return 0;
    if (ka === null) return -1;
    if (kb === null) return 1;
    return kb - ka;
  });
}
