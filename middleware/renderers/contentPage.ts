import { Lang, SITE_BASE, ContentPageSlug } from '../types';
import { t } from '../i18n';
import { localizedContentSlug, localizedPath } from '../slugs';
import { escapeHtml, renderFooterLinks, renderBreadcrumbs } from './common';
import { imgTag } from '../images';
import { contentPageSchemaFromRow, breadcrumbSchema, faqPageSchemaFromRow } from '../schema';
import { contentLabelsFor, contentPageView, contentHeadMeta, type ContentPageView, type ViewSection, type PhotoRef } from '../labels/contentPageLabels';
import { labelsFor } from '../labels/servicePageLabels';
import { legalCopy } from '../labels/legalLabels';
import { INDUSTRY_LINK_LABELS } from '../labels/industryLinks';
import { STANDARDS_LABELS } from '../labels/standardLinks';
import { materialsText } from '../data/materials-i18n';

interface ProseSection {
  type: 'prose';
  h2: string;
  paragraphs: string[];
  image_url?: string;
  image_alt?: string;
}

interface ListSectionItem {
  term?: string;
  description: string;
}
interface ListSection {
  type: 'list';
  h2: string;
  intro?: string;
  items: ListSectionItem[];
}

interface TableSection {
  type: 'table';
  h2: string;
  intro?: string;
  columns: string[];
  rows: string[][];
}

interface GridSectionCard {
  title: string;
  description: string;
  meta?: string;
  image_url?: string;
  image_alt?: string;
  href?: string;
}
interface GridSection {
  type: 'grid' | 'cards';
  h2: string;
  intro?: string;
  cards: GridSectionCard[];
}

interface CtaSection {
  type: 'cta';
  h2: string;
  body: string;
  button_label: string;
  button_href: string;
}

type ContentSection = ProseSection | ListSection | TableSection | GridSection | CtaSection;

export interface ContentPageRow {
  slug: string;
  language: Lang;
  localized_slug: string | null;
  title: string;
  meta_description: string;
  h1: string;
  tagline: string | null;
  lead_paragraph: string;
  sections: ContentSection[];
  faq: Array<{ question: string; answer: string }>;
  cross_links: Array<{ label: string; href: string }>;
  internal_links: Array<{ label: string; href: string }>;
  schema_type: string | null;
  structured_data: {
    contactPoints?: Array<Record<string, unknown>>;
    organization?: Record<string, unknown>;
  } | null;
}

const e = escapeHtml;

// The alt text is the caption when there is one, otherwise what the photo shows (SEO audit Phase 5.2).
function img(lang: Lang, p: PhotoRef | null, alt?: string): string {
  if (!p) return '';
  const text = alt ?? (p.alt ? t(lang, p.alt[0], p.alt[1]) : '');
  return imgTag(p, text, { sizes: '(min-width: 1024px) 400px, 100vw' });
}

function dlRows(rows: Array<{ label: string; value: string; href?: string }>): string {
  return `    <dl>\n${rows.map((r) => `      <dt>${e(r.label)}</dt><dd>${r.href ? `<a href="${e(r.href)}">${e(r.value)}</a>` : e(r.value)}</dd>`).join('\n')}\n    </dl>`;
}

/** An industry block's articles and material pages (Phase 6.2), the same lists React prints. */
function industryLinkLists(lang: Lang, links: Extract<ViewSection, { kind: 'industry' }>['links']): string {
  const IL = INDUSTRY_LINK_LABELS[lang];
  const names = materialsText(lang).materials;
  const list = (items: Array<{ href: string; label: string }>) => `\n    <ul>\n${items.map((x) => `      <li><a href="${e(x.href)}">${e(x.label)}</a></li>`).join('\n')}\n    </ul>`;
  return `${links.guides.length ? `\n    <p>${e(IL.guides)}</p>${list(links.guides.map((g) => ({ href: g.href, label: g.title })))}` : ''}${links.materials.length ? `\n    <p>${e(IL.materials)}</p>${list(links.materials.map((m) => ({ href: m.href, label: names[m.slug]?.name ?? m.slug })))}` : ''}${links.standards.length ? `
    <p>${e(STANDARDS_LABELS[lang].title)}</p>
    <ul>
${links.standards.map((x) => `      <li><a href="${e(x.href)}" rel="noopener"${x.hreflang ? ` hreflang="${x.hreflang}"` : ''}>${e(x.name)}</a>, ${e(x.publisher)}: ${e(x.title)}</li>`).join('\n')}
    </ul>` : ''}`;
}

function sectionInner(lang: Lang, s: ViewSection, quoteHref: string): string {
  const L = contentLabelsFor(lang);
  switch (s.kind) {
    case 'prose':
    case 'industry': {
      const fig = s.photo ? `    <figure>${img(lang, s.photo)}</figure>\n` : '';
      const ps = s.paragraphs.map((p) => `    <p>${e(p)}</p>`).join('\n');
      const link = s.kind === 'industry' ? `\n    <p><a href="${quoteHref}">${e(L.industryQuote)}</a></p>` : '';
      return `${fig}${ps}${s.kind === 'industry' ? industryLinkLists(lang, s.links) : ''}${link}`;
    }
    case 'list': {
      const intro = s.intro ? `    <p>${e(s.intro)}</p>\n` : '';
      if (s.ordered) {
        return `${intro}    <ol>\n${s.items.map((it) => `      <li><h3>${e(it.term)}</h3><p>${e(it.description)}</p></li>`).join('\n')}\n    </ol>`;
      }
      return `${intro}    <dl>\n${s.items.map((it) => `${it.term ? `      <dt>${e(it.term)}</dt>\n` : ''}      <dd>${e(it.description)}</dd>`).join('\n')}\n    </dl>`;
    }
    case 'table': {
      const intro = s.intro ? `    <p>${e(s.intro)}</p>\n` : '';
      return `${intro}    <table>
      <thead><tr>${s.columns.map((c) => `<th>${e(c)}</th>`).join('')}</tr></thead>
      <tbody>
${s.rows.map((r) => `        <tr>${r.map((c) => `<td>${e(c)}</td>`).join('')}</tr>`).join('\n')}
      </tbody>
    </table>`;
    }
    case 'cards': {
      const intro = s.intro ? `    <p>${e(s.intro)}</p>\n` : '';
      return `${intro}    <ul>\n${s.cards.map((c) => {
        const heading = c.href ? `<a href="${e(c.href)}">${e(c.title)}</a>` : e(c.title);
        return `      <li>${img(lang, c.photo)}<h3>${heading}</h3>${c.description ? `<p>${e(c.description)}</p>` : ''}${c.meta ? `<p>${e(c.meta)}</p>` : ''}</li>`;
      }).join('\n')}\n    </ul>`;
    }
    case 'cases': {
      const intro = s.intro ? `    <p>${e(s.intro)}</p>\n` : '';
      return `${intro}    <p>${e(s.note)}</p>
    <ul>
${s.cases.map((c) => `      <li>${img(lang, c.photo)}<h3>${e(c.title)}</h3>${c.description ? `<p>${e(c.description)}</p>` : ''}${c.fields.length ? `<dl>${c.fields.map((f) => `${f.label ? `<dt>${e(f.label)}</dt>` : ''}<dd>${e(f.value)}</dd>`).join('')}</dl>` : ''}</li>`).join('\n')}
    </ul>`;
    }
    case 'audience':
      return `    <ul>\n${s.items.map((it) => `      <li><h3>${e(it.title)}</h3><p>${e(it.text)}</p></li>`).join('\n')}\n    </ul>`;
    case 'where':
    case 'who':
      return `    <p>${e(s.text)}</p>`;
    case 'company':
    case 'direct':
      return `${dlRows(s.rows)}\n    <p><a href="${e(s.mapHref)}" rel="noopener">${e(s.mapLabel)}</a></p>`;
    case 'message':
      return '';
    case 'price':
      return `    <p>${e(s.text)}</p>\n    <p><a href="${quoteHref}">${e(t(lang, 'mh_get_quote', 'Get a quote'))}</a></p>`;
    case 'gallery':
      return `    <ul>\n${s.items.map((g) => `      <li><figure>${img(lang, g.photo, g.caption)}<figcaption>${e(g.caption)}</figcaption></figure></li>`).join('\n')}\n    </ul>`;
    case 'faq':
      return s.items.map((f) => `    <details>
      <summary>${e(f.question)}</summary>
      <p>${e(f.answer)}</p>
    </details>`).join('\n');
    case 'related':
      return `    <ul>\n${s.links.map((l) => `      <li><a href="${e(l.href)}">${e(l.label)}</a></li>`).join('\n')}\n    </ul>`;
    default:
      return '';
  }
}

/**
 * Crawler HTML of a content page from the shared view model (middleware/labels/contentPageLabels.ts), the
 * same model the React pages render, so H1 and the ordered H2s match in every language. Used with a row
 * (renderContentFromRow) and without one (simplePage.ts and industries.ts fallbacks).
 */
export function renderContentView(lang: Lang, view: ContentPageView, selfPath: string): { bodyHtml: string; crumbs: Array<{ label: string; href: string }> } {
  const crumbs = [
    { label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') },
    { label: view.h1, href: selfPath },
  ];
  const quoteHref = localizedPath(lang, 'quote');
  const contactHref = localizedPath(lang, 'contact');
  const nav = view.nav.length
    ? `  <nav aria-label="${e(labelsFor(lang).onThisPage)}">
    <ul>
${view.nav.map((n) => `      <li><a href="#${e(n.id)}">${e(n.title)}</a></li>`).join('\n')}
    </ul>
  </nav>\n`
    : '';
  const blocks = view.sections.map((s) => {
    const inner = sectionInner(lang, s, quoteHref);
    return `  <section id="${e(s.id)}">
    <h2>${e(s.title)}</h2>
${inner}
  </section>`;
  }).join('\n');
  const cta = view.cta
    ? `  <section>
    <h2>${e(view.cta.title)}</h2>
    <p>${e(view.cta.text)}</p>
    <p><a href="${quoteHref}">${e(view.cta.quote)}</a> <a href="${contactHref}">${e(view.cta.engineer)}</a></p>
  </section>\n`
    : '';

  const bodyHtml = `
${renderBreadcrumbs(lang, crumbs)}
  <header>
    <h1>${e(view.h1)}</h1>
${view.lead ? `    <p>${e(view.lead)}</p>\n` : ''}  </header>
${nav}${blocks}
${cta}${renderFooterLinks(lang)}
`;
  return { bodyHtml, crumbs };
}

export function faqOf(view: ContentPageView): Array<{ question: string; answer: string }> {
  const s = view.sections.find((x) => x.kind === 'faq');
  return s && s.kind === 'faq' ? s.items : [];
}

/** Row-backed legal pages: React (LegalContentPage.tsx) renders no FAQ for them, and their related links sit under "Related pages". */
export const LEGAL_CONTENT_SLUGS: ReadonlySet<string> = new Set(['legal-notice', 'privacy-policy', 'cookie-policy', 'terms']);

/** The legal page view: no FAQ (neither in the body nor as FAQPage data), the row's cross links under the legal layout's heading. */
export function legalView(lang: Lang, view: ContentPageView, row: ContentPageRow): ContentPageView {
  const sections: ViewSection[] = view.sections.filter((s) => s.kind !== 'faq' && s.kind !== 'related');
  const links = (row.cross_links ?? []).filter((l) => l && l.href && l.label);
  if (links.length) sections.push({ kind: 'related', id: 'related', title: legalCopy(lang).layout.relatedPages, links });
  return { ...view, sections };
}

export function renderContentFromRow(
  lang: Lang,
  row: ContentPageRow,
  slug: ContentPageSlug,
  urlPath?: string,
): { bodyHtml: string; jsonLd: string[] } {
  // urlPath: the page's canonical path as the handler computed it; without it, the page's own localized URL
  // (e.g. /de/ueber-uns), the same path the SEO handler uses as canonical.
  const canonicalPath = urlPath ?? `/${lang}/${localizedContentSlug(lang, slug, row.localized_slug ?? null)}`;
  const canonicalUrl = `${SITE_BASE}${canonicalPath}`;
  const baseView = contentPageView(slug, row, lang, (k, d) => t(lang, k, d));
  const view = LEGAL_CONTENT_SLUGS.has(slug) ? legalView(lang, baseView, row) : baseView;
  // Crumbs: the localized "Home" label (t('home')) on /{lang}, then the page; BreadcrumbList below uses the same.
  const { bodyHtml, crumbs } = renderContentView(lang, view, canonicalPath);

  // Name and description in the page JSON-LD follow the filtered head (rule 8), not the raw row.
  const head = contentHeadMeta(slug, row, lang);
  const jsonLd: string[] = [
    contentPageSchemaFromRow({ ...row, title: head?.title ?? row.title, meta_description: head?.description ?? row.meta_description }, canonicalUrl),
    breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href }))),
  ];
  // Legal pages: legalView removed the FAQ, so no FAQPage data either.
  const faqLd = faqPageSchemaFromRow(faqOf(view));
  if (faqLd) jsonLd.push(faqLd);

  return { bodyHtml, jsonLd };
}
