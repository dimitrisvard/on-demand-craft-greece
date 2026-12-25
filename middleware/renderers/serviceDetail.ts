import { sketchCopy } from '../labels/quoteLabels';
import { Lang, ServiceId, SITE_BASE } from '../types';
import { t } from '../i18n';
import { localizedPath } from '../slugs';
import { SERVICE_IDS } from '../services';
import { escapeHtml, renderFooterLinks, renderBreadcrumbs } from './common';
import { serviceSchema, serviceSchemaFromRow, faqPageSchemaFromRow, breadcrumbSchema } from '../schema';
import { materialHrefForServiceRow } from '../data/materialSlugs';
import { labelsFor, serviceDetailView, serviceHeadMeta, serviceViewTexts, type ServiceDetailView } from '../labels/servicePageLabels';
import { standardsNamed, namesIso2768, STANDARDS_LABELS } from '../labels/standardLinks';
import { PROTOTYPING_TABLE } from '../labels/prototypingTable';
import { SUB_PAGES_TITLE, subPageLinks } from '../labels/serviceSubLabels';
import { serviceSubsText } from '../data/serviceSubs-i18n';

/** The rapid prototyping page's comparison of processes (Phase 6.2), the same table React prints. */
function prototypingTable(lang: Lang): string {
  const tb = PROTOTYPING_TABLE[lang];
  return `
    <table>
      <caption>${escapeHtml(tb.caption)}</caption>
      <thead><tr>${tb.headers.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join('')}</tr></thead>
      <tbody>
${tb.rows.map((r) => `        <tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('\n')}
      </tbody>
    </table>`;
}
import { imgTag } from '../images';
import { serviceHeroPhoto, SERVICE_PHOTO_ALT } from '../servicePhotos';
import { serviceLinkSet, type LinkItem } from '../serviceLinks';
import { materialsText } from '../data/materials-i18n';
import type { BlogData } from '../blog';

interface ServicePageRow {
  slug: string;
  language: string;
  localized_slug: string | null;
  title: string;
  meta_description: string;
  h1: string;
  tagline: string;
  lead_paragraph: string;
  capabilities: Array<{ label: string; detail: string }>;
  applications: Array<{ name: string; description: string }>;
  materials: Array<{ material: string; grade: string; properties: string; uses: string }>;
  tolerances: Array<{ spec: string; value: string; notes?: string }>;
  process_steps: Array<{ step: number; title: string; description: string }>;
  lead_times: Array<{ tier: string; quantity_range: string; working_days: string }>;
  faq: Array<{ question: string; answer: string }>;
  differentiators: Array<{ title: string; description: string }>;
  cross_links: Array<{ slug: string; label: string; description: string }>;
}

// The material page of a row, in the page's language (through the English row at the same position), as the
// React page does (src/pages/ServicePage.tsx).
function materialCell(lang: Lang, serviceId: ServiceId, row: { material: string; sourceIndex: number }, sourceCount: number): string {
  const href = materialHrefForServiceRow(serviceId, row, sourceCount, lang);
  return href ? `<a href="${href}">${escapeHtml(row.material)}</a>` : escapeHtml(row.material);
}

const linkList = (items: LinkItem[]) => `    <ul>\n${items.map((l) => `      <li><a href="${l.href}">${escapeHtml(l.label)}</a></li>`).join('\n')}\n    </ul>`;

const sectionTag = (id: string, title: string, inner: string) => `  <section id="${id}">
    <h2>${escapeHtml(title)}</h2>
${inner}
  </section>`;

/**
 * Body of the service page, from the shared view model (middleware/labels/servicePageLabels.ts) that the
 * React page also uses: same H1, same ordered H2s, same section contents (work order 2.3).
 */
function renderView(lang: Lang, serviceId: ServiceId, row: ServicePageRow | null, blog: BlogData | null, sketches = false): { bodyHtml: string; crumbs: { label: string; href: string }[]; view: ServiceDetailView } {
  const labels = labelsFor(lang);
  const tr = (k: string, d: string) => t(lang, k, d);
  const view = serviceDetailView(serviceId, row, labels, tr);
  const crumbs = [
    { label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') },
    { label: t(lang, 'seo_services_title', 'Services'), href: localizedPath(lang, 'services-index') },
    { label: view.h1, href: localizedPath(lang, 'service-detail', serviceId) },
  ];
  const quoteHref = localizedPath(lang, 'quote');
  const contactHref = localizedPath(lang, 'contact');
  const serviceHref = (slug: string) => SERVICE_IDS.includes(slug as ServiceId)
    ? localizedPath(lang, 'service-detail', slug as ServiceId) : localizedPath(lang, 'services-index');

  const mtext = materialsText(lang);
  const links = serviceLinkSet(lang, serviceId, blog, (slug) => mtext.materials[slug]?.name ?? slug, tr);

  // Standards the page names, linked to their pool entries (Phase 6.2), under the tolerance table.
  const texts = serviceViewTexts(view);
  const standards = standardsNamed(texts, lang);
  const SL = STANDARDS_LABELS[lang];
  const standardsBlock = standards.length ? `
    <p>${escapeHtml(SL.title)}</p>
    <ul>
${standards.map((x) => `      <li><a href="${escapeHtml(x.href)}" rel="noopener"${x.hreflang ? ` hreflang="${x.hreflang}"` : ''}>${escapeHtml(x.name)}</a>, ${escapeHtml(x.publisher)}: ${escapeHtml(x.title)}</li>`).join('\n')}
    </ul>${namesIso2768(texts) ? `
    <p>${escapeHtml(SL.iso2768)}</p>` : ''}` : '';

  // Sub-pages of this service (Phase 6.2), in the languages that have them, under the processes list.
  const subs = subPageLinks(serviceId, lang, serviceSubsText(lang));

  const blocks: string[] = [];
  for (const sec of view.sections) {
    switch (sec.id) {
      case 'overview':
        blocks.push(sectionTag(sec.id, sec.title, `    <p>${escapeHtml(view.overview)}</p>`));
        break;
      case 'processes':
        blocks.push(sectionTag(sec.id, sec.title, `    <ul>\n${view.capabilities.map((c) =>
          `      <li><h3>${escapeHtml(c.label)}</h3>${c.detail ? `<p>${escapeHtml(c.detail)}</p>` : ''}</li>`).join('\n')}\n    </ul>${serviceId === 'rapid-prototyping' ? prototypingTable(lang) : ''}${subs.length ? `
    <p>${escapeHtml(SUB_PAGES_TITLE[lang])}</p>
${linkList(subs.map((x) => ({ href: x.href, label: x.name })))}` : ''}`));
        break;
      case 'materials':
        blocks.push(sectionTag(sec.id, sec.title, `    <table>
      <thead><tr><th>${escapeHtml(labels.materialHeader)}</th><th>${escapeHtml(labels.gradeHeader)}</th><th>${escapeHtml(labels.propertiesHeader)}</th><th>${escapeHtml(labels.commonUsesHeader)}</th></tr></thead>
      <tbody>
${view.materials.map((m) => `        <tr><td>${materialCell(lang, serviceId, m, view.materialsSourceCount)}</td><td>${escapeHtml(m.grade)}</td><td>${escapeHtml(m.properties)}</td><td>${escapeHtml(m.uses)}</td></tr>`).join('\n')}
      </tbody>
    </table>
    <p>${escapeHtml(labels.materialPagesTitle)}</p>
${linkList(links.materials)}
    <p><a href="${links.materialsHub}">${escapeHtml(labels.allMaterials)}</a></p>`));
        break;
      case 'tolerances':
        blocks.push(sectionTag(sec.id, sec.title, `    <table>
      <thead><tr><th>${escapeHtml(labels.specHeader)}</th><th>${escapeHtml(labels.valueHeader)}</th><th>${escapeHtml(labels.notesHeader)}</th></tr></thead>
      <tbody>
${view.tolerances.map((x) => `        <tr><td>${escapeHtml(x.spec)}</td><td>${escapeHtml(x.value)}</td><td>${escapeHtml(x.notes)}</td></tr>`).join('\n')}
      </tbody>
    </table>${standardsBlock}`));
        break;
      case 'applications':
        blocks.push(sectionTag(sec.id, sec.title, `    <ul>\n${view.applications.map((a) =>
          `      <li><h3>${escapeHtml(a.name)}</h3><p>${escapeHtml(a.description)}</p></li>`).join('\n')}\n    </ul>
    <p>${escapeHtml(labels.industriesTitle)}</p>
${linkList(links.industries)}
    <p><a href="${localizedPath(lang, 'industries')}">${escapeHtml(labels.industriesLink)}</a></p>`));
        break;
      case 'questions':
        blocks.push(sectionTag(sec.id, sec.title, view.faq.map((f) => `    <details>
      <summary>${escapeHtml(f.question)}</summary>
      <p>${escapeHtml(f.answer)}</p>
    </details>`).join('\n')));
        break;
      case 'related':
        blocks.push(sectionTag(sec.id, sec.title, `    <ul>\n${view.related.map((l) =>
          `      <li><h3><a href="${serviceHref(l.slug)}">${escapeHtml(l.label)}</a></h3>${l.description ? `<p>${escapeHtml(l.description)}</p>` : ''}</li>`).join('\n')}\n    </ul>
    <p><a href="${localizedPath(lang, 'services-index')}">${escapeHtml(labels.allServices)}</a></p>${links.guides.length ? `
    <p>${escapeHtml(labels.guidesTitle)}</p>
${linkList(links.guides)}` : ''}
${links.relatedTopics.length ? `${linkList(links.relatedTopics)}\n` : ''}    <p><a href="${links.topic}">${escapeHtml(labels.topicLink)}</a></p>`));
        break;
    }
  }

  const spec = view.spec.length
    ? `\n    <dl>\n${view.spec.map((c) => `      <dt>${escapeHtml(c.label)}</dt><dd>${escapeHtml(c.value)}</dd>`).join('\n')}\n    </dl>`
    : '';

  // The hero photo React shows (src/pages/ServicePage.tsx): the first image in view, so eager and high priority.
  const heroPhoto = serviceHeroPhoto(serviceId);
  const heroAlt = SERVICE_PHOTO_ALT[serviceId];
  const hero = heroPhoto
    ? `\n    <figure>${imgTag(heroPhoto, heroAlt ? t(lang, heroAlt[0], heroAlt[1]) : '', { eager: true, sizes: '(min-width: 1024px) 600px, 100vw' })}</figure>`
    : '';

  // "No CAD file?" in the closing band, as in the React page, while quote.sketch_upload is on.
  const sketch = sketchCopy((k, d) => t(lang, k, d));
  const sketchHtml = sketches ? `\n    <p><strong>${escapeHtml(sketch.title)}</strong> ${escapeHtml(sketch.text)}</p>` : '';

  const bodyHtml = `
${renderBreadcrumbs(lang, crumbs)}
  <header>
    <h1>${escapeHtml(view.h1)}</h1>
    ${view.heroText ? `<p>${escapeHtml(view.heroText)}</p>` : ''}
    <p><a href="${quoteHref}">${escapeHtml(view.cta.quote)}</a> <a href="${contactHref}">${escapeHtml(view.cta.engineer)}</a></p>${spec}${hero}
  </header>
${blocks.join('\n')}
  <section>
    <h2>${escapeHtml(view.cta.title)}</h2>
    <p>${escapeHtml(view.cta.text)}</p>${sketchHtml}
    <p><a href="${quoteHref}">${escapeHtml(view.cta.quote)}</a> <a href="${contactHref}">${escapeHtml(view.cta.engineer)}</a></p>
  </section>
${renderFooterLinks(lang)}
`;
  return { bodyHtml, crumbs, view };
}

function heroImageUrl(serviceId: ServiceId): string | undefined {
  const photo = serviceHeroPhoto(serviceId);
  return photo ? `${SITE_BASE}${photo.src}` : undefined;
}

function renderFromRow(lang: Lang, serviceId: ServiceId, row: ServicePageRow, blog: BlogData | null, sketches: boolean): { bodyHtml: string; jsonLd: string[] } {
  const { bodyHtml, crumbs, view } = renderView(lang, serviceId, row, blog, sketches);
  const canonicalUrl = `${SITE_BASE}${localizedPath(lang, 'service-detail', serviceId)}`;
  const jsonLd: string[] = [
    // Service JSON-LD description after the rule 8 filter (same text as the meta description).
    serviceSchemaFromRow({ ...row, meta_description: serviceHeadMeta(serviceId, row, labelsFor(lang), (k, d) => t(lang, k, d))?.description ?? view.heroText }, canonicalUrl, lang, heroImageUrl(serviceId)),
    breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href }))),
  ];
  const faqLd = faqPageSchemaFromRow(view.faq);
  if (faqLd) jsonLd.push(faqLd);
  return { bodyHtml, jsonLd };
}

function renderFromI18nFallback(lang: Lang, serviceId: ServiceId, blog: BlogData | null, sketches: boolean): { bodyHtml: string; jsonLd: string[] } {
  const { bodyHtml, crumbs } = renderView(lang, serviceId, null, blog, sketches);
  const jsonLd = [
    serviceSchema(lang, serviceId),
    breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href }))),
  ];
  return { bodyHtml, jsonLd };
}

export function renderServiceDetail(
  lang: Lang,
  serviceId: ServiceId,
  row: ServicePageRow | null,
  blog: BlogData | null = null,
  /** quote.sketch_upload is on. */
  sketches = false,
): { bodyHtml: string; jsonLd: string[] } {
  if (row) return renderFromRow(lang, serviceId, row, blog, sketches);
  return renderFromI18nFallback(lang, serviceId, blog, sketches);
}
