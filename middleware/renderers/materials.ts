import { SITE_BASE, DEFAULT_IMAGE, type PageMeta, type ParsedRoute } from '../types';
import { localizedPath } from '../slugs';
import { escapeHtml, renderFooterLinks, renderBreadcrumbs } from './common';
import { breadcrumbSchema, faqPageSchemaFromRow, itemListSchema } from '../schema';
import { materialLabels, materialsIndexView, materialView, type MaterialView } from '../labels/materialLabels';

/**
 * Crawler HTML and head of the material pages (rebuild Phase 4.4), from the view model the React pages use
 * (middleware/labels/materialLabels.ts): same H1, same ordered H2s. English only: hreflang lists en and
 * x-default, nothing else. Used by both middleware.ts and workers/site/src/seo/handler.ts.
 */
export interface MaterialRender {
  meta: PageMeta;
  canonicalPath: string;
  hreflangTags: string;
  bodyHtml: string;
  jsonLd: string[];
}

const e = escapeHtml;

/** The two hreflang links of an English-only page (no reviewed translations exist). */
export function englishOnlyHreflang(path: string): string {
  return [
    `<link rel="alternate" hreflang="en" href="${SITE_BASE}${path}" />`,
    `<link rel="alternate" hreflang="x-default" href="${SITE_BASE}${path}" />`,
  ].join('\n    ');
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

function ctaBlock(title: string, text: string): string {
  const l = materialLabels();
  return `  <section>
    <h2>${e(title)}</h2>
    <p>${e(text)}</p>
    <p><a href="${localizedPath('en', 'quote')}">${e(l.quote)}</a> <a href="${localizedPath('en', 'contact')}">${e(l.engineer)}</a></p>
  </section>`;
}

export function renderMaterialsIndex(): MaterialRender {
  const l = materialLabels();
  const view = materialsIndexView();
  const blocks = view.sections.map((s) => {
    if (s.id === 'reading') return section(s.id, s.title, l.readingText.map((p) => `    <p>${e(p)}</p>`).join('\n'));
    return section(s.id, s.title, `    <p>${e(s.intro ?? '')}</p>
${table(
    [l.gradeHeader, l.designationHeader, l.densityHeader, l.tensileHeader, l.maxTempHeader, l.ratingHeader],
    (s.rows ?? []).map((r) => [`<a href="${r.href}">${e(r.name)}</a>`, e(r.designation), e(r.density), e(r.tensile), e(r.maxTemp), e(r.rating)]),
  )}`);
  });
  const bodyHtml = `
${renderBreadcrumbs('en', view.crumbs)}
  <header>
    <h1>${e(view.h1)}</h1>
    <p>${e(view.lead)}</p>
  </header>
${blocks.join('\n')}
${ctaBlock(view.ctaTitle, view.ctaText)}
${renderFooterLinks('en')}
`;
  const items = view.sections.flatMap((s) => s.rows ?? []).map((r) => ({ name: r.name, url: `${SITE_BASE}${r.href}` }));
  return {
    meta: { title: view.title, description: view.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: view.canonicalPath,
    hreflangTags: englishOnlyHreflang(view.canonicalPath),
    bodyHtml,
    jsonLd: [
      breadcrumbSchema('en', view.crumbs.map((c) => ({ name: c.label, path: c.href }))),
      itemListSchema(items),
    ],
  };
}

function detailBody(view: MaterialView): string {
  const l = materialLabels();
  const m = view.material;
  const blocks: string[] = [];
  for (const s of view.sections) {
    switch (s.id) {
      case 'properties':
        blocks.push(section(s.id, s.title, `${table([l.propertyHeader, l.valueHeader, l.basisHeader], view.properties.map((p) => [e(p.label), e(p.value), e(p.basis)]))}
    <p>${e(l.propertiesNote)}</p>`));
        break;
      case 'designations':
        blocks.push(section(s.id, s.title, table([l.systemHeader, l.designationHeader], m.designations.map((d) => [e(d.system), e(d.value)]))));
        break;
      case 'processing':
        blocks.push(section(s.id, s.title, `    <ul>
${m.processingNotes.map((n) => `      <li>${e(n)}</li>`).join('\n')}
    </ul>
    <h3>${e(l.typicalTolerances)}</h3>
    <p>${e(m.tolerances)}</p>
    <h3>${e(l.processesUsed)}</h3>
    <ul>
${view.processes.map((p) => `      <li><a href="${localizedPath('en', 'service-detail', p.id)}">${e(p.label)}</a></li>`).join('\n')}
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
        blocks.push(section(s.id, s.title, `    <ul>
${view.others.map((o) => `      <li><a href="${o.href}">${e(o.name)}</a></li>`).join('\n')}
    </ul>
    <p><a href="${view.crumbs[1].href}">${e(l.allMaterials)}</a></p>`));
        break;
    }
  }
  const spec = view.spec.map((c) => `      <dt>${e(c.label)}</dt><dd>${e(c.value)}</dd>`).join('\n');
  return `
${renderBreadcrumbs('en', view.crumbs)}
  <header>
    <h1>${e(view.h1)}</h1>
    <p>${e(view.lead)}</p>
    <p><a href="${localizedPath('en', 'quote')}">${e(view.quoteLabel)}</a></p>
    <dl>
${spec}
    </dl>
  </header>
${blocks.join('\n')}
${ctaBlock(view.ctaTitle, view.ctaText)}
${renderFooterLinks('en')}
`;
}

export function renderMaterialDetail(slug: string): MaterialRender | null {
  const view = materialView(slug);
  if (!view) return null;
  const faq = faqPageSchemaFromRow(view.material.faq.map((f) => ({ question: f.q, answer: f.a })));
  const jsonLd = [breadcrumbSchema('en', view.crumbs.map((c) => ({ name: c.label, path: c.href })))];
  if (faq) jsonLd.push(faq);
  return {
    meta: { title: view.title, description: view.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: view.canonicalPath,
    hreflangTags: englishOnlyHreflang(view.canonicalPath),
    bodyHtml: detailBody(view),
    jsonLd,
  };
}

/** Both handlers call this for the two material route types; null means "no document" (unknown slug). */
export function renderMaterialRoute(route: ParsedRoute): MaterialRender | null {
  if (route.lang !== 'en') return null;
  if (route.type === 'materials-index') return renderMaterialsIndex();
  if (route.type === 'material-detail') return renderMaterialDetail(route.materialSlug ?? '');
  return null;
}
