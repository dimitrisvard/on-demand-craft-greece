import { Lang, ServiceId, SITE_BASE } from '../types';
import { materialsIndexPath } from '../data/materialSlugs';
import { blogCategoryPath } from '../blog';
import { BLOG_CATEGORIES } from '../types';
import { blogCopy, blogCategoryCopy } from '../labels/blogLabels';
import { t } from '../i18n';
import { localizedPath } from '../slugs';
import { escapeHtml, renderFooterLinks, renderBreadcrumbs } from './common';
import { itemListSchema, breadcrumbSchema, faqPageSchemaFromRow } from '../schema';
import { labelsFor, servicesIndexView } from '../labels/servicePageLabels';
import { imgTag } from '../images';
import { subPageLinks } from '../labels/serviceSubLabels';
import { serviceSubsText } from '../data/serviceSubs-i18n';
import { serviceHeroPhoto, SERVICE_PHOTO_ALT } from '../servicePhotos';

interface ServicePageRow {
  slug: string;
  language: string;
  title: string;
  meta_description: string;
  h1: string;
  tagline: string;
  lead_paragraph: string;
  faq: Array<{ question: string; answer: string }>;
  differentiators: Array<{ title: string; description: string }>;
}

/**
 * Services index. Built from the shared view model (middleware/labels/servicePageLabels.ts) that the React
 * page uses too, so the H1, the ordered H2s, the selection table and the FAQ match in every language. The
 * index row supplies the H1 and the FAQ (after the rule 8 filter); the six processes come from the label
 * module, so the page is complete even when the REST call fails.
 */
export function renderServicesIndex(
  lang: Lang,
  indexRow: ServicePageRow | null,
  // Kept for the handlers' call signature; the ItemList now comes from the six processes on the page.
  _list: ServicePageRow[] = [],
): { bodyHtml: string; jsonLd: string[] } {
  const labels = labelsFor(lang);
  const view = servicesIndexView(indexRow, labels, (k, d) => t(lang, k, d));
  const crumbs = [
    { label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') },
    { label: view.h1, href: localizedPath(lang, 'services-index') },
  ];
  const quoteHref = localizedPath(lang, 'quote');
  const contactHref = localizedPath(lang, 'contact');
  const href = (slug: string) => localizedPath(lang, 'service-detail', slug as ServiceId);
  // The 800 px hero photo of each process card, as React shows it (src/pages/Services.tsx).
  const cardPhoto = (slug: string): string => {
    const photo = serviceHeroPhoto(slug);
    if (!photo) return '';
    const alt = SERVICE_PHOTO_ALT[slug];
    return imgTag({ src: photo.src.replace('-1600.', '-800.'), width: 800, height: 500 }, alt ? t(lang, alt[0], alt[1]) : '');
  };

  // Sub-pages of each service (Phase 6.2), in the languages that have them; React shows the same links on the card.
  const subTexts = serviceSubsText(lang);
  const subList = (slug: string): string => {
    const subs = subPageLinks(slug as ServiceId, lang, subTexts);
    return subs.length ? `<ul>${subs.map((x) => `<li><a href="${x.href}">${escapeHtml(x.name)}</a></li>`).join('')}</ul>` : '';
  };

  const blocks = view.sections.map((sec) => {
    let inner = '';
    switch (sec.id) {
      case 'processes':
        inner = `    <ul>\n${view.processes.map((p) =>
          `      <li>${cardPhoto(p.slug)}<h3><a href="${href(p.slug)}">${escapeHtml(p.name)}</a></h3><p>${escapeHtml(p.summary)}</p>${subList(p.slug)}</li>`).join('\n')}\n    </ul>`;
        break;
      case 'selection':
        inner = `    <p>${escapeHtml(labels.selectionIntro)}</p>
    <table>
      <thead><tr><th>${escapeHtml(labels.selectionProcess)}</th><th>${escapeHtml(labels.selectionBestFor)}</th><th>${escapeHtml(labels.selectionMaterials)}</th></tr></thead>
      <tbody>
${view.processes.map((p) => `        <tr><td><a href="${href(p.slug)}">${escapeHtml(p.name)}</a></td><td>${escapeHtml(p.bestFor)}</td><td>${escapeHtml(p.materials)}</td></tr>`).join('\n')}
      </tbody>
    </table>`;
        break;
      case 'choose':
        inner = `    <p>${escapeHtml(labels.chooseText)}</p>
    <p><a href="${quoteHref}">${escapeHtml(view.cta.quote)}</a> <a href="${localizedPath(lang, 'industries')}">${escapeHtml(labels.industriesLink)}</a></p>
    <p><a href="${materialsIndexPath(lang)}">${escapeHtml(labels.allMaterials)}</a></p>
    <p>${escapeHtml(blogCopy(lang).topics)}</p>
    <ul>
${BLOG_CATEGORIES.map((c) => `      <li><a href="${blogCategoryPath(lang, c)}">${escapeHtml(blogCategoryCopy(lang, c).name)}</a></li>`).join('\n')}
    </ul>`;
        break;
      case 'questions':
        inner = view.faq.map((f) => `    <details>
      <summary>${escapeHtml(f.question)}</summary>
      <p>${escapeHtml(f.answer)}</p>
    </details>`).join('\n');
        break;
    }
    return `  <section id="${sec.id}">
    <h2>${escapeHtml(sec.title)}</h2>
${inner}
  </section>`;
  }).join('\n');

  const bodyHtml = `
${renderBreadcrumbs(lang, crumbs)}
  <header>
    <h1>${escapeHtml(view.h1)}</h1>
    <p>${escapeHtml(view.intro)}</p>
  </header>
${blocks}
  <section>
    <h2>${escapeHtml(view.cta.title)}</h2>
    <p>${escapeHtml(view.cta.text)}</p>
    <p><a href="${quoteHref}">${escapeHtml(view.cta.quote)}</a> <a href="${contactHref}">${escapeHtml(view.cta.engineer)}</a></p>
  </section>
${renderFooterLinks(lang)}
`;

  // ItemList from the six processes as shown on the page (same names and localized URLs as the React page).
  const listItems = view.processes.map((p) => ({ name: p.name, url: `${SITE_BASE}${href(p.slug)}` }));

  const jsonLd: string[] = [
    itemListSchema(listItems),
    breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href }))),
  ];
  const faqLd = faqPageSchemaFromRow(view.faq);
  if (faqLd) jsonLd.push(faqLd);
  return { bodyHtml, jsonLd };
}
