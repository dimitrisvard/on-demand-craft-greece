import { SITE_BASE, DEFAULT_IMAGE, type Lang, type PageMeta, type ParsedRoute } from '../types';
import { localizedPath } from '../slugs';
import { escapeHtml, renderFooterLinks, renderBreadcrumbs } from './common';
import { encodePath } from '../inject';
import { breadcrumbSchema, faqPageSchemaFromRow, itemListSchema, materialTechArticleSchema } from '../schema';
import { cardUrl } from '../../workers/site/src/og/card';
import { materialsIndexView, materialView, type MaterialLabels, type MaterialView } from '../labels/materialLabels';
import { materialsText } from '../data/materials-i18n';

/**
 * Crawler HTML and head of the material pages, from the view model the React pages use
 * (middleware/labels/materialLabels.ts): same H1, same ordered H2s, in the language of the URL. hreflang lists
 * the languages that have material pages (materialLanguages()) and x-default (English); canonical is the page
 * itself. Used by both middleware.ts and workers/site/src/seo/handler.ts.
 */
export interface MaterialRender {
  meta: PageMeta;
  canonicalPath: string;
  hreflangTags: string;
  bodyHtml: string;
  jsonLd: string[];
}

const e = escapeHtml;

/** hreflang links of a material page: the languages that have material pages, then x-default. */
export function materialHreflang(alternates: Array<{ lang: string; path: string }>): string {
  return alternates.map((a) => `<link rel="alternate" hreflang="${a.lang}" href="${SITE_BASE}${encodePath(a.path)}" />`).join('\n    ');
}

const section = (id: string, title: string, inner: string) => `  <section id="${id}">
    <h2>${e(title)}</h2>
${inner}
  </section>`;

function table(headers: string[], rows: string[][]): string {
  return `    <table>
      <thead><tr>${headers.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead>
      <tbody>
${rows.map((r) => `        <tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`).join('\n')}
      </tbody>
    </table>`;
}

function ctaBlock(lang: Lang, l: MaterialLabels, title: string, text: string): string {
  return `  <section>
    <h2>${e(title)}</h2>
    <p>${e(text)}</p>
    <p><a href="${localizedPath(lang, 'quote')}">${e(l.quote)}</a> <a href="${localizedPath(lang, 'contact')}">${e(l.engineer)}</a></p>
  </section>`;
}

export function renderMaterialsIndex(lang: Lang = 'en'): MaterialRender | null {
  const view = materialsIndexView(lang, materialsText(lang));
  if (!view) return null;
  const l = view.labels;
  const blocks = view.sections.map((s) => {
    if (s.id === 'reading') return section(s.id, s.title, view.readingText.map((p) => `    <p>${e(p)}</p>`).join('\n'));
    return section(s.id, s.title, `    <p>${e(s.intro ?? '')}</p>
${table(
    [l.gradeHeader, l.designationHeader, l.densityHeader, l.tensileHeader, l.maxTempHeader, l.ratingHeader],
    (s.rows ?? []).map((r) => [`<a href="${r.href}">${e(r.name)}</a>`, e(r.designation), e(r.density), e(r.tensile), e(r.maxTemp), e(r.rating)]),
  )}`);
  });
  const bodyHtml = `
${renderBreadcrumbs(lang, view.crumbs)}
  <header>
    <h1>${e(view.h1)}</h1>
    <p>${e(view.lead)}</p>
  </header>
${blocks.join('\n')}
${ctaBlock(lang, l, view.ctaTitle, view.ctaText)}
${renderFooterLinks(lang)}
`;
  const items = view.sections.flatMap((s) => s.rows ?? []).map((r) => ({ name: r.name, url: `${SITE_BASE}${r.href}` }));
  return {
    meta: { title: view.title, description: view.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: view.canonicalPath,
    hreflangTags: materialHreflang(view.alternates),
    bodyHtml,
    jsonLd: [
      breadcrumbSchema(lang, view.crumbs.map((c) => ({ name: c.label, path: c.href }))),
      itemListSchema(items),
    ],
  };
}

function detailBody(view: MaterialView): string {
  const l = view.labels;
  const lang = view.lang as Lang;
  const m = view.text;
  const blocks: string[] = [];
  for (const s of view.sections) {
    switch (s.id) {
      case 'properties':
        blocks.push(section(s.id, s.title, `${table([l.propertyHeader, l.valueHeader, l.basisHeader], view.properties.map((p) => [e(p.label), e(p.value), e(p.basis)]))}
    <p>${e(l.propertiesNote)}</p>`));
        break;
      case 'designations':
        blocks.push(section(s.id, s.title, `${table([l.systemHeader, l.designationHeader], view.designations.map((d) => [e(d.system), e(d.value)]))}${view.standards.length ? `
    <p>${e(view.standardsTitle)}</p>
    <ul>
${view.standards.map((x) => `      <li><a href="${e(x.href)}" rel="noopener"${x.hreflang ? ` hreflang="${x.hreflang}"` : ''}>${e(x.name)}</a>, ${e(x.publisher)}: ${e(x.title)}</li>`).join('\n')}
    </ul>` : ''}`));
        break;
      case 'processing':
        blocks.push(section(s.id, s.title, `    <ul>
${m.processingNotes.map((n) => `      <li>${e(n)}</li>`).join('\n')}
    </ul>
    <h3>${e(l.typicalTolerances)}</h3>
    <p>${e(m.tolerances)}</p>
    <h3>${e(l.processesUsed)}</h3>
    <ul>
${view.processes.map((p) => `      <li><a href="${localizedPath(lang, 'service-detail', p.id)}">${e(p.label)}</a></li>`).join('\n')}
    </ul>`));
        break;
      case 'finishes':
        blocks.push(section(s.id, s.title, `    <ul>
${m.finishes.map((f) => `      <li><h3>${e(f.name)}</h3><p>${e(f.note)}</p></li>`).join('\n')}
    </ul>`));
        break;
      case 'applications':
        blocks.push(section(s.id, s.title, `    <ul>
${m.applications.map((a) => `      <li><h3>${e(a.name)}</h3><p>${e(a.text)}</p></li>`).join('\n')}
    </ul>`));
        break;
      case 'design':
        blocks.push(section(s.id, s.title, `    <ul>
${m.designNotes.map((n) => `      <li>${e(n)}</li>`).join('\n')}
    </ul>`));
        break;
      case 'compare':
        blocks.push(section(s.id, s.title, `    <p>${e(l.compareIntro)}</p>
${table(
    [l.gradeHeader, l.tensileHeader, l.densityHeader, l.ratingHeader, l.corrosionHeader, l.priceHeader],
    view.compare.map((c) => [c.href ? `<a href="${c.href}">${e(c.name)}</a>` : e(c.name), e(c.tensile), e(c.density), e(c.rating), e(c.corrosion), e(c.price)]),
  )}`));
        break;
      case 'questions':
        blocks.push(section(s.id, s.title, m.faq.map((f) => `    <details>
      <summary>${e(f.q)}</summary>
      <p>${e(f.a)}</p>
    </details>`).join('\n')));
        break;
      case 'others':
        blocks.push(section(s.id, s.title, `${view.guides.length ? `    <p>${e(view.guidesLabel)}</p>
    <ul>
${view.guides.map((g) => `      <li><a href="${g.href}">${e(g.title)}</a></li>`).join('\n')}
    </ul>
` : ''}    <ul>
${view.others.map((o) => `      <li><a href="${o.href}">${e(o.name)}</a></li>`).join('\n')}
    </ul>
    <p><a href="${view.crumbs[1].href}">${e(l.allMaterials)}</a></p>`));
        break;
    }
  }
  const spec = view.spec.map((c) => `      <dt>${e(c.label)}</dt><dd>${e(c.value)}</dd>`).join('\n');
  return `
${renderBreadcrumbs(lang, view.crumbs)}
  <header>
    <h1>${e(view.h1)}</h1>
    <p>${e(view.lead)}</p>
    <p><a href="${localizedPath(lang, 'quote')}">${e(view.quoteLabel)}</a></p>
    <dl>
${spec}
    </dl>
  </header>
${blocks.join('\n')}
${ctaBlock(lang, l, view.ctaTitle, view.ctaText)}
${renderFooterLinks(lang)}
`;
}

export function renderMaterialDetail(slug: string, lang: Lang = 'en'): MaterialRender | null {
  const view = materialView(slug, lang, materialsText(lang));
  if (!view) return null;
  const faq = faqPageSchemaFromRow(view.text.faq.map((f) => ({ question: f.q, answer: f.a })));
  const jsonLd = [
    materialTechArticleSchema({
      lang, headline: view.h1, description: view.description, url: `${SITE_BASE}${view.canonicalPath}`,
      about: view.text.name, image: cardUrl(SITE_BASE, view.canonicalPath),
    }),
    breadcrumbSchema(lang, view.crumbs.map((c) => ({ name: c.label, path: c.href }))),
  ];
  if (faq) jsonLd.push(faq);
  return {
    meta: { title: view.title, description: view.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: view.canonicalPath,
    hreflangTags: materialHreflang(view.alternates),
    bodyHtml: detailBody(view),
    jsonLd,
  };
}

/** Both handlers call this for the two material route types; null means "no document" (unknown slug, or a
 *  language without material pages). */
export function renderMaterialRoute(route: ParsedRoute): MaterialRender | null {
  if (route.type === 'materials-index') return renderMaterialsIndex(route.lang);
  if (route.type === 'material-detail') return renderMaterialDetail(route.materialSlug ?? '', route.lang);
  return null;
}
