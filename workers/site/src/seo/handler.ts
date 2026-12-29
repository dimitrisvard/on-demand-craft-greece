// SEO handler of microns-site (PLAN.md P1-4; ARCHITECTURE.md §6.2 step 4, §6.3, §17).
//
// A copy of the request orchestrator of middleware.ts (default export, :406-678) and its helpers, importing
// middleware/{types,slugs,meta,inject,schema,renderers/*} unchanged, so the same request and the same Supabase
// rows give the same bytes, status and headers as Vercel today. Contract: handleSeo returns null exactly where
// middleware.ts returns undefined (every non-language path included); the router then falls through to the
// static step.
//
// Adapted to Workers (all documented in PLAN.md P1-4 / ARCHITECTURE.md §6.2):
//   - Shell: env.ASSETS.fetch(/index.html), never a self-fetch (H-4). A non-2xx or a thrown fetch is logged as an
//     error (LOG_PREFIX) before returning null, instead of middleware.ts:424-431's silent undefined.
//   - SUPABASE_URL and SUPABASE_ANON_KEY from env (middleware.ts:43, :103-109). A missing value is logged as an
//     error once per request; the helpers then behave as middleware.ts with an empty key (empty values).
//   - Caches: per-isolate Map plus KV SEO_CACHE (./cache.ts, ./supabase.ts). KV reads have a deadline and, for the
//     three lookups middleware.ts races against 2.5 s, run inside that same budget; failed lookups stay in the
//     isolate Map (never KV); KV values carry a shape fingerprint; the Maps are bounded. See cache.ts.
//   - seo.strict_404 (SEO_PARITY.md §7), wired but off by default: see softNotFound below. The FLAGS read has a
//     deadline (FLAG_READ_TIMEOUT_MS) after which the SEO_STRICT_404 fallback applies. A failed database lookup is
//     never a 404; for a one-segment address that is no known page it is repeated once (retryContentPage).
//   - agent.chat (roadmap WP 3.3): while the website assistant is on, the head says on which pages it stands
//     (<meta name="mh-chat">), so the page knows it without a request. Off or unreadable: the bytes are unchanged.

import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { readSiteFlags } from '../site-flags';
import { ownSite } from '../own-site';
import { readWhatsapp, whatsappHead } from '../whatsapp';
import { renderFirstHeader } from '../../../../middleware/renderers/firstHeader';
import { withWhatsappBlock } from '../../../../middleware/renderers/whatsappBlock';
import { hasStaticFile } from '../static';
import { LANGUAGES, SITE_BASE, DEFAULT_IMAGE } from '../../../../middleware/types';
import type { Lang, PageMeta, ParsedRoute, ContentPageSlug } from '../../../../middleware/types';
import { resolvePageType, localizedPath, localizedContentSlug, quoteRequestRedirectTarget } from '../../../../middleware/slugs';
import { getMeta } from '../../../../middleware/meta';
import { buildHreflangTags, escapeHtml, rewriteHtml } from '../../../../middleware/inject';
import { articleSchema, breadcrumbSchema, organizationSchema, websiteSchemaFromRow } from '../../../../middleware/schema';
import { articleSources, wordCountOf } from '../../../../middleware/articleExtras';
import { blogIndexPath, blogCategoryPath, classifyArticleSlug, loadBlogData, parseBlogPage, relatedArticles, usableImage } from '../../../../middleware/blog';
import { blogCopy, blogCategoryCopy, blogCategoryTitle } from '../../../../middleware/labels/blogLabels';
import { pagedTitle, withBrand } from '../../../../middleware/titles';
import { t } from '../../../../middleware/i18n';
import { renderHomepage } from '../../../../middleware/renderers/homepage';
import { renderServicesIndex } from '../../../../middleware/renderers/servicesIndex';
import { renderServiceDetail } from '../../../../middleware/renderers/serviceDetail';
import { renderIndustries } from '../../../../middleware/renderers/industries';
import { renderSimplePage } from '../../../../middleware/renderers/simplePage';
import { renderBlogIndex, paginationHeadLinks } from '../../../../middleware/renderers/blogIndex';
import { renderBlogCategory, blogCategoryDescription } from '../../../../middleware/renderers/blogCategory';
import { renderArticleFromRow } from '../../../../middleware/renderers/blogArticle';
import { renderContentFromRow } from '../../../../middleware/renderers/contentPage';
import { contentHeadMeta } from '../../../../middleware/labels/contentPageLabels';
import { renderMaterialRoute } from '../../../../middleware/renderers/materials';
import { renderServiceSubRoute } from '../../../../middleware/renderers/serviceSub';
import { bendData } from '../../../../middleware/bend-data/source';
import { renderBendData } from '../../../../middleware/renderers/bendData';
import { renderDrawingCheck } from '../../../../middleware/renderers/drawingCheck';
import { renderDesignOffices } from '../../../../middleware/renderers/designOffices';
import { renderReplacementParts } from '../../../../middleware/renderers/replacementParts';
import { renderSupplierForm } from '../../../../middleware/renderers/supplierForm';
import { supplierFormText } from '../../../../middleware/supplier-form/i18n';
import { supplierFormPath } from '../../../../middleware/supplier-form/slugs';
import { articleToolLink, renderToolRoute, toolMenuLinks, withMenuLinks } from '../../../../middleware/renderers/tools';
import {
  createCaches,
  fetchArticleMeta,
  fetchBlogList,
  fetchContentPage,
  fetchContentPageAlternates,
  fetchEnglishIndex,
  fetchServicePage,
  fetchServicePageList,
  fetchTranslationSlugs,
  retryContentPage,
  type SeoCaches,
  type SupabaseIo,
} from './supabase';
import { isClientRoute } from './clientRoutes';
import { contentAliasRedirectTarget, educationPath } from '../../../../middleware/legal';
import { legalStaticDocument } from '../../../../middleware/renderers/legalPage';
import { fetchShell, notFoundResponse, strict404Enabled, type Shell } from './not-found';
import { supplierFormHead, supplierFormOn } from '../supplier-form';
import { callHead, readCallOffer, withMicrophone } from '../call-offer';
import { withCallBlock } from '../../../../middleware/renderers/callBlock';
import { readTools, toolsHead } from '../tools';
import { backgroundForCategory, backgroundForService, cardUrl, headingFromTitle, type CardBackground, type CardSpec } from '../og/card';
export { FLAG_READ_TIMEOUT_MS, fetchShell, notFoundResponse, strict404Enabled, type Shell } from './not-found';

// ─── URL Parsing (middleware.ts:334-346, verbatim) ────────────────────────────

const LANG_PATH_RE = /^\/(en|de|fr|es|it|nl|pl|pt|sv|da|fi|nb|hu|cs)(\/(.*))?$/;

export function parseRoute(pathname: string): ParsedRoute | null {
  const match = pathname.match(LANG_PATH_RE);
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

// The language and decoded segments of a /{lang} or /{lang}/* path, with the same normalisation as parseRoute;
// null for every other path (the paths outside the Vercel matcher, middleware.ts:682-687).
function languagePath(pathname: string): { lang: Lang; segs: string[] } | null {
  const match = pathname.match(LANG_PATH_RE);
  if (!match) return null;
  const rest = (match[3] || '').replace(/\/$/, '');
  const segs = rest ? rest.split('/').filter(Boolean).map((s) => {
    try { return decodeURIComponent(s); } catch { return s; }
  }) : [];
  return { lang: match[1] as Lang, segs };
}

// ─── Hreflang Builders (middleware.ts:350-372) ────────────────────────────────

function staticHreflangs(pathFor: (lang: Lang) => string): string {
  return buildHreflangTags(pathFor);
}

function contentPageHreflang(
  canonical: ContentPageSlug,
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

// ─── Soft-404 classes (SEO_PARITY.md §7.1) ────────────────────────────────────

// The S-xx class of a language path the handler has no document for. S-06 and S-07 are answered with the
// parent document (not null), so they never reach this; S-10 and S-11 are non-language paths.
export type Soft404Class = 'S-01' | 'S-02' | 'S-03' | 'S-04' | 'S-05' | 'S-08' | 'S-09';

export function soft404Class(lang: Lang, segs: readonly string[], route: ParsedRoute | null): Soft404Class {
  if (route?.type === 'blog-article') return (route.blogSlug ?? '').includes('/') ? 'S-05' : 'S-04';
  if (segs.length === 1) return segs[0].endsWith('.html') ? 'S-09' : 'S-01';
  if (segs.length >= 3) {
    const first = resolvePageType(lang, segs.slice(0, 1));
    return first?.type === 'services-index' ? 'S-03' : 'S-08';
  }
  const first = resolvePageType(lang, segs.slice(0, 1));
  return first?.type === 'services-index' ? 'S-03' : 'S-02';
}

// ─── Handler ──────────────────────────────────────────────────────────────────


export interface SeoHandlerOptions {
  // Tests only. Production uses the global fetch, looked up at call time.
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
}

/** Filled by handleSeo when it renders a page: what that page's preview card shows (src/og/route.ts). */
export interface SeoCardOut {
  card?: CardSpec;
}

export interface SeoHandler {
  handleSeo(request: Request, env: Env, ctx: ExecutionContext, out?: SeoCardOut): Promise<Response | null>;
  // The isolate caches of this instance (tests clear the Map tier to exercise KV).
  readonly caches: SeoCaches;
}

/** As workers/ops/src/chat/settings.ts reads it: an unknown value never means more pages. */
function chatPagesOf(pages: unknown): 'all' | 'services' | 'articles' {
  return pages === undefined || pages === 'all' ? 'all' : pages === 'services' ? 'services' : 'articles';
}

function logError(msg: string, fields: Record<string, unknown>): void {
  console.error(`${LOG_PREFIX} ${JSON.stringify({ msg, ...fields })}`);
}

// /{lang}/quote-request -> /{lang}/<quote slug>, 301, query string kept (rebuild Phase 2 item 4). Same answer as
// middleware.ts.
export function quoteRequestRedirect(target: string, url: URL): Response {
  return new Response(null, { status: 301, headers: { Location: target + url.search } });
}

export function createSeoHandler(options: SeoHandlerOptions = {}): SeoHandler {
  const caches = createCaches();
  const doFetch = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));

  // Called wherever middleware.ts returns undefined for a /{lang} path. Flag off (default): log would_404 and
  // return null (today's soft 404). Flag on: 404 with the shell and the SPA fallback's headers, except for real
  // client routes, real static files, and misses caused by a failed Supabase lookup.
  async function softNotFound(
    env: Env, url: URL, route: ParsedRoute | null, shell: Shell | null, degraded: boolean,
  ): Promise<Response | null> {
    const lp = languagePath(url.pathname);
    if (!lp) return null;
    if (isClientRoute(lp.lang, lp.segs)) return null;
    const cls = soft404Class(lp.lang, lp.segs, route);
    const strict = await strict404Enabled(env, url.pathname);
    if (!strict) {
      console.log(JSON.stringify({ msg: 'would_404', path: url.pathname, class: cls }));
      return null;
    }
    if (degraded) {
      logError('seo_strict_404_skipped', { path: url.pathname, class: cls, reason: 'supabase_lookup_failed' });
      return null;
    }
    if (await hasStaticFile(url, env)) return null;
    const doc = shell ?? (await fetchShell(env, url));
    if (!doc) return null;
    return notFoundResponse(doc, lp.lang, ownSite(env, url));
  }

  async function handleSeo(request: Request, env: Env, ctx: ExecutionContext, out?: SeoCardOut): Promise<Response | null> {
    const url = new URL(request.url);
    const quoteTarget = quoteRequestRedirectTarget(url.pathname);
    if (quoteTarget) return quoteRequestRedirect(quoteTarget, url);
    // Old legal-notice and education addresses (/de/impressum, /fr/mentions-legales, /de/bildung ...) -> the
    // canonical URL, 301 (p4-misc-pages, i18n-public-audit).
    const legalTarget = contentAliasRedirectTarget(url.pathname);
    if (legalTarget) return quoteRequestRedirect(legalTarget, url);
    const route = parseRoute(url.pathname);

    if (!route || route.type === 'other') return softNotFound(env, url, route, null, false);

    const supabaseUrl = (env.SUPABASE_URL || '').replace(/\/+$/, '');
    const anonKey = env.SUPABASE_ANON_KEY || '';
    if (!supabaseUrl || !anonKey) {
      logError('seo_supabase_config_missing', {
        path: url.pathname,
        missing: [!supabaseUrl && 'SUPABASE_URL', !anonKey && 'SUPABASE_ANON_KEY'].filter(Boolean),
      });
    }
    const io: SupabaseIo = {
      fetch: doFetch,
      supabaseUrl,
      anonKey: supabaseUrl ? anonKey : '',
      kv: env.SEO_CACHE,
      waitUntil: (p) => ctx.waitUntil(p),
      state: { degraded: false },
    };

    // Every request gets the full SSR body injected into a <article id="seo-content"> sibling of <div id="root">
    // (middleware.ts:414-419). Fetch the base shell first, as middleware.ts:421-431 does.
    // Beside it the live calculators (roadmap WP 7.6): while none is live the page is exactly the page without them.
    // The website assistant (roadmap WP 3.3) likewise: a tag in the head while its switch is on, else nothing.
    // And what the call button offers (roadmap WP 5.2): null while site.call_button is off.
    // And the number of the WhatsApp link (roadmap WP 9.1): null while site.whatsapp_link is off.
    const [shell, tools, assistant, call, whatsapp] = await Promise.all([fetchShell(env, url), readTools(env, url), readSiteFlags(env, ['agent.chat']), readCallOffer(env, url), readWhatsapp(env, url)]);
    if (!shell) return null;
    const originalHtml = shell.html;
    // The footer link and the page of the supplier enquiry form (roadmap WP 9.5), only while its switch is on.
    const suppliers = supplierFormOn(tools.supplierForm, env, url);

    let meta: PageMeta;
    let canonicalPath: string;
    let hreflangTags: string;
    let jsonLdBlocks: string[] = [];
    let bodyHtml: string | undefined;
    // Diagnostic: 'db' when the body/meta came from Supabase, 'i18n' when the
    // renderer fell back, 'none' for routes that don't source from service_pages.
    let seoSource: 'db' | 'i18n' | 'none' = 'none';
    let robots: string | undefined;
    // Preview card (SEO audit Phase 5.3): heading defaults to the title without the brand.
    let cardHeading: string | undefined;
    let cardLabel = '';
    let cardBackground: CardBackground | null = 'workshop';
    // A real featured image (R2) stays the share image of an article; every other page gets its card.
    let ownImage: string | undefined;

    switch (route.type) {
      case 'homepage': {
        canonicalPath = localizedPath(route.lang, 'homepage');
        hreflangTags = staticHreflangs((l) => localizedPath(l, 'homepage'));
        // Prefer the DB-driven home row. Falls back to the i18n-based renderer
        // for non-EN languages until their rows are seeded.
        // The guides section lists the three newest articles of the language, as React's home page does.
        const [homeRow, homeList] = await Promise.all([
          fetchContentPage(caches, io, route.lang, 'home'),
          fetchBlogList(caches, io, route.lang),
        ]);
        const guides = (homeList ?? []).slice(0, 3);
        if (homeRow) {
          meta = {
            title: homeRow.title.includes('Microns Hub') ? homeRow.title : `${homeRow.title} | Microns Hub`,
            description: homeRow.meta_description,
            ogType: 'website',
            image: DEFAULT_IMAGE,
          };
          seoSource = 'db';
          // Rebuild Phase 4: the body comes from the shared home copy (middleware/labels/homeLabels.ts) that
          // the React home page renders too, so crawler HTML and visible page match. The row keeps title and
          // description.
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
          fetchServicePage(caches, io, route.lang, 'index'),
          fetchServicePageList(caches, io, route.lang),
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
        const [row, svcBlog, flags] = await Promise.all([
          fetchServicePage(caches, io, route.lang, route.serviceId!),
          loadBlogData(route.lang, () => fetchBlogList(caches, io, route.lang), () => fetchEnglishIndex(caches, io)),
          readSiteFlags(env, ['quote.sketch_upload']),
        ]);
        meta = getMeta(route, row);
        canonicalPath = localizedPath(route.lang, 'service-detail', route.serviceId);
        hreflangTags = staticHreflangs((l) => localizedPath(l, 'service-detail', route.serviceId));
        seoSource = row ? 'db' : 'i18n';
        cardBackground = backgroundForService(route.serviceId!);
        const rendered = renderServiceDetail(route.lang, route.serviceId!, row, svcBlog, flags.on('quote.sketch_upload'));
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
        // Rebuild Phase 2 item 8: 18 articles per page (?page=N), self canonical with ?page=N above page 1, rel
        // prev/next, hreflang on page 1 only (the other languages have their own page counts). A page past the end
        // of a list that was read is not found; page=1 and malformed values show page 1 with the plain canonical.
        const { page } = parseBlogPage(url.search);
        const lang = route.lang;
        const data = await loadBlogData(lang, () => fetchBlogList(caches, io, lang), () => fetchEnglishIndex(caches, io));
        const category = route.type === 'blog-category' ? route.blogCategory! : null;
        const rendered = category
          ? renderBlogCategory(lang, category, data, page)
          : renderBlogIndex(lang, data, page);
        if (rendered.outOfRange) return softNotFound(env, url, route, shell, io.state.degraded);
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
        const rendered = renderSimplePage(route.lang, route.type, route.type === 'quote' && (await readSiteFlags(env, ['quote.sketch_upload'])).on('quote.sketch_upload'));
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
        const [firstRow, initialAlternates] = await Promise.all([
          fetchContentPage(caches, io, route.lang, requestedSlug),
          fetchContentPageAlternates(caches, io, requestedSlug),
        ]);
        let row = firstRow;
        // An address nobody knows, and the lookup that would say so failed: ask once more, so that a passing database
        // error does not answer a wrong address with 200 (roadmap WP 1.6). Real pages keep their fallback below.
        if (!row && io.state.degraded && !isClientRoute(route.lang, [requestedSlug])) {
          const second = await retryContentPage(caches, io, route.lang, requestedSlug);
          if (second !== undefined) {
            row = second;
            io.state.degraded = false;
          }
        }
        // The DB row's .slug column is the source of truth for the canonical
        // English slug. Use it for every downstream lookup (alternates,
        // hreflang cluster, legacy-fallback dispatch) so localized URLs like
        // /cs/vzdelavani share the same hreflang group as /en/education etc.
        const canonicalSlug = ((row?.slug as ContentPageSlug | undefined) ?? requestedSlug) as ContentPageSlug;
        // Re-fetch alternates only when the URL segment was a localized form
        // (initialAlternates was looked up by 'vzdelavani' and returned empty;
        // the real cluster lives under the canonical 'education' key).
        const alternates = canonicalSlug !== requestedSlug
          ? await fetchContentPageAlternates(caches, io, canonicalSlug)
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
          // have no legacy renderer; returning null lets React handle it.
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
            return softNotFound(env, url, route, shell, io.state.degraded);
          }
        }
        break;
      }

      case 'materials-index':
      case 'material-detail': {
        // Material pages: static, from middleware/data/materials.ts and the language files (no Supabase lookup).
        const rendered = renderMaterialRoute(route);
        if (!rendered) return softNotFound(env, url, route, shell, io.state.degraded);
        meta = rendered.meta;
        cardBackground = 'materials';
        canonicalPath = rendered.canonicalPath;
        hreflangTags = rendered.hreflangTags;
        bodyHtml = rendered.bodyHtml;
        jsonLdBlocks = rendered.jsonLd;
        break;
      }

      case 'tools-index':
      case 'tool-detail':
      case 'drawing-check':
      case 'bend-data':
      case 'replacement-parts':
      case 'design-offices': {
        // Calculators: static texts and pure functions; the flag site.calculators and the rates decide what is live.
        // The free drawing check (roadmap WP 10.1) follows the same rules with its flag site.drawing_check,
        // the bend data (WP 10.5) with site.bend_data and its source file, "Part no longer available?" (WP 10.7) with site.replacement_parts,
        // the page for design offices (WP 10.8) with portal.design_office.
        // Not live = 404 whatever seo.strict_404 says; after a failed read 503, so a crawler comes back.
        const rendered = route.type === 'drawing-check' ? (tools.drawingCheck ? renderDrawingCheck(route.lang) : null)
          : route.type === 'bend-data' ? (tools.bendData ? renderBendData(route.lang, bendData()!, tools.live) : null)
          : route.type === 'replacement-parts' ? (tools.replacementParts ? renderReplacementParts(route.lang) : null)
          : route.type === 'design-offices' ? (tools.designOffices ? renderDesignOffices(route.lang) : null)
          : renderToolRoute(route, tools);
        if (!rendered) {
          const missing = notFoundResponse(shell, route.lang, ownSite(env, url));
          // An example file is no outage: the page does not exist, whatever the flag says.
          if (!tools.failed || (route.type === 'bend-data' && !bendData())) return missing;
          missing.headers.set('Retry-After', '120');
          missing.headers.set('Cache-Control', 'no-store');
          return new Response(missing.body, { status: 503, headers: missing.headers });
        }
        meta = rendered.meta;
        canonicalPath = rendered.canonicalPath;
        hreflangTags = rendered.hreflangTags;
        bodyHtml = rendered.bodyHtml;
        jsonLdBlocks = rendered.jsonLd;
        break;
      }

      case 'supplier-form': {
        // Supplier enquiry form (roadmap WP 9.5): never indexed. Off = 404, after a failed read 503, as above.
        if (!suppliers) {
          const missing = notFoundResponse(shell, route.lang, ownSite(env, url));
          if (!tools.failed) return missing;
          missing.headers.set('Retry-After', '120');
          missing.headers.set('Cache-Control', 'no-store');
          return new Response(missing.body, { status: 503, headers: missing.headers });
        }
        const rendered = renderSupplierForm(route.lang);
        meta = rendered.meta;
        canonicalPath = rendered.canonicalPath;
        hreflangTags = rendered.hreflangTags;
        bodyHtml = rendered.bodyHtml;
        jsonLdBlocks = rendered.jsonLd;
        robots = rendered.robots;
        break;
      }

      case 'service-sub': {
        // Service sub-pages: static, from middleware/data/serviceSubs.ts and the language files (no Supabase lookup).
        const rendered = renderServiceSubRoute(route);
        if (!rendered) return softNotFound(env, url, route, shell, io.state.degraded);
        meta = rendered.meta;
        cardBackground = backgroundForService(route.serviceId!);
        canonicalPath = rendered.canonicalPath;
        hreflangTags = rendered.hreflangTags;
        bodyHtml = rendered.bodyHtml;
        jsonLdBlocks = rendered.jsonLd;
        break;
      }

      case 'blog-article': {
        const article = await fetchArticleMeta(caches, io, route.lang, route.blogSlug!);
        if (!article) return softNotFound(env, url, route, shell, io.state.degraded);

        const title = article.meta_title || article.title;
        const description = article.meta_description || article.excerpt || '';
        // Never the dead article bucket (amazonaws) as share image or schema image (rebuild Phase 2 item 8).
        const realImage = usableImage(article.featured_image);
        const image = realImage || DEFAULT_IMAGE;

        // Build a map of language → article URL, driven by the translation_id
        // chain. Articles without a translation record only emit self.
        // For languages WITHOUT a published translation the hreflang tag is
        // omitted entirely (never pointed at the blog index), see
        // middleware.ts:607-612.
        const hrefMap: Partial<Record<Lang, string>> = {};
        let englishSlug: string | undefined = route.lang === 'en' ? article.slug : undefined;
        if (article.translation_id) {
          const translations = await fetchTranslationSlugs(caches, io, article.translation_id);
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
        // Category from the English slug of the translation group (middleware/blog.ts); related articles are the
        // same-category neighbours in this language's list (empty when the list could not be read).
        const blogData = await loadBlogData(route.lang, () => fetchBlogList(caches, io, route.lang), () => fetchEnglishIndex(caches, io));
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
          tool: articleToolLink(route.lang, article.translation_id, tools.live),
        });
        seoSource = 'db';
        break;
      }

      default:
        return softNotFound(env, url, route, shell, io.state.degraded);
    }

    // Exactly one Organization node per page, first (rebuild Phase 2 item 3); the other nodes reference it by @id.
    jsonLdBlocks = [organizationSchema(), ...jsonLdBlocks];

    const card: CardSpec = { heading: cardHeading ?? headingFromTitle(meta.title), label: cardLabel, background: cardBackground };
    if (out) out.card = card;
    meta = { ...meta, image: ownImage ?? cardUrl(SITE_BASE, canonicalPath), imageAlt: card.heading };

    const toolLinks = toolMenuLinks(route.lang, tools);
    if (toolLinks.length > 0 && bodyHtml) bodyHtml = withMenuLinks(bodyHtml, educationPath(route.lang), toolLinks);
    if (suppliers && bodyHtml) bodyHtml = withMenuLinks(bodyHtml, localizedPath(route.lang, 'contact'), [{ href: supplierFormPath(route.lang), label: supplierFormText(route.lang).ui.nav }]);
    if (call && bodyHtml && canonicalPath === localizedPath(route.lang, 'contact')) bodyHtml = withCallBlock(bodyHtml, route.lang, call);
    if (whatsapp && bodyHtml && canonicalPath === localizedPath(route.lang, 'contact')) bodyHtml = withWhatsappBlock(bodyHtml, route.lang, whatsapp);
    let modifiedHtml = rewriteHtml(originalHtml, {
      meta, lang: route.lang, canonicalPath, hreflangTags, jsonLdBlocks, bodyHtml, robots,
      // A tenant's domain is another company: React draws its header there.
      headerHtml: ownSite(env, url) ? renderFirstHeader(route.lang, { path: canonicalPath, call: call !== null }) : '',
      ...(assistant.on('agent.chat') ? { chatPages: chatPagesOf(assistant.value('agent.chat').pages) } : {}),
    });
    // The React header and footer show the link "Calculators" when this tag is there, and the calculator pages open from
    // it without a request (src/lib/tools.ts).
    const head = toolsHead(tools, route.type === 'tools-index' || route.type === 'tool-detail') + callHead(call) + whatsappHead(whatsapp) + (suppliers ? supplierFormHead : '');
    const rules = route.type === 'bend-data' && tools.bendData ? `  <meta name="mh-bend-rules" content="${escapeHtml(JSON.stringify(bendData()))}" />\n` : '';
    if (head) modifiedHtml = modifiedHtml.replace('</head>', () => `${head}${rules}  </head>`);

    return new Response(modifiedHtml, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'X-Seo-Source': seoSource,
        ...withMicrophone(call),
      },
    });
  }

  return { handleSeo, caches };
}

const defaultHandler = createSeoHandler();

export async function handleSeo(request: Request, env: Env, ctx: ExecutionContext, out?: SeoCardOut): Promise<Response | null> {
  return defaultHandler.handleSeo(request, env, ctx, out);
}
