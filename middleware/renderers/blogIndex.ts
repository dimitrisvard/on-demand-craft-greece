// Crawler HTML of the blog index (/{lang}/{blog}?page=N) and the list, topic and pagination blocks shared with the
// category pages (rebuild Phase 2 item 8). Same rows, order, H1 and H2s as src/pages/BlogIndex.tsx:
//   H1 blog title; H2 newest article (page 1 only, it is the first of the page's 18); H2 "All articles"; H2 CTA.
import type { Lang } from '../types';
import { SITE_BASE } from '../types';
import { t } from '../i18n';
import { localizedPath } from '../slugs';
import { escapeHtml, renderFooterLinks, renderBreadcrumbs } from './common';
import { breadcrumbSchema, collectionPageSchema } from '../schema';
import {
  BLOG_CATEGORIES, blogArticlePath, blogCategoryPath, blogIndexPath, pageCount, pageNumbers, pageSlice,
  type BlogCategory, type BlogData, type CategorisedRow,
} from '../blog';
import { blogCategoryCopy, blogCopy } from '../labels/blogLabels';
import { homeCopy } from '../labels/homeLabels';
import { pageMetaDescription } from '../labels/pageMetaLabels';

export type { BlogData };

export interface BlogListingResult {
  bodyHtml: string;
  jsonLd: string[];
  pages: number;
  // the requested page is past the last page of a list that was read: the caller answers not found
  outOfRange: boolean;
}

/** Topic navigation: the blog index and the five category pages; the current one is marked. */
export function renderTopicNav(lang: Lang, current: BlogCategory | null): string {
  const c = blogCopy(lang);
  const items = [
    { href: blogIndexPath(lang), label: c.allTopics, on: current === null },
    ...BLOG_CATEGORIES.map((cat) => ({ href: blogCategoryPath(lang, cat), label: blogCategoryCopy(lang, cat).name, on: current === cat })),
  ];
  const lis = items.map((i) => `      <li><a href="${i.href}"${i.on ? ' aria-current="page"' : ''}>${escapeHtml(i.label)}</a></li>`).join('\n');
  return `  <nav aria-label="${escapeHtml(c.topics)}">\n    <ul>\n${lis}\n    </ul>\n  </nav>`;
}

/** Ordered list of article links with their category. */
export function renderArticleList(lang: Lang, rows: readonly CategorisedRow[]): string {
  const lis = rows.map((r) => `      <li><a href="${blogArticlePath(lang, r.slug)}">${escapeHtml(r.title)}</a> <span>${escapeHtml(blogCategoryCopy(lang, r.category).name)}</span></li>`).join('\n');
  return `    <ol>\n${lis}\n    </ol>`;
}

/** Pagination: previous, page numbers, next; pathFor(n) gives the address of page n. */
export function renderPagination(lang: Lang, page: number, pages: number, pathFor: (n: number) => string): string {
  if (pages <= 1) return '';
  const c = blogCopy(lang);
  const parts: string[] = [];
  if (page > 1) parts.push(`<a href="${pathFor(page - 1)}" rel="prev">${escapeHtml(c.previous)}</a>`);
  for (const n of pageNumbers(page, pages)) {
    if (n === 'gap') parts.push('<span>…</span>');
    else if (n === page) parts.push(`<span aria-current="page">${n}</span>`);
    else parts.push(`<a href="${pathFor(n)}">${n}</a>`);
  }
  if (page < pages) parts.push(`<a href="${pathFor(page + 1)}" rel="next">${escapeHtml(c.next)}</a>`);
  return `  <nav aria-label="${escapeHtml(c.pages)}"><p>${parts.join(' ')}</p></nav>`;
}

/** The quote band at the end of the listing pages (same copy as the home page band). */
export function renderBlogCta(lang: Lang): string {
  const h = homeCopy((key, fallback) => t(lang, key, fallback));
  return `  <section>
    <h2>${escapeHtml(h.cta.title)}</h2>
    <p>${escapeHtml(h.cta.text)}</p>
    <p><a href="${localizedPath(lang, 'quote')}">${escapeHtml(h.ctaQuote)}</a> <a href="${localizedPath(lang, 'contact')}">${escapeHtml(h.cta.engineer)}</a></p>
  </section>`;
}

/** rel=prev/next head links of a listing page (absolute URLs). */
export function paginationHeadLinks(page: number, pages: number, pathFor: (n: number) => string): string[] {
  const out: string[] = [];
  if (page > 1) out.push(`<link rel="prev" href="${SITE_BASE}${pathFor(page - 1)}" />`);
  if (page < pages) out.push(`<link rel="next" href="${SITE_BASE}${pathFor(page + 1)}" />`);
  return out;
}

export function renderBlogIndex(lang: Lang, data: BlogData, page: number): BlogListingResult {
  const c = blogCopy(lang);
  const pages = pageCount(data.rows.length);
  const outOfRange = data.ok && data.rows.length > 0 && page > pages;
  const pathFor = (n: number) => blogIndexPath(lang, n);
  const slice = pageSlice(data.rows, page);
  const featured = page === 1 ? slice[0] : undefined;
  const rest = featured ? slice.slice(1) : slice;

  const crumbs = [
    { label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') },
    { label: c.blog, href: blogIndexPath(lang) },
  ];

  const featuredHtml = featured
    ? `  <section>
    <p>${escapeHtml(c.latest)}, ${escapeHtml(blogCategoryCopy(lang, featured.category).name)}</p>
    <h2><a href="${blogArticlePath(lang, featured.slug)}">${escapeHtml(featured.title)}</a></h2>
${featured.excerpt ? `    <p>${escapeHtml(featured.excerpt)}</p>\n` : ''}  </section>`
    : '';

  const listHtml = data.rows.length === 0
    ? `    <p>${escapeHtml(data.ok ? c.empty : c.lead)}</p>`
    : renderArticleList(lang, rest);

  const bodyHtml = `
  <header>
    <h1>${escapeHtml(c.h1)}</h1>
    <p>${escapeHtml(c.lead)}</p>
  </header>
${renderBreadcrumbs(lang, crumbs)}
${renderTopicNav(lang, null)}
${featuredHtml}
  <section>
    <h2>${escapeHtml(c.allArticles)}</h2>
${listHtml}
  </section>
${renderPagination(lang, page, pages, pathFor)}
${renderBlogCta(lang)}
${renderFooterLinks(lang)}
`;

  const jsonLd = [
    collectionPageSchema({
      lang,
      name: c.h1,
      description: pageMetaDescription('blog', lang),
      url: `${SITE_BASE}${pathFor(page)}`,
      items: slice.map((a) => ({ name: a.title, url: `${SITE_BASE}${blogArticlePath(lang, a.slug)}` })),
    }),
    breadcrumbSchema(lang, crumbs.map((x) => ({ name: x.label, path: x.href }))),
  ];

  return { bodyHtml, jsonLd, pages, outOfRange };
}
