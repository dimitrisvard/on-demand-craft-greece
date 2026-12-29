/**
 * Vercel Routing Middleware — SEO Body + Meta Injection for Microns Hub
 *
 * Problem: Every non-blog page returned the same static index.html shell with
 * only per-page <head> tags injected — Googlebot received 0 chars of body
 * content on ~180 URLs (homepage, services index, 82 service details,
 * industries, blog index, about/contact/quote/our-work).
 *
 * Solution: On every language-prefixed route this middleware:
 *   1. Parses the URL via the localized slug map (middleware/slugs.ts).
 *   2. Rewrites <head> tags (title/description/OG/Twitter/canonical/hreflang)
 *      using clean-UTF-8 strings pulled from src/locales/<lang>/translation.json
 *      (no more hardcoded mojibake).
 *   3. For crawler requests, also injects a <article id="seo-content"> block
 *      adjacent to <div id="root"> with fully rendered body HTML. Regular
 *      users get the byte-identical shell they had before, so React
 *      hydration is unaffected.
 *
 * Route types handled: homepage, services-index, service-detail (82 URLs),
 * industries, blog-index, blog-article (existing Supabase-backed path),
 * about, contact, quote, our-work.
 *
 * Safety: <article id="seo-content" hidden> is a sibling of <div id="root">,
 * not inside it, so React's hydrateRoot is unaffected.
 */

import { LANGUAGES, Lang, PageMeta, ParsedRoute, SITE_BASE, DEFAULT_IMAGE, ContentPageSlug } from './middleware/types';
import { resolvePageType, localizedPath, localizedContentSlug, quoteRequestRedirectTarget } from './middleware/slugs';
import { getMeta } from './middleware/meta';
import { buildHreflangTags, rewriteHtml, rewriteNotFoundHtml } from './middleware/inject';
import { articleSchema, contentPageSchemaFromRow, breadcrumbSchema, faqPageSchemaFromRow, websiteSchemaFromRow, organizationSchema } from './middleware/schema';
import { t } from './middleware/i18n';
import { renderNotFound } from './middleware/renderers/notFound';
import { renderFirstHeader } from './middleware/renderers/firstHeader';
import { isClientRoute } from './workers/site/src/seo/clientRoutes';
import { renderHomepage } from './middleware/renderers/homepage';
import { renderServicesIndex } from './middleware/renderers/servicesIndex';
import { renderServiceDetail } from './middleware/renderers/serviceDetail';
import { renderIndustries } from './middleware/renderers/industries';
import { renderSimplePage } from './middleware/renderers/simplePage';
import { renderBlogIndex, paginationHeadLinks } from './middleware/renderers/blogIndex';
import { renderBlogCategory, blogCategoryDescription } from './middleware/renderers/blogCategory';
import {
  BLOG_EN_INDEX_QUERY, BLOG_LIST_QUERY, blogCategoryPath, blogIndexPath, classifyArticleSlug, englishIndexFromRows,
  loadBlogData, parseBlogPage, relatedArticles, usableImage, type BlogListRow, type EnglishIndex,
} from './middleware/blog';
import { blogCopy, blogCategoryCopy, blogCategoryTitle } from './middleware/labels/blogLabels';
import { pagedTitle, withBrand } from './middleware/titles';
import { renderArticleFromRow } from './middleware/renderers/blogArticle';
import { renderContentFromRow, ContentPageRow } from './middleware/renderers/contentPage';
import { contentAliasRedirectTarget } from './middleware/legal';
import { legalStaticDocument } from './middleware/renderers/legalPage';
import { contentHeadMeta } from './middleware/labels/contentPageLabels';
import { renderMaterialRoute } from './middleware/renderers/materials';
import { renderServiceSubRoute } from './middleware/renderers/serviceSub';
import { articleSources, wordCountOf } from './middleware/articleExtras';
import { backgroundForCategory, backgroundForService, cardUrl, headingFromTitle, type CardBackground, type CardSpec } from './workers/site/src/og/card';

// ─── Constants ────────────────────────────────────────────────────────────────

const SUPABASE_URL = 'https://cfjrtmtaitwzggzpkhxi.supabase.co';
const CACHE_TTL = 60 * 60 * 1000; // 1 hour

// ─── Types ────────────────────────────────────────────────────────────────────

interface ArticleMeta {
  title: string;
  slug: string;
  meta_title: string | null;
  meta_description: string | null;
  excerpt: string | null;
  featured_image: string | null;
  featured_image_alt: string | null;
  language: string;
  created_at: string;
  updated_at: string;
  translation_id: string | null;
  content: string | null;
}

type ArticleListItem = BlogListRow;

type TranslationMap = Record<string, string>;

export interface ServicePageRow {
  slug: string;
  language: string;
  localized_slug: string | null;
  title: string;
  meta_description: string;
  h1: string;
  tagline: string;
  lead_paragraph: string;
  capabilities: Array<{ label: string; detail: string }>;
  applications: Array<{ name: string; description: string }>;
  materials: Array<{ material: string; grade: string; properties: string; uses: string }>;
  tolerances: Array<{ spec: string; value: string; notes?: string }>;
  process_steps: Array<{ step: number; title: string; description: string }>;
  lead_times: Array<{ tier: string; quantity_range: string; working_days: string }>;
  faq: Array<{ question: string; answer: string }>;
  differentiators: Array<{ title: string; description: string }>;
  cross_links: Array<{ slug: string; label: string; description: string }>;
}

// ─── Caches ───────────────────────────────────────────────────────────────────

const articleCache = new Map<string, { data: ArticleMeta | null; expires: number }>();
const translationCache = new Map<string, { data: TranslationMap; expires: number }>();
const listCache = new Map<string, { data: ArticleListItem[]; expires: number }>();
const enIndexCache = new Map<string, { data: EnglishIndex; expires: number }>();
const servicePageCache = new Map<string, { data: ServicePageRow | null; expires: number }>();
const servicePageListCache = new Map<string, { data: ServicePageRow[]; expires: number }>();
const contentPageCache = new Map<string, { data: ContentPageRow | null; expires: number }>();

// Lookups whose last attempt failed (no anon key, HTTP error, exception, timeout), keyed like the caches. With
// SEO_STRICT_404 on, a miss caused by a failed lookup must stay a soft answer, never a 404 (the Worker does the
// same with io.state.degraded): a Supabase outage must not turn every article into a 404.
const failedLookups = new Set<string>();

// ─── Supabase Helpers ─────────────────────────────────────────────────────────

function getAnonKey(): string {
  try {
    return process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  } catch {
    return '';
  }
}

async function fetchArticleMeta(lang: string, slug: string): Promise<ArticleMeta | null> {
  const cacheKey = `${lang}:${slug}`;
  const cached = articleCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.data;

  const anonKey = getAnonKey();
  if (!anonKey) { failedLookups.add(`art:${cacheKey}`); return null; }

  const selectFields = 'title,slug,meta_title,meta_description,excerpt,featured_image,featured_image_alt,language,created_at,updated_at,translation_id,content';

  try {
    const url = `${SUPABASE_URL}/rest/v1/articles?slug=eq.${encodeURIComponent(slug)}&language=eq.${lang}&status=eq.published&select=${selectFields}&limit=1`;
    const res = await fetch(url, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    if (!res.ok) { failedLookups.add(`art:${cacheKey}`); return null; }
    const data = await res.json();
    const article = data?.[0] ?? null;
    failedLookups.delete(`art:${cacheKey}`);
    const expiresIn = article ? CACHE_TTL : NEGATIVE_CACHE_TTL;
    articleCache.set(cacheKey, { data: article, expires: Date.now() + expiresIn });
    return article;
  } catch {
    failedLookups.add(`art:${cacheKey}`);
    return null;
  }
}

async function fetchTranslationSlugs(translationId: string): Promise<TranslationMap> {
  const cached = translationCache.get(translationId);
  if (cached && cached.expires > Date.now()) return cached.data;

  const anonKey = getAnonKey();
  if (!anonKey) return {};

  try {
    const url = `${SUPABASE_URL}/rest/v1/articles?translation_id=eq.${translationId}&status=eq.published&select=language,slug`;
    const res = await fetch(url, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    if (!res.ok) return {};
    const rows: { language: string; slug: string }[] = await res.json();
    const map: TranslationMap = {};
    for (const row of rows) map[row.language] = row.slug;
    translationCache.set(translationId, { data: map, expires: Date.now() + CACHE_TTL });
    return map;
  } catch {
    return {};
  }
}

// Every published article of a language (blog index, category pages, related articles; rebuild Phase 2 item 8).
// null on a failed lookup, so a page number is never answered 404 because Supabase could not be asked.
async function fetchBlogList(lang: string): Promise<ArticleListItem[] | null> {
  const cacheKey = `list:${lang}`;
  const cached = listCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.data;

  const anonKey = getAnonKey();
  if (!anonKey) return null;

  try {
    const url = `${SUPABASE_URL}/rest/v1/articles?language=eq.${lang}&${BLOG_LIST_QUERY}`;
    const res = await fetch(url, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    if (!res.ok) return null;
    const rows: ArticleListItem[] = await res.json();
    listCache.set(cacheKey, { data: rows, expires: Date.now() + CACHE_TTL });
    return rows;
  } catch {
    return null;
  }
}

// translation_id -> English slug, for the categories of the other languages.
async function fetchEnglishIndex(): Promise<EnglishIndex | null> {
  const cached = enIndexCache.get('en');
  if (cached && cached.expires > Date.now()) return cached.data;

  const anonKey = getAnonKey();
  if (!anonKey) return null;

  try {
    const url = `${SUPABASE_URL}/rest/v1/articles?${BLOG_EN_INDEX_QUERY}`;
    const res = await fetch(url, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    if (!res.ok) return null;
    const index = englishIndexFromRows(await res.json());
    enIndexCache.set('en', { data: index, expires: Date.now() + CACHE_TTL });
    return index;
  } catch {
    return null;
  }
}

const SERVICE_PAGE_SELECT = [
  'slug', 'language', 'localized_slug',
  'title', 'meta_description', 'h1', 'tagline', 'lead_paragraph',
  'capabilities', 'applications', 'materials', 'tolerances',
  'process_steps', 'lead_times', 'faq', 'differentiators', 'cross_links',
].join(',');

// Negative-cache window for misses. We do NOT bake null into the 1-hour
// successful-fetch cache, because a single cold-start timeout would then
// poison that slug on the isolate for an hour. Instead, a miss is eligible
// for retry after NEGATIVE_CACHE_TTL so the row can recover.
const NEGATIVE_CACHE_TTL = 30 * 1000;
const SERVICE_FETCH_TIMEOUT_MS = 2500;

async function fetchServicePageRaw(lang: string, slug: string): Promise<ServicePageRow | null> {
  const anonKey = getAnonKey();
  if (!anonKey) return null;
  try {
    const url = `${SUPABASE_URL}/rest/v1/service_pages`
      + `?slug=eq.${encodeURIComponent(slug)}`
      + `&language=eq.${lang}`
      + `&status=eq.published`
      + `&select=${SERVICE_PAGE_SELECT}&limit=1`;
    const res = await fetch(url, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Fetch one service_pages row for the requested language only. Returns null
 * on miss — callers fall back to the existing i18n-based renderer so non-EN
 * languages without a DB row keep their translated SSR body instead of being
 * switched to raw EN content.
 */
export async function fetchServicePage(lang: string, slug: string): Promise<ServicePageRow | null> {
  const cacheKey = `sp:${lang}:${slug}`;
  const cached = servicePageCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.data;

  const timeout = new Promise<ServicePageRow | null>(
    (resolve) => setTimeout(() => resolve(null), SERVICE_FETCH_TIMEOUT_MS),
  );
  const row = await Promise.race([fetchServicePageRaw(lang, slug), timeout]);
  // Successful fetches cache for the full TTL; misses only briefly, so a
  // transient network blip cannot poison the slug for an hour.
  const expiresIn = row ? CACHE_TTL : NEGATIVE_CACHE_TTL;
  servicePageCache.set(cacheKey, { data: row, expires: Date.now() + expiresIn });
  return row;
}

export async function fetchServicePageList(lang: string): Promise<ServicePageRow[]> {
  const cacheKey = `splist:${lang}`;
  const cached = servicePageListCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.data;

  const anonKey = getAnonKey();
  if (!anonKey) return [];

  const fetchForLang = async (): Promise<ServicePageRow[]> => {
    try {
      const url = `${SUPABASE_URL}/rest/v1/service_pages`
        + `?language=eq.${lang}`
        + `&status=eq.published`
        + `&slug=neq.index`
        + `&select=${SERVICE_PAGE_SELECT}&order=slug`;
      const res = await fetch(url, {
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      });
      if (!res.ok) return [];
      return (await res.json()) as ServicePageRow[];
    } catch {
      return [];
    }
  };

  const timeout = new Promise<ServicePageRow[]>(
    (resolve) => setTimeout(() => resolve([]), SERVICE_FETCH_TIMEOUT_MS),
  );
  const rows = await Promise.race([fetchForLang(), timeout]);
  const expiresIn = rows.length ? CACHE_TTL : NEGATIVE_CACHE_TTL;
  servicePageListCache.set(cacheKey, { data: rows, expires: Date.now() + expiresIn });
  return rows;
}

const CONTENT_PAGE_SELECT = [
  'slug', 'language', 'localized_slug',
  'title', 'meta_description', 'h1', 'tagline', 'lead_paragraph',
  'sections', 'faq', 'cross_links', 'internal_links',
  'schema_type', 'structured_data',
].join(',');

async function fetchContentPageRaw(lang: string, slug: string): Promise<ContentPageRow | null> {
  const failKey = `cp:${lang}:${slug}`;
  const anonKey = getAnonKey();
  if (!anonKey) { failedLookups.add(failKey); return null; }
  try {
    // Match either the canonical slug OR the language-specific localized_slug
    // so non-EN URLs (e.g. /fr/a-propos) resolve even when the route parser
    // handed us the raw URL segment instead of the canonical slug.
    const encoded = encodeURIComponent(slug);
    const url = `${SUPABASE_URL}/rest/v1/content_pages`
      + `?or=(slug.eq.${encoded},localized_slug.eq.${encoded})`
      + `&language=eq.${lang}`
      + `&status=eq.published`
      + `&select=${CONTENT_PAGE_SELECT}&limit=1`;
    const res = await fetch(url, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    if (!res.ok) { failedLookups.add(failKey); return null; }
    const data = await res.json();
    const row = data?.[0] ?? null;
    failedLookups.delete(failKey);
    if (!row) return null;
    // Normalize content_pages.faq ({q, a}) to the {question, answer} shape used
    // by the existing faqPageSchemaFromRow helper and the renderer.
    if (Array.isArray(row.faq)) {
      row.faq = row.faq.map((f: { q?: string; a?: string; question?: string; answer?: string }) => ({
        question: f.question ?? f.q ?? '',
        answer: f.answer ?? f.a ?? '',
      }));
    } else {
      row.faq = [];
    }
    row.cross_links = Array.isArray(row.cross_links) ? row.cross_links : [];
    row.internal_links = Array.isArray(row.internal_links) ? row.internal_links : [];
    row.sections = Array.isArray(row.sections) ? row.sections : [];
    return row as ContentPageRow;
  } catch {
    failedLookups.add(failKey);
    return null;
  }
}

export async function fetchContentPage(lang: string, slug: string): Promise<ContentPageRow | null> {
  const cacheKey = `cp:${lang}:${slug}`;
  const cached = contentPageCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.data;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ContentPageRow | null>(
    (resolve) => { timer = setTimeout(() => { failedLookups.add(cacheKey); resolve(null); }, SERVICE_FETCH_TIMEOUT_MS); },
  );
  const row = await Promise.race([fetchContentPageRaw(lang, slug), timeout]);
  clearTimeout(timer);
  const expiresIn = row ? CACHE_TTL : NEGATIVE_CACHE_TTL;
  contentPageCache.set(cacheKey, { data: row, expires: Date.now() + expiresIn });
  return row;
}

// ─── URL Parsing ──────────────────────────────────────────────────────────────

function parseRoute(pathname: string): ParsedRoute | null {
  const match = pathname.match(/^\/(en|de|fr|es|it|nl|pl|pt|sv|da|fi|nb|hu|cs)(\/(.*))?$/);
  if (!match) return null;
  const lang = match[1] as Lang;
  const rest = (match[3] || '').replace(/\/$/, '');
  if (!rest) return { lang, type: 'homepage', pathAfterLang: '' };
  // Decode each segment so that non-ASCII slugs (e.g. /fi/palvelut/cnc-työstö
  // arriving as /fi/palvelut/cnc-ty%C3%B6st%C3%B6) match the reverse slug map.
  const segs = rest.split('/').filter(Boolean).map((s) => {
    try { return decodeURIComponent(s); } catch { return s; }
  });
  return resolvePageType(lang, segs);
}

// ─── Hreflang Builders ───────────────────────────────────────────────────────

function staticHreflangs(pathFor: (lang: Lang) => string): string {
  return buildHreflangTags(pathFor);
}

/**
 * Build a hreflang block for a content_pages URL, emitting the correctly
 * localized path for each of the 14 languages. `slugByLang` lets the caller
 * supply overrides from DB rows (content_pages.localized_slug); when an entry
 * is missing we fall back to the SLUGS map, and for DB-only slugs
 * (education / legal-notice / privacy-policy) to the canonical English slug.
 */
function contentPageHreflang(
  canonical: import('./middleware/types').ContentPageSlug,
  slugByLang: Partial<Record<Lang, string | null>> = {},
): string {
  const pathFor = (l: Lang) => `/${l}/${localizedContentSlug(l, canonical, slugByLang[l] ?? null)}`;
  const tags: string[] = [];
  for (const l of LANGUAGES) {
    tags.push(`<link rel="alternate" hreflang="${l}" href="${SITE_BASE}${pathFor(l)}" />`);
  }
  tags.push(`<link rel="alternate" hreflang="x-default" href="${SITE_BASE}${pathFor('en')}" />`);
  return tags.join('\n    ');
}

// ─── Content-page alternates (for hreflang) ──────────────────────────────────
const contentPageAlternatesCache = new Map<string, { data: Record<string, string | null>; expires: number }>();

async function fetchContentPageAlternates(canonical: string): Promise<Record<string, string | null>> {
  const cached = contentPageAlternatesCache.get(canonical);
  if (cached && cached.expires > Date.now()) return cached.data;

  const anonKey = getAnonKey();
  if (!anonKey) return {};

  try {
    const url = `${SUPABASE_URL}/rest/v1/content_pages`
      + `?slug=eq.${encodeURIComponent(canonical)}`
      + `&status=eq.published`
      + `&select=language,localized_slug`;
    const res = await fetch(url, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    if (!res.ok) return {};
    const rows: { language: string; localized_slug: string | null }[] = await res.json();
    const map: Record<string, string | null> = {};
    for (const r of rows) map[r.language] = r.localized_slug;
    contentPageAlternatesCache.set(canonical, {
      data: map,
      expires: Date.now() + (Object.keys(map).length ? CACHE_TTL : NEGATIVE_CACHE_TTL),
    });
    return map;
  } catch {
    return {};
  }
}

// ─── Middleware Entry Point ──────────────────────────────────────────────────

// ─── Real 404s (seo.strict_404; mirror of workers/site/src/seo/handler.ts) ──────
//
// Vercel has no FLAGS namespace: the env var SEO_STRICT_404 ("true") is the switch, off by default. Off: undefined
// (soft 404, the SPA shell with 200), as before. On: the same 404 document as the Worker for /{lang} paths the
// React router has no page for. Conservative where the Worker can check more: a path whose last segment has a dot
// (a possible real file) is never answered 404 here.
function strict404(): boolean {
  try {
    return process.env.SEO_STRICT_404 === 'true';
  } catch {
    return false;
  }
}

async function notFound(url: URL, shellHtml?: string): Promise<Response | undefined> {
  if (!strict404()) return undefined;
  const m = url.pathname.match(/^\/(en|de|fr|es|it|nl|pl|pt|sv|da|fi|nb|hu|cs)(\/(.*))?$/);
  if (!m) return undefined;
  const lang = m[1] as Lang;
  const segs = (m[3] || '').replace(/\/$/, '').split('/').filter(Boolean).map((s) => {
    try { return decodeURIComponent(s); } catch { return s; }
  });
  if (isClientRoute(lang, segs)) return undefined;
  if ((segs[segs.length - 1] ?? '').includes('.')) return undefined;
  let html = shellHtml;
  if (html === undefined) {
    try {
      const res = await fetch(new URL('/index.html', url.origin), { headers: { Accept: 'text/html' } });
      if (!res.ok) return undefined;
      html = await res.text();
    } catch {
      return undefined;
    }
  }
  const nf = renderNotFound(lang);
  return new Response(rewriteNotFoundHtml(html, { lang, ...nf, headerHtml: renderFirstHeader(lang) }), {
    status: 404,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'X-Robots-Tag': 'noindex',
    },
  });
}

export default async function middleware(request: Request): Promise<Response | undefined> {
  const url = new URL(request.url);
  // /{lang}/quote-request -> /{lang}/<quote slug>, 301, query kept (same answer as the Worker).
  const quoteTarget = quoteRequestRedirectTarget(url.pathname);
  if (quoteTarget) return new Response(null, { status: 301, headers: { Location: quoteTarget + url.search } });
  // Old legal-notice and education addresses (/de/impressum, /fr/mentions-legales, /de/bildung ...) -> the canonical
  // URL, 301 (same as the Worker).
  const legalTarget = contentAliasRedirectTarget(url.pathname);
  if (legalTarget) return new Response(null, { status: 301, headers: { Location: legalTarget + url.search } });
  const route = parseRoute(url.pathname);

  if (!route || route.type === 'other') return notFound(url);

  // Every request gets the full SSR body injected into a hidden
  // <article id="seo-content"> sibling of <div id="root">. React hydrates into
  // #root untouched; crawlers, SEO tools, and link-preview bots see the full
  // content in view-source. We intentionally do NOT sniff UAs — Google warns
  // against content that varies by UA and the extra bytes for humans are tiny
  // compared to the rest of the bundle.

  // Fetch the base shell (without language prefix so the matcher doesn't loop).
  let originalHtml: string;
  try {
    const indexRes = await fetch(new URL('/index.html', url.origin), {
      headers: { Accept: 'text/html' },
    });
    if (!indexRes.ok) return undefined;
    originalHtml = await indexRes.text();
  } catch {
    return undefined;
  }

  let meta: PageMeta;
  let canonicalPath: string;
  let hreflangTags: string;
  let jsonLdBlocks: string[] = [];
  let bodyHtml: string | undefined;
  // Diagnostic: 'db' when the body/meta came from Supabase, 'i18n' when the
  // renderer fell back, 'none' for routes that don't source from service_pages.
  let seoSource: 'db' | 'i18n' | 'none' = 'none';
  let robots: string | undefined;
  // Preview card (SEO audit Phase 5.3), same as the Worker.
  let cardHeading: string | undefined;
  let cardLabel = '';
  let cardBackground: CardBackground | null = 'workshop';
  let ownImage: string | undefined;

  switch (route.type) {
    case 'homepage': {
      canonicalPath = localizedPath(route.lang, 'homepage');
      hreflangTags = staticHreflangs((l) => localizedPath(l, 'homepage'));
      // Prefer the DB-driven home row. Falls back to the i18n-based renderer
      // for non-EN languages until their rows are seeded.
      // The guides section lists the three newest articles of the language, as React's home page does.
      const [homeRow, homeList] = await Promise.all([fetchContentPage(route.lang, 'home'), fetchBlogList(route.lang)]);
      const guides = (homeList ?? []).slice(0, 3);
      if (homeRow) {
        meta = {
          title: homeRow.title.includes('Microns Hub') ? homeRow.title : `${homeRow.title} | Microns Hub`,
          description: homeRow.meta_description,
          ogType: 'website',
          image: DEFAULT_IMAGE,
        };
        seoSource = 'db';
        // Rebuild Phase 4: body from the shared home copy (middleware/labels/homeLabels.ts), as the React page.
        const rendered = renderHomepage(route.lang, guides);
        bodyHtml = rendered.bodyHtml;
        jsonLdBlocks = [...rendered.jsonLd, websiteSchemaFromRow(homeRow)];
      } else {
        meta = getMeta(route);
        const rendered = renderHomepage(route.lang, guides);
        bodyHtml = rendered.bodyHtml;
        jsonLdBlocks = [...rendered.jsonLd, websiteSchemaFromRow(null)];
      }
      break;
    }

    case 'services-index': {
      const [indexRow, list] = await Promise.all([
        fetchServicePage(route.lang, 'index'),
        fetchServicePageList(route.lang),
      ]);
      meta = getMeta(route, indexRow);
      canonicalPath = localizedPath(route.lang, 'services-index');
      hreflangTags = staticHreflangs((l) => localizedPath(l, 'services-index'));
      seoSource = indexRow ? 'db' : 'i18n';
      const rendered = renderServicesIndex(route.lang, indexRow, list);
      bodyHtml = rendered.bodyHtml;
      jsonLdBlocks = rendered.jsonLd;
      break;
    }

    case 'service-detail': {
      const [row, svcBlog] = await Promise.all([
        fetchServicePage(route.lang, route.serviceId!),
        loadBlogData(route.lang, () => fetchBlogList(route.lang), () => fetchEnglishIndex()),
      ]);
      meta = getMeta(route, row);
      canonicalPath = localizedPath(route.lang, 'service-detail', route.serviceId);
      hreflangTags = staticHreflangs((l) => localizedPath(l, 'service-detail', route.serviceId));
      seoSource = row ? 'db' : 'i18n';
      cardBackground = backgroundForService(route.serviceId!);
      const rendered = renderServiceDetail(route.lang, route.serviceId!, row, svcBlog);
      bodyHtml = rendered.bodyHtml;
      jsonLdBlocks = rendered.jsonLd;
      break;
    }

    case 'industries': {
      meta = getMeta(route);
      canonicalPath = localizedPath(route.lang, 'industries');
      hreflangTags = staticHreflangs((l) => localizedPath(l, 'industries'));
      const rendered = renderIndustries(route.lang);
      bodyHtml = rendered.bodyHtml;
      jsonLdBlocks = rendered.jsonLd;
      break;
    }

    case 'blog-index':
    case 'blog-category': {
      // Rebuild Phase 2 item 8, same as the Worker: 18 per page (?page=N), self canonical, rel prev/next, hreflang on
      // page 1 only; a page past the end of a list that was read is not found.
      const { page } = parseBlogPage(url.search);
      const lang = route.lang;
      const data = await loadBlogData(lang, () => fetchBlogList(lang), () => fetchEnglishIndex());
      const category = route.type === 'blog-category' ? route.blogCategory! : null;
      const rendered = category
        ? renderBlogCategory(lang, category, data, page)
        : renderBlogIndex(lang, data, page);
      if (rendered.outOfRange) return notFound(url, originalHtml);
      const pathFor = (n: number) => (category ? blogCategoryPath(lang, category, n) : blogIndexPath(lang, n));
      const pageWord = blogCopy(lang).page;
      cardLabel = blogCopy(lang).blog;
      if (category) {
        cardBackground = backgroundForCategory(category);
        cardHeading = blogCategoryTitle(lang, category);
        meta = {
          title: pagedTitle(withBrand(blogCategoryTitle(lang, category)), page, pageWord),
          description: blogCategoryDescription(lang, category),
          ogType: 'website',
          image: DEFAULT_IMAGE,
        };
      } else {
        const base = getMeta(route);
        cardHeading = headingFromTitle(base.title);
        meta = { ...base, title: pagedTitle(base.title, page, pageWord) };
      }
      canonicalPath = pathFor(page);
      const alternates = page === 1 ? [staticHreflangs((l) => (category ? blogCategoryPath(l, category) : blogIndexPath(l)))] : [];
      hreflangTags = [...alternates, ...paginationHeadLinks(page, rendered.pages, pathFor)].join('\n    ');
      bodyHtml = rendered.bodyHtml;
      jsonLdBlocks = rendered.jsonLd;
      break;
    }

    case 'about':
    case 'contact':
    case 'quote':
    case 'our-work': {
      meta = getMeta(route);
      canonicalPath = localizedPath(route.lang, route.type);
      hreflangTags = staticHreflangs((l) => localizedPath(l, route.type));
      const rendered = renderSimplePage(route.lang, route.type);
      bodyHtml = rendered.bodyHtml;
      jsonLdBlocks = rendered.jsonLd;
      break;
    }

    case 'cookie-policy':
    case 'terms': {
      // Legal pages without a row (p4-misc-pages): copy from middleware/labels/legalLabels.ts, as React renders.
      const doc = legalStaticDocument(route.lang, route.type);
      meta = doc.meta;
      canonicalPath = doc.canonicalPath;
      hreflangTags = doc.hreflangTags;
      bodyHtml = doc.bodyHtml;
      jsonLdBlocks = doc.jsonLd;
      robots = doc.robots;
      break;
    }

    case 'content-page': {
      // The URL segment that resolvePageType handed us. It may be either
      // the canonical English slug ('education') or a per-language
      // localized_slug ('vzdelavani' for cs). fetchContentPageRaw queries
      // (slug OR localized_slug), so either form finds the row.
      const requestedSlug = route.contentSlug!;
      const [row, initialAlternates] = await Promise.all([
        fetchContentPage(route.lang, requestedSlug),
        fetchContentPageAlternates(requestedSlug),
      ]);
      // The DB row's .slug column is the source of truth for the canonical
      // English slug. Use it for every downstream lookup (alternates,
      // hreflang cluster, legacy-fallback dispatch) so localized URLs like
      // /cs/vzdelavani share the same hreflang group as /en/education etc.
      const canonicalSlug = ((row?.slug as ContentPageSlug | undefined) ?? requestedSlug) as ContentPageSlug;
      // Re-fetch alternates only when the URL segment was a localized form
      // (initialAlternates was looked up by 'vzdelavani' and returned empty;
      // the real cluster lives under the canonical 'education' key).
      const alternates = canonicalSlug !== requestedSlug
        ? await fetchContentPageAlternates(canonicalSlug)
        : initialAlternates;
      const urlSegment = localizedContentSlug(route.lang, canonicalSlug, row?.localized_slug ?? alternates[route.lang] ?? null);
      canonicalPath = `/${route.lang}/${urlSegment}`;
      if (row) {
        // Rule 8: title and description pass the same filter as the visible page (contentPageLabels).
        const head = contentHeadMeta(canonicalSlug, row, route.lang);
        meta = {
          title: head?.title ?? (row.title.includes('Microns Hub') ? row.title : `${row.title} | Microns Hub`),
          description: head?.description ?? row.meta_description,
          ogType: 'website',
          image: DEFAULT_IMAGE,
        };
        hreflangTags = contentPageHreflang(canonicalSlug, alternates);
        seoSource = 'db';
        const rendered = renderContentFromRow(route.lang, row, canonicalSlug, canonicalPath);
        bodyHtml = rendered.bodyHtml;
        jsonLdBlocks = rendered.jsonLd;
      } else {
        // Row missing — fall back so we never regress the 4 existing legacy
        // slugs. The 3 new slugs (education / legal-notice / privacy-policy)
        // have no legacy renderer; returning undefined lets React handle it.
        // Unknown segments that fell through resolvePageType (e.g. typos)
        // also land here with no row and no canonical match → undefined,
        // same outcome as the old "return null from parseRoute" path.
        if (canonicalSlug === 'industries') {
          meta = getMeta({ ...route, type: 'industries' });
          hreflangTags = staticHreflangs((l) => localizedPath(l, 'industries'));
          const rendered = renderIndustries(route.lang);
          bodyHtml = rendered.bodyHtml;
          jsonLdBlocks = rendered.jsonLd;
        } else if (canonicalSlug === 'about' || canonicalSlug === 'contact' || canonicalSlug === 'our-work') {
          meta = getMeta({ ...route, type: canonicalSlug });
          hreflangTags = staticHreflangs((l) => localizedPath(l, canonicalSlug));
          const rendered = renderSimplePage(route.lang, canonicalSlug);
          bodyHtml = rendered.bodyHtml;
          jsonLdBlocks = rendered.jsonLd;
        } else {
          // A failed lookup is not a missing page: stay soft (React decides), as the Worker does.
          if (failedLookups.has(`cp:${route.lang}:${requestedSlug}`)) return undefined;
          return notFound(url, originalHtml);
        }
      }
      break;
    }

    case 'materials-index':
    case 'material-detail': {
      // Material pages: static, from middleware/data/materials.ts and the language files (no Supabase lookup).
      const rendered = renderMaterialRoute(route);
      if (!rendered) return undefined;
      meta = rendered.meta;
      cardBackground = 'materials';
      canonicalPath = rendered.canonicalPath;
      hreflangTags = rendered.hreflangTags;
      bodyHtml = rendered.bodyHtml;
      jsonLdBlocks = rendered.jsonLd;
      break;
    }

    case 'service-sub': {
      // Service sub-pages: static, from middleware/data/serviceSubs.ts and the language files (no Supabase lookup).
      const rendered = renderServiceSubRoute(route);
      if (!rendered) return undefined;
      meta = rendered.meta;
      cardBackground = backgroundForService(route.serviceId!);
      canonicalPath = rendered.canonicalPath;
      hreflangTags = rendered.hreflangTags;
      bodyHtml = rendered.bodyHtml;
      jsonLdBlocks = rendered.jsonLd;
      break;
    }

    case 'blog-article': {
      const article = await fetchArticleMeta(route.lang, route.blogSlug!);
      if (!article) {
        // A failed lookup (Supabase down, no key) is not a missing article: stay soft, as the Worker does.
        if (failedLookups.has(`art:${route.lang}:${route.blogSlug!}`)) return undefined;
        return notFound(url, originalHtml);
      }

      const title = article.meta_title || article.title;
      const description = article.meta_description || article.excerpt || '';
      // Never the dead article bucket (amazonaws) as share image or schema image (rebuild Phase 2 item 8).
      const realImage = usableImage(article.featured_image);
      const image = realImage || DEFAULT_IMAGE;

      // Build a map of language → article URL, driven by the translation_id
      // chain. Articles without a translation record only emit self.
      // IMPORTANT: for languages WITHOUT a published translation we must OMIT
      // the hreflang tag entirely — do NOT point at /:lang/blog (the index).
      // Index URLs fail Google's bidirectional reciprocity check (the index
      // doesn't link back), which would invalidate the whole cluster. Canonical
      // already prevents duplicate-content; hreflang is strictly a targeting
      // hint, so the correct fallback is "omit".
      const hrefMap: Partial<Record<Lang, string>> = {};
      let englishSlug: string | undefined = route.lang === 'en' ? article.slug : undefined;
      if (article.translation_id) {
        const translations = await fetchTranslationSlugs(article.translation_id);
        englishSlug = englishSlug ?? translations.en;
        for (const l of LANGUAGES) {
          if (translations[l]) {
            hrefMap[l] = localizedPath(l, 'blog-article', translations[l]);
          }
        }
      }
      // Always include self, even when translation_id is NULL or the
      // translation row for this language is absent from the chain.
      hrefMap[route.lang] = localizedPath(route.lang, 'blog-article', article.slug);

      // x-default points at the EN translation when available; falls back to
      // the current language for single-language (imported) articles.
      const xDefaultPath = hrefMap.en || hrefMap[route.lang]!;

      const hreflangParts: string[] = [];
      for (const l of LANGUAGES) {
        const p = hrefMap[l];
        if (p) {
          hreflangParts.push(`<link rel="alternate" hreflang="${l}" href="${SITE_BASE}${p}" />`);
        }
      }
      hreflangParts.push(`<link rel="alternate" hreflang="x-default" href="${SITE_BASE}${xDefaultPath}" />`);

      const canonicalUrl = `${SITE_BASE}${localizedPath(route.lang, 'blog-article', article.slug)}`;
      canonicalPath = localizedPath(route.lang, 'blog-article', article.slug);
      hreflangTags = hreflangParts.join('\n    ');
      // Category from the English slug of the translation group; related articles = same-category neighbours.
      const blogData = await loadBlogData(route.lang, () => fetchBlogList(route.lang), () => fetchEnglishIndex());
      // The list row's category first (the same value React shows), the classifier when the list has no row.
      const articleCategory = blogData.rows.find((r) => r.slug === article.slug)?.category ?? classifyArticleSlug(englishSlug ?? article.slug);
      const related = relatedArticles(blogData.rows, { slug: article.slug, category: articleCategory });
      const categoryName = blogCategoryCopy(route.lang, articleCategory).name;
      // Article headline = the article title (not the meta title); image only when the article has a usable one;
      // true dateModified; breadcrumb Home > Blog > category > article, as the visible breadcrumb.
      jsonLdBlocks = [
        articleSchema({
          lang: route.lang, headline: article.title, description,
          createdAt: article.created_at, updatedAt: article.updated_at,
          image: realImage || cardUrl(SITE_BASE, canonicalPath), url: canonicalUrl, section: categoryName,
          wordCount: wordCountOf(article.content),
          citations: articleSources(article.content),
        }),
        breadcrumbSchema(route.lang, [
          { name: t(route.lang, 'home', 'Home'), path: localizedPath(route.lang, 'homepage') },
          { name: blogCopy(route.lang).blog, path: localizedPath(route.lang, 'blog-index') },
          { name: categoryName, path: blogCategoryPath(route.lang, articleCategory) },
          { name: article.title, path: canonicalPath },
        ]),
      ];
      meta = { title, description, ogType: 'article', image };
      ownImage = realImage || undefined;
      cardHeading = article.title;
      cardLabel = categoryName;
      cardBackground = backgroundForCategory(articleCategory);
      bodyHtml = renderArticleFromRow({
        lang: route.lang,
        title: article.title,
        content: article.content,
        featuredImage: article.featured_image,
        featuredImageAlt: article.featured_image_alt,
        createdAt: article.created_at,
        updatedAt: article.updated_at,
        blogIndexPath: localizedPath(route.lang, 'blog-index'),
        category: articleCategory,
        related,
        translationId: article.translation_id,
      });
      seoSource = 'db';
      break;
    }

    default:
      return notFound(url, originalHtml);
  }

  // Exactly one Organization node per page, first (rebuild Phase 2 item 3); the other nodes reference it by @id.
  jsonLdBlocks = [organizationSchema(), ...jsonLdBlocks];

  const card: CardSpec = { heading: cardHeading ?? headingFromTitle(meta.title), label: cardLabel, background: cardBackground };
  meta = { ...meta, image: ownImage ?? cardUrl(SITE_BASE, canonicalPath), imageAlt: card.heading };

  const modifiedHtml = rewriteHtml(originalHtml, {
    meta, lang: route.lang, canonicalPath, hreflangTags, jsonLdBlocks, bodyHtml, robots,
    headerHtml: renderFirstHeader(route.lang, { path: canonicalPath }),
  });

  return new Response(modifiedHtml, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'X-Seo-Source': seoSource,
    },
  });
}

// ─── Matcher Configuration ────────────────────────────────────────────────────

export const config = {
  matcher: [
    '/(en|de|fr|es|it|nl|pl|pt|sv|da|fi|nb|hu|cs)',
    '/(en|de|fr|es|it|nl|pl|pt|sv|da|fi|nb|hu|cs)/(.*)',
  ],
};
