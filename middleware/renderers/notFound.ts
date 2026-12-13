import type { Lang } from '../types';
import { localizedPath } from '../slugs';
import { escapeHtml } from './common';
import { notFoundCopy } from '../labels/notFoundLabels';
import { withBrand } from '../titles';

/**
 * Body of the 404 answer (seo.strict_404 on): the same H1 as the React NotFound page, then links to the
 * services, the quote form, the blog and the home page of the visitor's language.
 */
export function renderNotFound(lang: Lang): { title: string; description: string; bodyHtml: string } {
  const c = notFoundCopy(lang);
  const links: Array<[string, string]> = [
    [c.services, localizedPath(lang, 'services-index')],
    [c.quote, localizedPath(lang, 'quote')],
    [c.blog, localizedPath(lang, 'blog-index')],
    [c.home, localizedPath(lang, 'homepage')],
  ];
  const lis = links.map(([label, href]) => `      <li><a href="${href}">${escapeHtml(label)}</a></li>`).join('\n');
  const bodyHtml = `
  <header>
    <h1>${escapeHtml(c.h1)}</h1>
    <p>${escapeHtml(c.text)}</p>
  </header>
  <nav aria-label="${escapeHtml(c.h1)}">
    <ul>
${lis}
    </ul>
  </nav>
`;
  return { title: withBrand(c.title), description: c.text, bodyHtml };
}
