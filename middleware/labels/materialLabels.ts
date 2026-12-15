// Material pages: the view model shared by the React pages (src/pages/MaterialsIndex.tsx,
// src/pages/MaterialPage.tsx) and the Worker renderer (middleware/renderers/materials.ts), so the H1 and the
// ordered H2s are the same in the visible page and the crawler HTML, in every language.
//
// The numbers come from middleware/data/materials.ts, the words from one language file
// (middleware/data/materials-i18n/<lang>.json). The caller passes the text in: the Worker takes it from the
// registry (materials-i18n/index.ts), React loads one language (src/lib/materialsText.ts). This module must not
// import the registry, or the browser bundle would carry every language.

import MATERIAL_GUIDES from '../data/materialGuides.json';
import { blogArticlePath } from '../blog';
import { namedStandardIds } from '../data/namedStandards';
import { STANDARDS_LABELS, standardsById, type StandardLink } from './standardLinks';
import type { Lang, ServiceId } from '../types';
import {
  MATERIALS, MATERIAL_FAMILY_IDS, getMaterial, materialsInFamily, propertyOf,
  type Material, type MaterialFamily, type MaterialProperty, type PropertyId,
} from '../data/materials';
import { MATERIALS_LANG, isMaterialLanguage, materialLanguages, materialPath, materialsIndexPath, type MaterialSlug } from '../data/materialSlugs';
import type { MaterialsLabelsText, MaterialsText, MaterialText } from '../data/materials-i18n/types';

export type MaterialLabels = MaterialsLabelsText;
export type { MaterialsText, MaterialText };

export const INDEX_PROPS: readonly PropertyId[] = ['density', 'tensile', 'maxTemp'];

const fill = (template: string, vars: Record<string, string>): string =>
  template.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? vars[k] : all));

/** "{about} 2.8" to "about 2.8" / "ca. 2,8": the value words and the decimal separator of the language. */
export function localizeValue(value: string, l: MaterialsLabelsText): string {
  const words = fill(value, l.valueWords as Record<string, string>);
  return l.decimalSeparator === ',' ? words.replace(/(\d)\.(\d)/g, '$1,$2') : words;
}

/** "310 MPa", "about 0.31 W/(m·K)". */
export function formatProperty(p: MaterialProperty | null, l: MaterialsLabelsText): string {
  return p ? `${localizeValue(p.value, l)} ${p.unit}` : '';
}

/** The rating as shown in the tables: printability is marked, machinability is the column's default. */
export function ratingText(m: Material, l: MaterialsLabelsText): string {
  const rating = l.rating[m.rating];
  return m.processing === 'machinability' ? rating : fill(l.ratingPrintability, { rating });
}

/** The designations of a material in display form: codes from the data, worded ones from the language file. */
export function designationRows(m: Material, text: MaterialsText): Array<{ id: string; system: string; value: string }> {
  const t = text.materials[m.slug];
  return m.designations.map((d) => ({
    id: d.system,
    system: text.labels.designationSystem[d.system],
    value: d.value ?? t.designations[d.system] ?? '',
  }));
}

/** hreflang alternates of a material page: one per language with material pages, then x-default (English). */
export function materialAlternates(pathFor: (lang: string) => string): Array<{ lang: string; path: string }> {
  return [
    ...materialLanguages().map((lang) => ({ lang, path: pathFor(lang) })),
    { lang: 'x-default', path: pathFor(MATERIALS_LANG) },
  ];
}

// ─── Index view ───────────────────────────────────────────────────────────────

export interface MaterialsIndexRow {
  slug: MaterialSlug;
  href: string;
  name: string;
  designation: string;
  density: string;
  tensile: string;
  maxTemp: string;
  rating: string;
}

export interface MaterialsIndexSection {
  id: MaterialFamily | 'reading';
  title: string;
  intro?: string;
  rows?: MaterialsIndexRow[];
}

export interface MaterialsIndexView {
  lang: string;
  labels: MaterialsLabelsText;
  title: string;
  description: string;
  h1: string;
  lead: string;
  sections: MaterialsIndexSection[];
  readingText: string[];
  ctaTitle: string;
  ctaText: string;
  crumbs: Array<{ label: string; href: string }>;
  canonicalPath: string;
  alternates: Array<{ lang: string; path: string }>;
}

/** null when the language has no material pages (the route does not exist there). */
export function materialsIndexView(lang: string, text: MaterialsText): MaterialsIndexView | null {
  if (!isMaterialLanguage(lang)) return null;
  const l = text.labels;
  const row = (m: Material): MaterialsIndexRow => ({
    slug: m.slug,
    href: materialPath(m.slug, lang),
    name: text.materials[m.slug].name,
    designation: designationRows(m, text)[0]?.value ?? '',
    density: formatProperty(propertyOf(m, 'density'), l),
    tensile: formatProperty(propertyOf(m, 'tensile'), l),
    maxTemp: formatProperty(propertyOf(m, 'maxTemp'), l),
    rating: ratingText(m, l),
  });
  const sections: MaterialsIndexSection[] = MATERIAL_FAMILY_IDS
    .map((id) => ({ id, title: l.family[id].label, intro: l.family[id].intro, rows: materialsInFamily(id).map(row) }))
    .filter((s) => s.rows.length > 0);
  sections.push({ id: 'reading', title: text.index.readingTitle });
  return {
    lang,
    labels: l,
    title: text.index.metaTitle,
    description: text.index.metaDescription,
    h1: text.index.h1,
    lead: text.index.lead,
    sections,
    readingText: text.index.readingText,
    ctaTitle: text.index.ctaTitle,
    ctaText: l.ctaText,
    crumbs: [
      { label: l.breadcrumbHome, href: `/${lang}` },
      { label: l.materials, href: materialsIndexPath(lang) },
    ],
    canonicalPath: materialsIndexPath(lang),
    alternates: materialAlternates((x) => materialsIndexPath(x)),
  };
}

// ─── Detail view ──────────────────────────────────────────────────────────────

export type MaterialSectionId =
  | 'properties' | 'designations' | 'processing' | 'finishes' | 'applications' | 'design' | 'compare' | 'questions' | 'others';

export interface CompareRow {
  slug: MaterialSlug;
  href: string | null;
  name: string;
  tensile: string;
  density: string;
  rating: string;
  corrosion: string;
  price: string;
}

export interface MaterialView {
  lang: string;
  labels: MaterialsLabelsText;
  material: Material;
  /** The translated texts of this material (notes, finishes, applications, FAQ). */
  text: MaterialText;
  title: string;
  description: string;
  h1: string;
  lead: string;
  spec: Array<{ label: string; value: string }>;
  properties: Array<{ id: PropertyId; label: string; value: string; basis: string }>;
  designations: Array<{ id: string; system: string; value: string }>;
  processes: Array<{ id: ServiceId; label: string }>;
  compare: CompareRow[];
  others: Array<{ href: string; name: string; family: string }>;
  /** Comparison articles about this material in the page's language (middleware/data/materialGuides.json). */
  guides: Array<{ href: string; title: string }>;
  guidesLabel: string;
  /** Standards the page names, linked to their pool entries (Phase 6.2), under the designations table. */
  standards: StandardLink[];
  standardsTitle: string;
  sections: Array<{ id: MaterialSectionId; title: string }>;
  ctaTitle: string;
  ctaText: string;
  quoteLabel: string;
  crumbs: Array<{ label: string; href: string }>;
  canonicalPath: string;
  alternates: Array<{ lang: string; path: string }>;
}

/** null for an unknown slug, and when the language has no material pages. */
const GUIDES_LABEL: Record<string, string> = {
  en: 'Comparison guides', de: 'Vergleichsartikel', fr: 'Guides comparatifs', es: 'Guías comparativas', it: 'Guide comparative',
  nl: 'Vergelijkende artikelen', pl: 'Porównania materiałów', pt: 'Guias comparativos', sv: 'Jämförande guider', da: 'Sammenlignende guides',
  fi: 'Vertailuoppaat', nb: 'Sammenlignende veiledninger', hu: 'Összehasonlító útmutatók', cs: 'Srovnávací články',
};

/** The comparison articles of a material in a language; a language without a version gets no link. */
export function materialGuides(slug: string, lang: string): Array<{ href: string; title: string }> {
  const groups = (MATERIAL_GUIDES as Record<string, Array<Record<string, { slug: string; title: string }>>>)[slug] ?? [];
  return groups.flatMap((g) => (g[lang] ? [{ href: blogArticlePath(lang as Lang, g[lang].slug), title: g[lang].title }] : []));
}

/** Every string of a material's text (lead, notes, designations, FAQ ...), for finding the standards it names. */
function stringsOf(x: unknown): string[] {
  if (typeof x === 'string') return [x];
  if (Array.isArray(x)) return x.flatMap(stringsOf);
  if (x && typeof x === 'object') return Object.values(x).flatMap(stringsOf);
  return [];
}

export function materialView(slug: string, lang: string, text: MaterialsText): MaterialView | null {
  const m = getMaterial(slug);
  if (!m || !isMaterialLanguage(lang)) return null;
  const l = text.labels;
  const t = text.materials[m.slug];
  const nameOf = (x: Material) => text.materials[x.slug].name;
  const processes = m.processes.map((id) => ({ id, label: l.serviceNames[id] }));
  const siblings = materialsInFamily(m.family);
  const compare: CompareRow[] = siblings.length > 1
    ? siblings.map((s) => ({
      slug: s.slug,
      href: s.slug === m.slug ? null : materialPath(s.slug, lang),
      name: s.slug === m.slug ? `${nameOf(s)} (${l.thisPage})` : nameOf(s),
      tensile: formatProperty(propertyOf(s, 'tensile'), l),
      density: formatProperty(propertyOf(s, 'density'), l),
      rating: ratingText(s, l),
      corrosion: l.corrosion[s.corrosion],
      price: l.price[s.price],
    }))
    : [];
  const others = MATERIALS.filter((o) => o.slug !== m.slug)
    .map((o) => ({ href: materialPath(o.slug, lang), name: nameOf(o), family: l.family[o.family].label }));

  const sections: MaterialView['sections'] = [
    { id: 'properties', title: l.properties },
    { id: 'designations', title: l.designations },
    { id: 'processing', title: l.processingTitle[m.processing] },
    { id: 'finishes', title: l.finishes },
    { id: 'applications', title: l.applications },
    { id: 'design', title: l.designNotes },
  ];
  if (compare.length) sections.push({ id: 'compare', title: l.compare });
  sections.push({ id: 'questions', title: l.questions }, { id: 'others', title: l.others });

  return {
    lang,
    labels: l,
    material: m,
    text: t,
    title: t.metaTitle,
    description: t.metaDescription,
    h1: t.name,
    lead: t.lead,
    spec: [
      { label: l.familyCell, value: l.family[m.family].label },
      { label: l.conditionCell, value: t.condition },
      { label: l.processingLabel[m.processing], value: l.rating[m.rating] },
      { label: l.priceCell, value: l.price[m.price] },
      { label: l.processesCell, value: processes.map((p) => p.label).join(', ') },
    ],
    properties: m.properties.map((p) => ({ id: p.id, label: l.property[p.id], value: formatProperty(p, l), basis: t.basis[p.id] ?? '' })),
    designations: designationRows(m, text),
    processes,
    compare,
    others,
    guides: materialGuides(m.slug, lang),
    guidesLabel: GUIDES_LABEL[lang] ?? GUIDES_LABEL.en,
    standards: standardsById(namedStandardIds([...stringsOf(t), ...designationRows(m, text).map((d) => d.value)]), lang as Lang),
    standardsTitle: STANDARDS_LABELS[lang as Lang].title,
    sections,
    ctaTitle: fill(l.ctaTitle, { name: t.shortName }),
    ctaText: l.ctaText,
    quoteLabel: fill(l.quoteIn, { name: t.shortName }),
    crumbs: [
      { label: l.breadcrumbHome, href: `/${lang}` },
      { label: l.materials, href: materialsIndexPath(lang) },
      { label: t.name, href: materialPath(m.slug, lang) },
    ],
    canonicalPath: materialPath(m.slug, lang),
    alternates: materialAlternates((x) => materialPath(m.slug, x)),
  };
}
