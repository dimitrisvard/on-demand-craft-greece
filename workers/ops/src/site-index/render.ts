// The renderers of the website Worker for the search index (roadmap WP 3.1). Loaded with a dynamic import by pages.ts:
// this module brings the texts of all languages into memory.

import { MATERIAL_SLUGS } from '../../../../middleware/data/materialSlugs';
import { SERVICE_SUB_IDS, serviceSubLanguages } from '../../../../middleware/data/serviceSubs';
import { renderContentFromRow, type ContentPageRow } from '../../../../middleware/renderers/contentPage';
import { renderHomepage } from '../../../../middleware/renderers/homepage';
import { renderMaterialRoute } from '../../../../middleware/renderers/materials';
import { renderServiceDetail } from '../../../../middleware/renderers/serviceDetail';
import { renderServicesIndex } from '../../../../middleware/renderers/servicesIndex';
import { renderServiceSubRoute } from '../../../../middleware/renderers/serviceSub';
import { localizedContentSlug, localizedPath } from '../../../../middleware/slugs';
import { LANGUAGES, type ContentPageSlug, type Lang, type ParsedRoute, type ServiceId } from '../../../../middleware/types';
import type { Row } from '../db/postgrest';
import { decodeEntities } from '../mail-in/parse';
import type { PageKind } from './pages';

export interface RenderedPage {
  path: string;
  title: string;
  html: string;
}

/** The H1 the visitor sees is the title of a rendered page. */
function h1Of(html: string): string {
  const start = html.indexOf('<h1>');
  const end = html.indexOf('</h1>', start);
  return start < 0 || end < 0 ? '' : decodeEntities(html.slice(start + 4, end)).replace(/\s+/g, ' ').trim();
}

/** The page without its end: the "Request a quote" block, the site links and the legal line. The block is the last
 *  <section> of every renderer and has no id; the other sections have one, except on the home page. */
export function withoutClosing(html: string): string {
  const at = html.lastIndexOf('<section>');
  return at < 0 ? html : html.slice(0, at);
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function renderServiceRow(lang: Lang, slug: ServiceId | 'index', row: Row): RenderedPage {
  const r = row as unknown as Parameters<typeof renderServiceDetail>[2];
  const { bodyHtml } = slug === 'index' ? renderServicesIndex(lang, r) : renderServiceDetail(lang, slug, r);
  return { path: slug === 'index' ? localizedPath(lang, 'services-index') : localizedPath(lang, 'service-detail', slug), title: h1Of(bodyHtml), html: withoutClosing(bodyHtml) };
}

/** The home page takes its text from the shared home copy, not from the row (seo/handler.ts); every other content page
 *  comes from the row as the website reads it (workers/site/src/seo/supabase.ts, fetchContentPageRaw). */
export function renderContentRow(lang: Lang, row: Row): RenderedPage {
  if (row.slug === 'home') {
    const { bodyHtml } = renderHomepage(lang);
    return { path: localizedPath(lang, 'homepage'), title: h1Of(bodyHtml), html: withoutClosing(bodyHtml) };
  }
  const r = {
    ...row,
    faq: list(row.faq).map((f) => {
      const x = (f ?? {}) as { q?: string; a?: string; question?: string; answer?: string };
      return { question: x.question ?? x.q ?? '', answer: x.answer ?? x.a ?? '' };
    }),
    cross_links: list(row.cross_links),
    internal_links: list(row.internal_links),
    sections: list(row.sections),
  } as unknown as ContentPageRow;
  const slug = r.slug as ContentPageSlug;
  const path = `/${lang}/${localizedContentSlug(lang, slug, r.localized_slug ?? null)}`;
  const { bodyHtml } = renderContentFromRow(lang, r, slug, path);
  return { path, title: h1Of(bodyHtml), html: withoutClosing(bodyHtml) };
}

/** The material pages (overview first) and the service sub-pages, in every language that has them. */
export function staticRoutes(): Array<{ key: string; kind: PageKind; route: ParsedRoute }> {
  const out: Array<{ key: string; kind: PageKind; route: ParsedRoute }> = [];
  for (const lang of LANGUAGES) {
    out.push({ key: `m:index:${lang}`, kind: 'material', route: { lang, type: 'materials-index', pathAfterLang: '' } });
    for (const slug of MATERIAL_SLUGS) out.push({ key: `m:${slug}:${lang}`, kind: 'material', route: { lang, type: 'material-detail', materialSlug: slug, pathAfterLang: '' } });
  }
  for (const lang of serviceSubLanguages()) {
    for (const id of SERVICE_SUB_IDS) out.push({ key: `u:${id}:${lang}`, kind: 'service_sub', route: { lang, type: 'service-sub', subId: id, pathAfterLang: '' } });
  }
  return out;
}

export function renderStatic(route: ParsedRoute): RenderedPage | null {
  const doc = route.type === 'service-sub' ? renderServiceSubRoute(route) : renderMaterialRoute(route);
  return doc && { path: doc.canonicalPath, title: h1Of(doc.bodyHtml), html: withoutClosing(doc.bodyHtml) };
}
