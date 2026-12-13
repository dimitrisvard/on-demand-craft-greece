import type { Lang } from '../types';
import { localizedPath } from '../slugs';
import { escapeHtml } from './common';
import { notFoundCopy, type NotFoundCopy } from '../labels/notFoundLabels';
import { withBrand } from '../titles';

/** Links of the not-found page, shared with src/pages/NotFound.tsx (same hrefs in crawler HTML and React). */
export function notFoundLinks(lang: Lang, c: NotFoundCopy = notFoundCopy(lang)): {
  home: string; quote: string; popular: Array<{ label: string; href: string }>;
} {
  return {
    home: localizedPath(lang, 'homepage'),
    quote: localizedPath(lang, 'quote'),
    popular: [
      { label: c.services, href: localizedPath(lang, 'services-index') },
      { label: c.cnc, href: localizedPath(lang, 'service-detail', 'cnc-machining') },
      { label: c.industries, href: localizedPath(lang, 'industries') },
      { label: c.blog, href: localizedPath(lang, 'blog-index') },
      { label: c.contact, href: localizedPath(lang, 'contact') },
    ],
  };
}

/**
 * Body of the 404 answer (seo.strict_404 on): the same H1 and H2 as the React NotFound page, links to the home
 * page and the quote form, then the pages people look for (services, CNC machining, industries, blog, contact).
 */
export function renderNotFound(lang: Lang): { title: string; description: string; bodyHtml: string } {
  const c = notFoundCopy(lang);
  const l = notFoundLinks(lang, c);
  const lis = l.popular.map(({ label, href }) => `      <li><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></li>`).join('\n');
  const bodyHtml = `
  <header>
    <h1>${escapeHtml(c.h1)}</h1>
    <p>${escapeHtml(c.text)}</p>
    <p><a href="${l.home}">${escapeHtml(c.home)}</a> <a href="${l.quote}">${escapeHtml(c.quote)}</a></p>
  </header>
  <nav aria-labelledby="nf-popular">
    <h2 id="nf-popular">${escapeHtml(c.listHeading)}</h2>
    <ul>
${lis}
    </ul>
  </nav>
`;
  return { title: withBrand(c.title), description: c.text, bodyHtml };
}
