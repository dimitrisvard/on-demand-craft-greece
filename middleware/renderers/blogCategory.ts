// Crawler HTML of a blog category page (/{lang}/{blog}/category/<slug>?page=N, rebuild Phase 2 item 8). Same H1, H2s,
// list and links as src/pages/BlogCategory.tsx:
//   H1 category name; introduction; link to the matching service page; H2 "Articles in this topic"; H2 CTA.
import type { Lang } from '../types';
import { SITE_BASE } from '../types';
import { t } from '../i18n';
import { localizedPath } from '../slugs';
import { escapeHtml, renderFooterLinks, renderBreadcrumbs } from './common';
import { breadcrumbSchema, collectionPageSchema } from '../schema';
import {
  CATEGORY_SERVICE, blogCategoryPath, blogArticlePath, blogIndexPath, pageCount, pageSlice, sentencesUpTo,
  type BlogCategory, type BlogData,
} from '../blog';
import { blogCategoryCopy, blogCopy } from '../labels/blogLabels';
import { BLOG_TOPIC_DESCRIPTIONS, topicMaterialLinks } from '../labels/blogTopicSeo';
import { MATERIALS_NAV } from '../nav';
import { materialsText } from '../data/materials-i18n';
import { renderArticleList, renderBlogCta, renderPagination, renderTopicNav, type BlogListingResult } from './blogIndex';

/** Path of the service page a category links to (the services index for casting). */
export function categoryServicePath(lang: Lang, category: BlogCategory): string {
  const id = CATEGORY_SERVICE[category];
  return id ? localizedPath(lang, 'service-detail', id) : localizedPath(lang, 'services-index');
}

/** Meta description of a category page: the first sentences of its introduction, at most 155 characters. */
export function blogCategoryDescription(lang: Lang, category: BlogCategory): string {
  return BLOG_TOPIC_DESCRIPTIONS[lang]?.[category] ?? sentencesUpTo(blogCategoryCopy(lang, category).intro[0], 155);
}


export function blogCategoryCrumbs(lang: Lang, category: BlogCategory): { label: string; href: string }[] {
  return [
    { label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') },
    { label: blogCopy(lang).blog, href: blogIndexPath(lang) },
    { label: blogCategoryCopy(lang, category).name, href: blogCategoryPath(lang, category) },
  ];
}

export function renderBlogCategory(lang: Lang, category: BlogCategory, data: BlogData, page: number): BlogListingResult {
  const c = blogCopy(lang);
  const cat = blogCategoryCopy(lang, category);
  const rows = data.rows.filter((r) => r.category === category);
  const pages = pageCount(rows.length);
  const outOfRange = data.ok && page > pages;
  const pathFor = (n: number) => blogCategoryPath(lang, category, n);
  const slice = pageSlice(rows, page);
  const crumbs = blogCategoryCrumbs(lang, category);

  const listHtml = rows.length === 0
    ? `    <p>${escapeHtml(c.empty)}</p>`
    : renderArticleList(lang, slice);

  const mats = topicMaterialLinks(lang, category, t(lang, MATERIALS_NAV.key, MATERIALS_NAV.label), (slug) => materialsText(lang).materials[slug]?.name ?? slug);
  const materialsBlock = `    <p><a href="${mats.hub.href}">${escapeHtml(mats.hub.label)}</a>: ${mats.items
    .map((m) => `<a href="${m.href}">${escapeHtml(m.label)}</a>`).join(', ')}</p>`;

  const bodyHtml = `
  <header>
    <h1>${escapeHtml(cat.name)}</h1>
${cat.intro.map((p) => `    <p>${escapeHtml(p)}</p>`).join('\n')}
    <p><a href="${categoryServicePath(lang, category)}">${escapeHtml(cat.service)}</a></p>
${materialsBlock}
  </header>
${renderBreadcrumbs(lang, crumbs)}
${renderTopicNav(lang, category)}
  <section>
    <h2>${escapeHtml(c.inTopic)}</h2>
${listHtml}
  </section>
${renderPagination(lang, page, pages, pathFor)}
${renderBlogCta(lang)}
${renderFooterLinks(lang)}
`;

  const jsonLd = [
    collectionPageSchema({
      lang,
      name: cat.name,
      description: blogCategoryDescription(lang, category),
      url: `${SITE_BASE}${pathFor(page)}`,
      items: slice.map((a) => ({ name: a.title, url: `${SITE_BASE}${blogArticlePath(lang, a.slug)}` })),
    }),
    breadcrumbSchema(lang, crumbs.map((x) => ({ name: x.label, path: x.href }))),
  ];

  return { bodyHtml, jsonLd, pages, outOfRange };
}
