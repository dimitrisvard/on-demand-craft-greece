// Internal links of a service page beyond its own tables (SEO work order 2026-12-15, Phase 6.2: at least 25
// internal links in <main> on every service page, in every language). One definition for the Worker renderer
// (middleware/renderers/serviceDetail.ts) and the React page (src/pages/ServicePage.tsx), so the crawler HTML and
// the visible page carry the same links.
//
// - industries: the eight industry sections of the industries page, each by its own anchor;
// - materials: the material pages whose data lists the service (middleware/data/materials.ts `processes`);
// - guides: up to six articles of the page's topic, ranked by the service's terms in the English slug of the
//   article's translation group (language-neutral: every language links the same articles), newest first;
// - topic: the blog topic page of the service, or the blog index when the service has no topic of its own.
import type { Lang, ServiceId } from './types';
import { localizedPath } from './slugs';
import { MATERIALS } from './data/materials';
import { materialPath, materialsIndexPath, type MaterialSlug } from './data/materialSlugs';
import { blogArticlePath, blogCategoryPath, blogIndexPath, type BlogCategory, type BlogData } from './blog';
import { blogCategoryCopy } from './labels/blogLabels';

export const SERVICE_GUIDES_MAX = 6;

/** Topic page of each service; null = the blog index (no topic of its own). */
export const SERVICE_TOPIC: Record<ServiceId, BlogCategory | null> = {
  'cnc-machining': 'cnc-machining',
  'sheet-metal': 'sheet-metal',
  'injection-molding': 'injection-molding',
  'surface-finishes': 'materials-and-surfaces',
  '3d-printing': null,
  'rapid-prototyping': null,
};

/** Services without a topic of their own link the topics closest to them (by name, besides the blog index). */
export const SERVICE_RELATED_TOPICS: Record<ServiceId, readonly BlogCategory[]> = {
  'cnc-machining': [],
  'sheet-metal': [],
  'injection-molding': [],
  'surface-finishes': [],
  '3d-printing': ['injection-molding', 'casting'],
  'rapid-prototyping': ['cnc-machining', 'sheet-metal', 'injection-molding'],
};

/** Words of the English article slugs that mark an article about the service. */
export const SERVICE_TERMS: Record<ServiceId, readonly string[]> = {
  'cnc-machining': ['cnc', 'machining', 'milling', 'turning', 'lathe', 'drilling', 'tolerance', 'fixturing', 'toolpath'],
  'sheet-metal': ['sheet', 'bending', 'bend', 'laser', 'punching', 'welding', 'flange', 'hemming', 'fabrication'],
  'injection-molding': ['injection', 'molding', 'moulding', 'mold', 'mould', 'gate', 'ejector', 'draft', 'tooling'],
  'surface-finishes': ['anodizing', 'anodising', 'coating', 'plating', 'finish', 'passivation', 'powder', 'roughness', 'surface'],
  '3d-printing': ['3d', 'printing', 'prints', 'additive', 'sls', 'fdm', 'sla', 'mjf', 'printed', 'prototype', 'prototyping', 'vacuum', 'bridging'],
  'rapid-prototyping': ['prototype', 'prototyping', 'rapid', '3d', 'prints', 'bridge', 'bridging', 'low-volume', 'short-run', 'soft', 'vacuum'],
};

/** The eight industries of the industries page: i18n key of the name, anchor of the section. */
export const SERVICE_INDUSTRIES: ReadonlyArray<{ key: string; anchor: string; name: string }> = [
  { key: 'aerospace', anchor: 'aerospace', name: 'Aerospace' },
  { key: 'automotive', anchor: 'automotive', name: 'Automotive' },
  { key: 'medical', anchor: 'medical', name: 'Medical' },
  { key: 'robotics', anchor: 'robotics', name: 'Robotics' },
  { key: 'electronics', anchor: 'electronics', name: 'Electronics' },
  { key: 'energy', anchor: 'energy', name: 'Energy' },
  { key: 'consumer-goods', anchor: 'consumer-goods', name: 'Consumer Goods' },
  { key: 'machine-building', anchor: 'industrial-equipment', name: 'Machine Building' },
];

export interface LinkItem { href: string; label: string }

export interface ServiceLinkSet {
  industries: LinkItem[];
  materials: LinkItem[];
  materialsHub: string;
  guides: LinkItem[];
  topic: string;
  /** Related topic pages, named (only for services without a topic of their own). */
  relatedTopics: LinkItem[];
}

type Translate = (key: string, fallback: string) => string;

/** Material pages of a service, in the order of the material list. */
export function serviceMaterialSlugs(serviceId: ServiceId): MaterialSlug[] {
  return MATERIALS.filter((m) => m.processes.includes(serviceId)).map((m) => m.slug as MaterialSlug);
}

function words(slug: string): string[] {
  return slug.toLowerCase().split('-');
}

/** Up to SERVICE_GUIDES_MAX articles of the blog list for the service, best match first. */
export function serviceGuides(lang: Lang, serviceId: ServiceId, blog: BlogData | null | undefined): LinkItem[] {
  if (!blog?.ok || !blog.rows.length) return [];
  const terms = SERVICE_TERMS[serviceId];
  const topic = SERVICE_TOPIC[serviceId];
  const scored = blog.rows.map((r, order) => {
    const en = (r.translation_id && blog.enIndex?.[r.translation_id]) || r.slug;
    const w = words(en);
    const hits = terms.filter((t) => w.includes(t) || (t.includes('-') && en.includes(t))).length;
    const score = hits * 2 + (topic && r.category === topic ? 3 : 0);
    return { r, score, order };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, SERVICE_GUIDES_MAX)
    .map((s) => ({ href: blogArticlePath(lang, s.r.slug), label: s.r.title }));
}

export function serviceLinkSet(
  lang: Lang,
  serviceId: ServiceId,
  blog: BlogData | null | undefined,
  materialName: (slug: MaterialSlug) => string,
  t: Translate,
): ServiceLinkSet {
  const industriesPath = localizedPath(lang, 'industries');
  const topic = SERVICE_TOPIC[serviceId];
  return {
    industries: SERVICE_INDUSTRIES.map((i) => ({ href: `${industriesPath}#${i.anchor}`, label: t(`industry_${i.key}`, i.name) })),
    materials: serviceMaterialSlugs(serviceId).map((s) => ({ href: materialPath(s, lang), label: materialName(s) })),
    materialsHub: materialsIndexPath(lang),
    guides: serviceGuides(lang, serviceId, blog),
    topic: topic ? blogCategoryPath(lang, topic) : blogIndexPath(lang),
    relatedTopics: SERVICE_RELATED_TOPICS[serviceId].map((c) => ({ href: blogCategoryPath(lang, c), label: blogCategoryCopy(lang, c).name })),
  };
}
