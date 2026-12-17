// URL slugs of the material pages. Kept apart from the data module so the router (middleware/slugs.ts) can
// recognise a material URL without loading the page content. The URL is /{lang}/materials[/<slug>] in every
// language: the segment "materials" and the material slugs are the same everywhere (stable, no translated segment).
// A language has material pages when its text file is complete (materialLanguages()); other languages have no
// such route (they fall through as before) and their navigation links go to the English pages.
// workers/ops/src/content/sitemap-xml.ts keeps copies (MATERIAL_SITEMAP_SLUGS, MATERIAL_SITEMAP_LANGUAGES); a site
// test compares them.
import { MATERIAL_LANGUAGES } from './materialLanguages';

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

/** Source language of the material texts, and the x-default / fallback target. */
export const MATERIALS_LANG = 'en' as const;
export const MATERIALS_SEGMENT = 'materials';

/** Languages whose material text file is complete: only these are routed, linked, in hreflang and in the sitemap. */
export function materialLanguages(): readonly string[] {
  return MATERIAL_LANGUAGES;
}

export function isMaterialLanguage(lang: string): boolean {
  return (MATERIAL_LANGUAGES as readonly string[]).includes(lang);
}

/** The language whose material pages a visitor of `lang` is sent to: `lang` when available, else English. */
export function materialsLangFor(lang: string): string {
  return isMaterialLanguage(lang) ? lang : MATERIALS_LANG;
}

export function isMaterialSlug(s: string): s is MaterialSlug {
  return (MATERIAL_SLUGS as readonly string[]).includes(s);
}

/** Paths in the language itself when it has material pages, else the English pages. */
export const materialsIndexPath = (lang: string = MATERIALS_LANG): string => `/${materialsLangFor(lang)}/${MATERIALS_SEGMENT}`;
export const materialPath = (slug: MaterialSlug, lang: string = MATERIALS_LANG): string => `/${materialsLangFor(lang)}/${MATERIALS_SEGMENT}/${slug}`;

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
export function materialHrefForRowName(name: string, lang: string = MATERIALS_LANG): string | null {
  const n = name.trim();
  for (const [re, target] of SERVICE_ROW_LINKS) {
    if (re.test(n)) return target.startsWith('#') ? `${materialsIndexPath(lang)}${target}` : `${materialsIndexPath(lang)}/${target}`;
  }
  return null;
}

/**
 * English names of the service pages' materials rows, in row order (live service_pages, 15 Dec 2026). Every
 * language has the same rows in the same order, so a row of another language is linked through the English name
 * at its position (SEO work order 2026-12-15, Phase 6.1: the material links existed in English only). Used only
 * when the row count matches, so an edited table never links a wrong row.
 */
export const SERVICE_MATERIAL_ROWS_EN: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'cnc-machining': ['Aluminum', 'Stainless steel', 'Carbon steel', 'Tool steel', 'Titanium', 'Brass', 'Copper', 'POM (Delrin)', 'PEEK', 'Nylon'],
  'sheet-metal': ['Mild steel', 'Galvanized steel', 'Stainless steel', 'Aluminum', 'Brass', 'Copper', 'Spring steel'],
  '3d-printing': ['ABS', 'PLA', 'PETG', 'PC', 'ASA', 'TPU (flexible)', 'Tough Resin (ABS-like)', 'Rigid Resin (GF-reinforced)', 'Clear Resin', 'High-Temp Resin', 'PA12 Nylon', 'PA12 Glass-Filled'],
  'injection-molding': ['ABS', 'Polycarbonate (PC)', 'PC/ABS blend', 'Polypropylene (PP)', 'Polyethylene (PE)', 'POM (Acetal / Delrin)', 'Nylon (PA6, PA66)', 'TPE / TPU', 'PMMA (Acrylic)'],
});

/**
 * Link of a row of a service page's materials table in `lang` (the material pages of that language). `sourceIndex`
 * and `sourceCount` are the row's position in the stored table and that table's row count (the view may leave out a
 * row), so another language's row is matched to the English row at the same stored position.
 */
export function materialHrefForServiceRow(serviceId: string, row: { material: string; sourceIndex: number }, sourceCount: number, lang: string): string | null {
  if (lang === MATERIALS_LANG) return materialHrefForRowName(row.material, lang);
  const en = SERVICE_MATERIAL_ROWS_EN[serviceId];
  if (!en || en.length !== sourceCount) return null;
  return materialHrefForRowName(en[row.sourceIndex] ?? '', lang);
}
