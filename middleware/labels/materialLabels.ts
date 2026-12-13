// Material pages (rebuild Phase 4.4): labels and the view model shared by the React pages
// (src/pages/MaterialsIndex.tsx, src/pages/MaterialPage.tsx) and the Worker renderer
// (middleware/renderers/materials.ts), so the H1 and the ordered H2s are the same in the visible page and the
// crawler HTML. English only (no reviewed translations exist); the label table is keyed by language so that
// translations can be added later without changing callers.

import type { ServiceId } from '../types';
import {
  MATERIALS, MATERIAL_FAMILIES, PROPERTY_LABELS, getMaterial, materialsInFamily, familyLabel, propertyOf, formatProperty,
  type Material, type MaterialFamily, type PropertyId,
} from '../data/materials';
import { materialPath, materialsIndexPath, type MaterialSlug } from '../data/materialSlugs';

export interface MaterialLabels {
  breadcrumbHome: string;
  materials: string;
  indexH1: string;
  indexLead: string;
  indexTitle: string;
  indexDescription: string;
  onThisPage: string;
  gradeHeader: string;
  designationHeader: string;
  densityHeader: string;
  tensileHeader: string;
  maxTempHeader: string;
  ratingHeader: string;
  readingTitle: string;
  readingText: string[];
  properties: string;
  propertyHeader: string;
  valueHeader: string;
  basisHeader: string;
  propertiesNote: string;
  designations: string;
  systemHeader: string;
  processingSuffix: string;
  typicalTolerances: string;
  processesUsed: string;
  finishes: string;
  applications: string;
  designNotes: string;
  compare: string;
  compareIntro: string;
  thisPage: string;
  priceHeader: string;
  corrosionHeader: string;
  questions: string;
  others: string;
  allMaterials: string;
  familyCell: string;
  conditionCell: string;
  priceCell: string;
  processesCell: string;
  ctaTitle: (shortName: string) => string;
  ctaIndexTitle: string;
  ctaText: string;
  quote: string;
  engineer: string;
  quoteIn: (shortName: string) => string;
  serviceNames: Record<ServiceId, string>;
}

const EN: MaterialLabels = {
  breadcrumbHome: 'Home',
  materials: 'Materials',
  indexH1: 'Materials for custom parts',
  indexLead: 'Common metals and plastics with their standard designations, key properties and the processes we use for each. Pick a family, compare the grades, then open a page for the full data, design notes and questions.',
  indexTitle: 'Materials for CNC, sheet metal and 3D printing | Microns Hub',
  indexDescription: 'Aluminium, stainless and carbon steel, titanium, brass, copper and engineering plastics: designations, key properties and processes, grade by grade.',
  onThisPage: 'On this page',
  gradeHeader: 'Grade',
  designationHeader: 'Designation',
  densityHeader: 'Density',
  tensileHeader: 'Tensile strength',
  maxTempHeader: 'Max. service temperature',
  ratingHeader: 'Machinability',
  readingTitle: 'How to read these values',
  readingText: [
    'Each value states its basis: a minimum from the named material standard, or a typical value for the stated condition. Values are rounded and depend on product form, size and temper.',
    'They are reference data for choosing and comparing materials, not guaranteed values for your part. Design to the material standard and the inspection certificate of the batch.',
  ],
  properties: 'Properties',
  propertyHeader: 'Property',
  valueHeader: 'Value',
  basisHeader: 'Basis',
  propertiesNote: 'Reference values with their basis, rounded. They depend on product form, size and condition; design to the material standard and the inspection certificate of the batch.',
  designations: 'Standards and designations',
  systemHeader: 'System',
  processingSuffix: 'and tolerances',
  typicalTolerances: 'Typical tolerances',
  processesUsed: 'Processes for this material',
  finishes: 'Finishes',
  applications: 'Typical applications',
  designNotes: 'Design notes',
  compare: 'Compared with similar grades',
  compareIntro: 'Key values side by side. See each page for the basis of the numbers.',
  thisPage: 'this page',
  priceHeader: 'Relative price',
  corrosionHeader: 'Corrosion resistance',
  questions: 'Frequently asked questions',
  others: 'Other materials',
  allMaterials: 'All materials',
  familyCell: 'Family',
  conditionCell: 'Condition',
  priceCell: 'Relative price (vs 6061)',
  processesCell: 'Processes',
  ctaTitle: (shortName) => `Need a part in ${shortName}?`,
  ctaIndexTitle: 'Need a different grade?',
  ctaText: 'Send your drawing with the material you need. An engineer checks it and comes back with a price and a delivery date. No account needed.',
  quote: 'Get a quote',
  engineer: 'Talk to an engineer',
  quoteIn: (shortName) => `Quote a part in ${shortName}`,
  serviceNames: {
    'cnc-machining': 'CNC machining',
    'sheet-metal': 'Sheet metal',
    '3d-printing': '3D printing',
    'injection-molding': 'Injection molding',
    'surface-finishes': 'Surface finishes',
    'rapid-prototyping': 'Rapid prototyping',
  },
};

const LABELS: Record<'en', MaterialLabels> = { en: EN };

export function materialLabels(): MaterialLabels {
  return LABELS.en;
}

export const INDEX_PROPS: readonly PropertyId[] = ['density', 'tensile', 'maxTemp'];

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
  processingLabel: string;
}

export interface MaterialsIndexSection {
  id: MaterialFamily | 'reading';
  title: string;
  intro?: string;
  rows?: MaterialsIndexRow[];
}

export interface MaterialsIndexView {
  title: string;
  description: string;
  h1: string;
  lead: string;
  sections: MaterialsIndexSection[];
  ctaTitle: string;
  ctaText: string;
  crumbs: Array<{ label: string; href: string }>;
  canonicalPath: string;
}

/** The rating as shown in the tables: printability is marked, machinability is the column's default. */
export function ratingText(m: Material): string {
  return m.processingLabel === 'Machinability' ? m.rating : `${m.rating} (printability)`;
}

function indexRow(m: Material): MaterialsIndexRow {
  return {
    slug: m.slug,
    href: materialPath(m.slug),
    name: m.name,
    designation: m.designations[0]?.value ?? '',
    density: formatProperty(propertyOf(m, 'density')),
    tensile: formatProperty(propertyOf(m, 'tensile')),
    maxTemp: formatProperty(propertyOf(m, 'maxTemp')),
    rating: ratingText(m),
    processingLabel: m.processingLabel,
  };
}

export function materialsIndexView(): MaterialsIndexView {
  const l = materialLabels();
  const sections: MaterialsIndexSection[] = MATERIAL_FAMILIES
    .map((f) => ({ id: f.id, title: f.label, intro: f.intro, rows: materialsInFamily(f.id).map(indexRow) }))
    .filter((s) => s.rows.length > 0);
  sections.push({ id: 'reading', title: l.readingTitle });
  return {
    title: l.indexTitle,
    description: l.indexDescription,
    h1: l.indexH1,
    lead: l.indexLead,
    sections,
    ctaTitle: l.ctaIndexTitle,
    ctaText: l.ctaText,
    crumbs: [
      { label: l.breadcrumbHome, href: '/en' },
      { label: l.materials, href: materialsIndexPath() },
    ],
    canonicalPath: materialsIndexPath(),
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
  material: Material;
  title: string;
  description: string;
  h1: string;
  lead: string;
  spec: Array<{ label: string; value: string }>;
  properties: Array<{ id: PropertyId; label: string; value: string; basis: string }>;
  processes: Array<{ id: ServiceId; label: string }>;
  compare: CompareRow[];
  others: Array<{ href: string; name: string; family: string }>;
  sections: Array<{ id: MaterialSectionId; title: string }>;
  ctaTitle: string;
  ctaText: string;
  quoteLabel: string;
  crumbs: Array<{ label: string; href: string }>;
  canonicalPath: string;
}

export function materialView(slug: string): MaterialView | null {
  const m = getMaterial(slug);
  if (!m) return null;
  const l = materialLabels();
  const processes = m.processes.map((id) => ({ id, label: l.serviceNames[id] }));
  const siblings = materialsInFamily(m.family);
  const compare: CompareRow[] = siblings.length > 1
    ? siblings.map((s) => ({
      slug: s.slug,
      href: s.slug === m.slug ? null : materialPath(s.slug),
      name: s.slug === m.slug ? `${s.name} (${l.thisPage})` : s.name,
      tensile: formatProperty(propertyOf(s, 'tensile')),
      density: formatProperty(propertyOf(s, 'density')),
      rating: ratingText(s),
      corrosion: s.corrosion,
      price: s.price,
    }))
    : [];
  const others = MATERIALS.filter((o) => o.slug !== m.slug)
    .map((o) => ({ href: materialPath(o.slug), name: o.name, family: familyLabel(o.family) }));

  const sections: MaterialView['sections'] = [
    { id: 'properties', title: l.properties },
    { id: 'designations', title: l.designations },
    { id: 'processing', title: `${m.processingLabel} ${l.processingSuffix}` },
    { id: 'finishes', title: l.finishes },
    { id: 'applications', title: l.applications },
    { id: 'design', title: l.designNotes },
  ];
  if (compare.length) sections.push({ id: 'compare', title: l.compare });
  sections.push({ id: 'questions', title: l.questions }, { id: 'others', title: l.others });

  return {
    material: m,
    title: m.title,
    description: m.description,
    h1: m.name,
    lead: m.lead,
    spec: [
      { label: l.familyCell, value: familyLabel(m.family) },
      { label: l.conditionCell, value: m.condition },
      { label: m.processingLabel, value: m.rating },
      { label: l.priceCell, value: m.price },
      { label: l.processesCell, value: processes.map((p) => p.label).join(', ') },
    ],
    properties: m.properties.map((p) => ({ id: p.id, label: PROPERTY_LABELS[p.id], value: formatProperty(p), basis: p.basis })),
    processes,
    compare,
    others,
    sections,
    ctaTitle: l.ctaTitle(m.shortName),
    ctaText: l.ctaText,
    quoteLabel: l.quoteIn(m.shortName),
    crumbs: [
      { label: l.breadcrumbHome, href: '/en' },
      { label: l.materials, href: materialsIndexPath() },
      { label: m.name, href: materialPath(m.slug) },
    ],
    canonicalPath: materialPath(m.slug),
  };
}
