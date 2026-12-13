// Document titles and meta descriptions of every non-article page (rebuild Phase 2 item 4), 14 languages.
// The data lives in page-meta.json so the Node validator (scripts/rebuild/validate-meta.mjs, run by
// `npm run test:node`) can read it without a TypeScript loader. The same text is written into the content_pages /
// service_pages rows by workers/ops/migrations/0003_rebuild_meta_positioning.sql; this module is the fallback used
// when a row is missing (and the only source for pages without a row: blog index, quote). Rules: title 50 to 60
// characters, primary term first, "| Microns Hub" last; description 130 to 155 characters, complete sentences.
import type { Lang } from '../types';
import data from './page-meta.json';

export type PageMetaId =
  | 'home' | 'services-index'
  | 'cnc-machining' | 'sheet-metal' | '3d-printing' | 'injection-molding' | 'rapid-prototyping' | 'surface-finishes'
  | 'industries' | 'about' | 'contact' | 'our-work' | 'education' | 'blog' | 'legal-notice' | 'privacy-policy'
  | 'quote';

export interface PageMetaEntry {
  /** The page's primary search term; the title starts with it. */
  primary: string;
  /** Full document title, brand included ("... | Microns Hub"). */
  title: string;
  description: string;
}

const TABLE = data as unknown as Record<PageMetaId, Record<Lang, PageMetaEntry>>;

export function pageMeta(id: PageMetaId, lang: Lang | string): PageMetaEntry {
  const byLang = TABLE[id];
  const base = String(lang || 'en').split('-')[0];
  return byLang[base as Lang] ?? byLang.en;
}

export function pageMetaTitle(id: PageMetaId, lang: Lang | string): string {
  return pageMeta(id, lang).title;
}

export function pageMetaDescription(id: PageMetaId, lang: Lang | string): string {
  return pageMeta(id, lang).description;
}

/** True for the ids that have an entry (content_pages / service_pages slugs plus 'services-index' and 'quote'). */
export function isPageMetaId(id: string): id is PageMetaId {
  return Object.prototype.hasOwnProperty.call(TABLE, id) && !id.startsWith('$');
}
