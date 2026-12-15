// Service sub-pages (SEO work order 2026-12-15, Phase 6.2 "New sub-pages"): the view model shared by the Worker
// renderer (middleware/renderers/serviceSub.ts) and React (src/pages/ServiceSubPage.tsx), so the crawler HTML and the
// page a visitor sees have the same H1, the same ordered H2s and the same links. Words come from the language file
// (middleware/data/serviceSubs-i18n/<lang>.json); links that are the same in every language (material pages, pool
// sources, related articles) from middleware/data/serviceSubs.ts.
import SUB_GUIDES from '../data/serviceSubGuides.json';
import { blogArticlePath } from '../blog';
import { materialPath } from '../data/materialSlugs';
import {
  SERVICE_SUB_LINKS, SERVICE_SUB_PARENT, isServiceSubId, serviceSubLanguages, subsOf, type ServiceSubId,
} from '../data/serviceSubs';
import type { ServiceSubSection, ServiceSubsText } from '../data/serviceSubs-i18n/types';
import { localizedPath } from '../slugs';
import type { Lang, ServiceId } from '../types';
import { ctaCopy, labelsFor, serviceLine } from './servicePageLabels';
import { STANDARDS_LABELS, namesIso2768, standardsById, type StandardLink } from './standardLinks';

type Translate = (key: string, fallback: string) => string;

/** Heading of the list of sub-pages on a parent service page and of the sibling list on a sub-page. */
export const SUB_PAGES_TITLE: Record<Lang, string> = {
  en: 'Processes in detail', de: 'Verfahren im Detail', fr: 'Procédés en détail', es: 'Procesos en detalle',
  it: 'Processi in dettaglio', nl: 'Processen in detail', pl: 'Procesy w szczegółach', pt: 'Processos em detalhe',
  sv: 'Processerna i detalj', da: 'Processerne i detaljer', fi: 'Prosessit tarkemmin', nb: 'Prosessene i detalj',
  hu: 'Eljárások részletesen', cs: 'Procesy podrobně',
};

export interface ServiceSubLink { id: ServiceSubId; name: string; href: string }

export interface ServiceSubView {
  id: ServiceSubId;
  parent: ServiceId;
  lang: Lang;
  name: string;
  h1: string;
  title: string;
  description: string;
  lead: string;
  canonicalPath: string;
  /** Every language that has the sub-pages, then x-default (English). */
  alternates: Array<{ lang: string; path: string }>;
  crumbs: Array<{ label: string; href: string }>;
  sections: Array<ServiceSubSection & { materials?: Array<{ name: string; href: string }>; standards?: StandardLink[] }>;
  faq: Array<{ q: string; a: string }>;
  guides: Array<{ title: string; href: string }>;
  siblings: ServiceSubLink[];
  parentLink: { label: string; href: string };
  labels: {
    faq: string;
    guides: string;
    materials: string;
    standards: string;
    iso2768: string | null;
    siblings: string;
    allServices: string;
  };
  cta: { title: string; text: string; quote: string; engineer: string };
}

type Guides = Record<string, Array<Record<string, { slug: string; title: string }>>>;

/** The sub-pages of a parent service in a language, for the parent page's list (empty when the language has none). */
export function subPageLinks(parent: ServiceId, lang: Lang, text: ServiceSubsText | null): ServiceSubLink[] {
  if (!text || !serviceSubLanguages().includes(lang)) return [];
  return subsOf(parent).flatMap((id) => (text[id] ? [{ id, name: text[id].name, href: localizedPath(lang, 'service-sub', id) }] : []));
}

/**
 * The view of one sub-page, or null when the id is unknown or the language has no sub-pages.
 * `materialNames` maps material slugs to their names in the language (material page texts).
 */
export function serviceSubView(
  id: string, lang: Lang, text: ServiceSubsText | null, t: Translate, materialNames: Partial<Record<string, string>> = {},
): ServiceSubView | null {
  if (!isServiceSubId(id) || !text || !serviceSubLanguages().includes(lang)) return null;
  const page = text[id];
  if (!page) return null;
  const parent = SERVICE_SUB_PARENT[id];
  const links = SERVICE_SUB_LINKS[id];
  const L = labelsFor(lang);
  const parentName = t(serviceLine(parent)?.key ?? '', serviceLine(parent)?.label ?? parent);
  const canonicalPath = localizedPath(lang, 'service-sub', id);
  const allTexts = [page.lead, ...page.sections.flatMap((s) => [...s.paragraphs, ...(s.bullets ?? []), ...(s.table?.rows.flat() ?? [])]), ...page.faq.map((f) => f.a)];
  const standards = standardsById(links.standards, lang);
  const sections = page.sections.map((s) => {
    if (s.key === 'materials') {
      return { ...s, materials: links.materials.map((m) => ({ name: materialNames[m] ?? m, href: materialPath(m, lang) })) };
    }
    if (s.key === 'tolerances') return { ...s, standards };
    return { ...s };
  });
  const guides = ((SUB_GUIDES as Guides)[id] ?? []).flatMap((g) => (g[lang] ? [{ title: g[lang].title, href: blogArticlePath(lang, g[lang].slug) }] : []));
  const langs = serviceSubLanguages();
  return {
    id, parent, lang,
    name: page.name,
    h1: page.h1,
    title: page.metaTitle,
    description: page.metaDescription,
    lead: page.lead,
    canonicalPath,
    alternates: [
      ...langs.map((l) => ({ lang: l, path: localizedPath(l, 'service-sub', id) })),
      { lang: 'x-default', path: localizedPath('en', 'service-sub', id) },
    ],
    crumbs: [
      { label: t('home', 'Home'), href: localizedPath(lang, 'homepage') },
      { label: t('seo_services_title', 'Services'), href: localizedPath(lang, 'services-index') },
      { label: parentName, href: localizedPath(lang, 'service-detail', parent) },
      { label: page.name, href: canonicalPath },
    ],
    sections,
    faq: page.faq,
    guides,
    siblings: subsOf(parent).filter((s) => s !== id && text[s]).map((s) => ({ id: s, name: text[s].name, href: localizedPath(lang, 'service-sub', s) })),
    parentLink: { label: parentName, href: localizedPath(lang, 'service-detail', parent) },
    labels: {
      faq: L.faqTitle,
      guides: L.guidesTitle,
      materials: L.materialPagesTitle,
      standards: STANDARDS_LABELS[lang].title,
      iso2768: namesIso2768(allTexts) || standards.some((s) => s.id === 'iso-85741') ? STANDARDS_LABELS[lang].iso2768 : null,
      siblings: SUB_PAGES_TITLE[lang],
      allServices: L.allServices,
    },
    cta: ctaCopy(t),
  };
}
