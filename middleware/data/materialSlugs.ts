// URL slugs of the material pages (rebuild Phase 4.4). Kept apart from the data module so the router
// (middleware/slugs.ts) can recognise a material URL without loading the page content. English only: no reviewed
// translations exist, so /{other language}/materials is not a route (it falls through as before).
// workers/ops/src/content/sitemap-xml.ts keeps a copy (MATERIAL_SITEMAP_SLUGS); a site test compares the two.
export const MATERIAL_SLUGS = [
  'aluminium-6061',
  'aluminium-6082',
  'aluminium-7075',
  'stainless-steel-304',
  'stainless-steel-316l',
  'structural-steel-s235-s355',
  'steel-c45',
  'titanium-grade-5',
  'brass-cuzn39pb3',
  'copper-cu-etp',
  'pom-acetal',
  'peek',
  'pa12-nylon',
] as const;
export type MaterialSlug = typeof MATERIAL_SLUGS[number];

export const MATERIALS_LANG = 'en' as const;
export const MATERIALS_SEGMENT = 'materials';

export function isMaterialSlug(s: string): s is MaterialSlug {
  return (MATERIAL_SLUGS as readonly string[]).includes(s);
}

export const materialsIndexPath = (): string => `/${MATERIALS_LANG}/${MATERIALS_SEGMENT}`;
export const materialPath = (slug: MaterialSlug): string => `/${MATERIALS_LANG}/${MATERIALS_SEGMENT}/${slug}`;

// ─── Links from the service pages' materials tables (work order 4.4 item 4) ───────────────────────────────
// Row names of the live service_pages materials tables (English) mapped to a material page or to a family
// section of the index. Only exact names; anything else stays plain text.
const SERVICE_ROW_LINKS: ReadonlyArray<[RegExp, string]> = [
  [/^alumini?um$/i, '#aluminium'],
  [/^stainless steel$/i, '#stainless-steel'],
  [/^(carbon|mild) steel$/i, '#steel'],
  [/^titanium$/i, '#titanium'],
  [/^(brass|copper)$/i, '#copper-alloys'],
  [/^pom( \((delrin|acetal( \/ delrin)?)\))?$/i, 'pom-acetal'],
  [/^peek$/i, 'peek'],
  [/^pa12 nylon$/i, 'pa12-nylon'],
];

/** Path of the material page or index section for a service-page material row name, or null. */
export function materialHrefForRowName(name: string): string | null {
  const n = name.trim();
  for (const [re, target] of SERVICE_ROW_LINKS) {
    if (re.test(n)) return target.startsWith('#') ? `${materialsIndexPath()}${target}` : `${materialsIndexPath()}/${target}`;
  }
  return null;
}
