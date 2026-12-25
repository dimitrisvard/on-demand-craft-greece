import { Lang } from '../types';
import { t } from '../i18n';
import { escapeHtml, renderFooterLinks, renderBreadcrumbs } from './common';
import { blogArticlePath, blogCategoryPath, usableImage, type BlogCategory, type CategorisedRow } from '../blog';
import { blogCategoryCopy, blogCopy } from '../labels/blogLabels';
import { articleCtaCopy, articleExtrasCopy, articleServiceSubs, articleSources, lastUpdatedDate } from '../articleExtras';
import { isServiceSubLanguage } from '../data/serviceSubs';
import { serviceSubsText } from '../data/serviceSubs-i18n';
import { localizedPath } from '../slugs';
import { ARTICLE_AUTHOR, authorCopy } from '../author';

interface RenderArticleInput {
  lang: Lang;
  title: string;
  content: string | null;
  featuredImage: string | null;
  featuredImageAlt: string | null;
  createdAt: string;
  updatedAt: string;
  blogIndexPath: string;
  // Rebuild Phase 2 item 8: the article's category (breadcrumb and topic link), same-category neighbours (Related
  // articles) and the author's name when the row has one. React (src/pages/BlogPost.tsx) shows the same.
  category?: BlogCategory | null;
  related?: readonly CategorisedRow[];
  authorName?: string | null;
  /** The article's translation id: the service sub-pages that list it as related get a link in the CTA block. */
  translationId?: string | null;
  /** The one live calculator of the topic (middleware/tools/articles.ts), a line in the CTA block (roadmap WP 10.4). */
  tool?: { label: string; name: string; href: string } | null;
}

/**
 * Render an article row into the SEO body block. The articles.content column
 * already contains HTML, so it's injected verbatim inside a semantic <article>
 * wrapper with h1, byline, and hero image. Crawlers pick up the full prose;
 * hydration isn't affected because this lives in the hidden seo-content
 * sibling of <div id="root">.
 */
export function renderArticleFromRow(input: RenderArticleInput): string {
  const {
    lang, title, content, featuredImage, featuredImageAlt,
    createdAt, updatedAt, blogIndexPath, category = null, related = [], authorName = null, translationId = null, tool = null,
  } = input;

  const homeLabel = t(lang, 'home', 'Home');
  const copy = blogCopy(lang);
  const categoryName = category ? blogCategoryCopy(lang, category).name : null;
  const crumbs = [
    { label: homeLabel, href: `/${lang}` },
    { label: copy.blog, href: blogIndexPath },
    ...(category && categoryName ? [{ label: categoryName, href: blogCategoryPath(lang, category) }] : []),
    { label: title, href: '#' },
  ];

  const publishedIso = createdAt || '';
  const modifiedIso = updatedAt || createdAt || '';
  const publishedDisplay = publishedIso ? escapeHtml(publishedIso.slice(0, 10)) : '';

  // Never the dead article bucket (amazonaws): no image rather than a broken one.
  const image = usableImage(featuredImage);
  const hero = image
    ? `  <figure>
    <img src="${escapeHtml(image)}" alt="${escapeHtml(featuredImageAlt || title)}" />
  </figure>`
    : '';

  // Named author with the LinkedIn profile (owner request 18-19 Dec 2026); a row's own author_name still wins.
  const author = authorName
    ? `${escapeHtml(copy.writtenBy)} ${escapeHtml(authorName)}, `
    : `${escapeHtml(copy.writtenBy)} <a href="${escapeHtml(ARTICLE_AUTHOR.linkedin)}" rel="author noopener">${escapeHtml(ARTICLE_AUTHOR.name)}</a>, `;
  const aCopy = authorCopy(lang);
  const authorBox = authorName
    ? ''
    : `    <aside class="article-author">
      <h2>${escapeHtml(aCopy.about)}</h2>
      <p>${escapeHtml(aCopy.bio)}</p>
      <p><a href="${escapeHtml(ARTICLE_AUTHOR.linkedin)}" rel="author noopener">${escapeHtml(aCopy.profile)}</a></p>
    </aside>
`;
  const byline = publishedDisplay
    ? `  <p>${author}<time datetime="${escapeHtml(publishedIso)}">${publishedDisplay}</time></p>`
    : (author ? `  <p>${author.replace(/, $/, '')}</p>` : '');
  // Phase 5.5 (SEO work order 2026-12-15): "Last updated" when the article changed after its publication day, the
  // Sources list from the body's source links, one call-to-action block after the body.
  const tr = (key: string, fallback: string) => t(lang, key, fallback);
  const extras = articleExtrasCopy(tr);
  const updatedDay = lastUpdatedDate(createdAt, updatedAt);
  const updatedLine = updatedDay ? `  <p>${escapeHtml(extras.lastUpdated)}: <time datetime="${escapeHtml(modifiedIso)}">${escapeHtml(updatedDay)}</time></p>` : '';
  const sources = articleSources(content);
  const sourcesHtml = sources.length > 0
    ? `    <section class="article-sources">
      <h2>${escapeHtml(extras.sources)}</h2>
      <ol>
${sources.map((x) => `        <li>${x.publisher ? `${escapeHtml(x.publisher)}, ` : ''}${x.title ? `<cite>${escapeHtml(x.title)}</cite>, ` : ''}<a href="${escapeHtml(x.href)}" rel="noopener"${x.hreflang ? ` hreflang="${escapeHtml(x.hreflang)}"` : ''}>${escapeHtml(x.href)}</a></li>`).join('\n')}
      </ol>
    </section>
`
    : '';
  const cta = articleCtaCopy(tr);
  const subText = isServiceSubLanguage(lang) ? serviceSubsText(lang) : null;
  const subLinks = subText
    ? articleServiceSubs(translationId).flatMap((id) => (subText[id] ? [`<a href="${localizedPath(lang, 'service-sub', id)}">${escapeHtml(subText[id].name)}</a>`] : []))
    : [];
  const subLine = subLinks.length > 0 ? `      <p class="article-services">${escapeHtml(extras.relatedServices)}: ${subLinks.join(', ')}</p>
` : '';
  const toolLine = tool ? `      <p class="article-services">${escapeHtml(tool.label)}: <a href="${tool.href}">${escapeHtml(tool.name)}</a></p>
` : '';
  const ctaHtml = `    <aside class="article-cta">
      <h2>${escapeHtml(cta.heading)}</h2>
      <p>${escapeHtml(cta.text)}</p>
${subLine}${toolLine}      <p><a href="${localizedPath(lang, 'quote')}">${escapeHtml(cta.button)}</a></p>
    </aside>
`;
  const topicLine = category && categoryName
    ? `  <p>${escapeHtml(copy.topic)}: <a href="${blogCategoryPath(lang, category)}">${escapeHtml(categoryName)}</a></p>`
    : '';
  const relatedHtml = related.length > 0
    ? `    <section>
      <h2>${escapeHtml(copy.related)}</h2>
      <ul>
${related.map((r) => `        <li><a href="${blogArticlePath(lang, r.slug)}">${escapeHtml(r.title)}</a></li>`).join('\n')}
      </ul>
    </section>
`
    : '';

  // article.content is already HTML from the DB. Inject as-is.
  const body = content ?? '';

  return `
  <article>
    <header>
      <h1>${escapeHtml(title)}</h1>
${byline}
${updatedLine}
${topicLine}
    </header>
${renderBreadcrumbs(lang, crumbs)}
${hero}
    <div>
${body}
    </div>
${authorBox}${sourcesHtml}${ctaHtml}${relatedHtml}    <footer>
      <p><a href="${blogIndexPath}">&larr; ${escapeHtml(t(lang, 'blog_back_to_blog', 'Back to Blog'))}</a></p>
      <p><time datetime="${escapeHtml(modifiedIso)}">${escapeHtml(modifiedIso.slice(0, 10))}</time></p>
    </footer>
  </article>
${renderFooterLinks(lang)}
`;
}
