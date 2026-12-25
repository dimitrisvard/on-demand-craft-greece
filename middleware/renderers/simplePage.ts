import { Lang, PageType } from '../types';
import { t } from '../i18n';
import { localizedPath } from '../slugs';
import { escapeHtml, renderFooterLinks, renderBreadcrumbs } from './common';
import { breadcrumbSchema, faqPageSchemaFromRow } from '../schema';
import { contentPageView } from '../labels/contentPageLabels';
import { renderContentView } from './contentPage';
import { quotePageCopy, sketchCopy } from '../labels/quoteLabels';

type SimpleType = 'about' | 'contact' | 'quote' | 'our-work';

/** `sketches`: quote.sketch_upload is on (quote page only). */
export function renderSimplePage(lang: Lang, type: SimpleType, sketches = false): { bodyHtml: string; jsonLd: string[] } {
  // About, contact and our work without a content_pages row: the same view model the React pages render with
  // no row, so H1 and H2s match (rebuild step p4-content-pages).
  if (type !== 'quote') {
    const view = contentPageView(type, null, lang, (k, d) => t(lang, k, d));
    const { bodyHtml, crumbs } = renderContentView(lang, view, localizedPath(lang, type as PageType));
    return { bodyHtml, jsonLd: [breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href })))] };
  }
  // The quote page (rebuild step p5-quote-design): the same copy as src/pages/Quote.tsx and the first form step,
  // so H1 and the ordered H2s (first step, questions) match the visible page.
  const c = quotePageCopy((k, d) => t(lang, k, d), sketches);
  const sketch = sketchCopy((k, d) => t(lang, k, d));
  const sketchHtml = sketches ? `\n    <p><strong>${escapeHtml(sketch.title)}</strong> ${escapeHtml(sketch.text)}</p>` : '';
  const title = t(lang, 'seo_quote_title', 'Get a Quote');
  const crumbs = [
    { label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') },
    { label: title, href: localizedPath(lang, 'quote') },
  ];
  const faq = c.faq.items.map((f) => `      <dt>${escapeHtml(f.q)}</dt>\n      <dd>${escapeHtml(f.a)}</dd>`).join('\n');

  const bodyHtml = `
  <header>
    <h1>${escapeHtml(c.h1)}</h1>
    <p>${escapeHtml(c.lead)}</p>
  </header>
${renderBreadcrumbs(lang, crumbs)}
  <section>
    <h2>${escapeHtml(c.stepPartsTitle)}</h2>
    <p>${escapeHtml(c.stepPartsIntro)}</p>${sketchHtml}
  </section>
  <section>
    <h2>${escapeHtml(c.faq.title)}</h2>
    <dl>
${faq}
    </dl>
  </section>
  <section>
    <p><a href="${localizedPath(lang, 'services-index')}">${escapeHtml(t(lang, 'seo_services_title', 'Services'))}</a></p>
  </section>
${renderFooterLinks(lang)}
`;

  const faqLd = faqPageSchemaFromRow(c.faq.items.map((f) => ({ question: f.q, answer: f.a })));
  const jsonLd = [
    breadcrumbSchema(lang, crumbs.map((cr) => ({ name: cr.label, path: cr.href }))),
    ...(faqLd ? [faqLd] : []),
  ];

  return { bodyHtml, jsonLd };
}
