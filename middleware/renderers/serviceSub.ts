import { SITE_BASE, DEFAULT_IMAGE, type ParsedRoute } from '../types';
import { localizedPath } from '../slugs';
import { escapeHtml, renderFooterLinks, renderBreadcrumbs } from './common';
import { breadcrumbSchema, faqPageSchemaFromRow, serviceSubSchema } from '../schema';
import { cardUrl } from '../../workers/site/src/og/card';
import { t } from '../i18n';
import { serviceSubView, type ServiceSubView } from '../labels/serviceSubLabels';
import { serviceSubsText } from '../data/serviceSubs-i18n';
import { materialsText } from '../data/materials-i18n';
import { materialHreflang, type MaterialRender } from './materials';

/**
 * Crawler HTML and head of the service sub-pages (SEO work order Phase 6.2), from the view model React uses
 * (middleware/labels/serviceSubLabels.ts): same H1, ordered H2s and links. Static: words from
 * middleware/data/serviceSubs-i18n/, links from middleware/data/serviceSubs.ts, no database lookup.
 */
const e = escapeHtml;

const list = (items: Array<{ href: string; label: string; hreflang?: string; rel?: string }>) => `    <ul>
${items.map((x) => `      <li><a href="${e(x.href)}"${x.rel ? ` rel="${x.rel}"` : ''}${x.hreflang ? ` hreflang="${x.hreflang}"` : ''}>${e(x.label)}</a></li>`).join('\n')}
    </ul>`;

function sectionHtml(v: ServiceSubView, s: ServiceSubView['sections'][number]): string {
  const parts: string[] = s.paragraphs.map((p) => `    <p>${e(p)}</p>`);
  if (s.bullets?.length) parts.push(`    <ul>\n${s.bullets.map((b) => `      <li>${e(b)}</li>`).join('\n')}\n    </ul>`);
  if (s.table) {
    parts.push(`    <table>
      <caption>${e(s.table.caption)}</caption>
      <thead><tr>${s.table.head.map((h) => `<th scope="col">${e(h)}</th>`).join('')}</tr></thead>
      <tbody>
${s.table.rows.map((r) => `        <tr>${r.map((c) => `<td>${e(c)}</td>`).join('')}</tr>`).join('\n')}
      </tbody>
    </table>`);
  }
  if (s.materials?.length) parts.push(`    <h3>${e(v.labels.materials)}</h3>\n${list(s.materials.map((m) => ({ href: m.href, label: m.name })))}`);
  if (s.standards?.length) {
    parts.push(`    <h3>${e(v.labels.standards)}</h3>\n${list(s.standards.map((x) => ({ href: x.href, label: `${x.name}: ${x.title} (${x.publisher})`, hreflang: x.hreflang, rel: 'noopener' })))}`);
    if (v.labels.iso2768) parts.push(`    <p>${e(v.labels.iso2768)}</p>`);
  }
  return `  <section id="${s.key}">
    <h2>${e(s.h2)}</h2>
${parts.join('\n')}
  </section>`;
}

export function bodyHtml(v: ServiceSubView): string {
  const lang = v.lang;
  return `
${renderBreadcrumbs(lang, v.crumbs)}
  <header>
    <h1>${e(v.h1)}</h1>
    <p>${e(v.lead)}</p>
    <p><a href="${localizedPath(lang, 'quote')}">${e(v.cta.quote)}</a></p>
  </header>
${v.sections.map((s) => sectionHtml(v, s)).join('\n')}
  <section id="questions">
    <h2>${e(v.labels.faq)}</h2>
${v.faq.map((f) => `    <details>
      <summary>${e(f.q)}</summary>
      <p>${e(f.a)}</p>
    </details>`).join('\n')}
  </section>
${v.guides.length ? `  <section id="guides">
    <h2>${e(v.labels.guides)}</h2>
${list(v.guides.map((g) => ({ href: g.href, label: g.title })))}
  </section>
` : ''}  <section id="processes">
    <h2>${e(v.labels.siblings)}</h2>
${list([{ href: v.parentLink.href, label: v.parentLink.label }, ...v.siblings.map((s) => ({ href: s.href, label: s.name }))])}
  </section>
  <section>
    <h2>${e(v.cta.title)}</h2>
    <p>${e(v.cta.text)}</p>
    <p><a href="${localizedPath(lang, 'quote')}">${e(v.cta.quote)}</a> <a href="${localizedPath(lang, 'contact')}">${e(v.cta.engineer)}</a></p>
  </section>
${renderFooterLinks(lang)}
`;
}

/** Both handlers call this for the service-sub route type; null means "no document". */
export function renderServiceSubRoute(route: ParsedRoute): MaterialRender | null {
  if (route.type !== 'service-sub' || !route.subId) return null;
  const lang = route.lang;
  const names = Object.fromEntries(Object.entries(materialsText(lang).materials).map(([slug, m]) => [slug, m.name]));
  const v = serviceSubView(route.subId, lang, serviceSubsText(lang), (k, d) => t(lang, k, d), names);
  if (!v) return null;
  const url = `${SITE_BASE}${v.canonicalPath}`;
  const faq = faqPageSchemaFromRow(v.faq.map((f) => ({ question: f.q, answer: f.a })));
  const jsonLd = [
    serviceSubSchema({
      lang, name: v.h1, description: v.description, url,
      parentName: v.parentLink.label, parentUrl: `${SITE_BASE}${v.parentLink.href}`, image: cardUrl(SITE_BASE, v.canonicalPath),
    }),
    breadcrumbSchema(lang, v.crumbs.map((c) => ({ name: c.label, path: c.href }))),
  ];
  if (faq) jsonLd.push(faq);
  return {
    meta: { title: v.title, description: v.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: v.canonicalPath,
    hreflangTags: materialHreflang(v.alternates),
    bodyHtml: bodyHtml(v),
    jsonLd,
  };
}
