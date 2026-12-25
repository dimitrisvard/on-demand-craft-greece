// The pages of the search index (roadmap WP 3.1): what each source holds and how it becomes text.
//
//   articles   published rows of `articles`, all languages (the stored body)
//   services   published rows of `service_pages` ('index' = the services overview)
//   content    published rows of `content_pages`
//   static     the material pages with their overview and the service sub-pages, in the languages that have them
//              (their words are files of the repository, not rows)
//
// Rules
//   - Services, content and static pages go through the renderers of the website Worker, so the index holds what a
//     visitor reads: the filters that remove unconfirmed claims from a row (middleware/labels/claimFilter.ts) apply
//     here as well. Raw rows are never indexed.
//   - The renderers and their texts are large; they are loaded by the first call (dynamic import), so a request or a
//     cron tick that has nothing to do with the index does not pay for them.
//   - Page keys are stable: 'a:<article id>', 's:<slug>:<language>', 'c:<slug>:<language>', 'm:<slug>:<language>',
//     'u:<sub-page id>:<language>'.
//   - `path` is the address without the origin, as the browser shows it (not percent-encoded).

import { LANGUAGES, SERVICE_IDS, type Lang, type ParsedRoute, type ServiceId } from '../../../../middleware/types';
import { localizedPath } from '../../../../middleware/slugs';
import { selectAll } from '../content/paged';
import type { Db, Filter, Row } from '../db/postgrest';
import { sectionsOf, type Section } from './sections';

export type PageKind = 'article' | 'service' | 'content' | 'material' | 'service_sub';
export type PageSource = 'articles' | 'services' | 'content' | 'static';
export const PAGE_SOURCES: readonly PageSource[] = Object.freeze(['articles', 'services', 'content', 'static'] as const);

export interface SitePage {
  key: string;
  kind: PageKind;
  lang: Lang;
  path: string;
  title: string;
  sections: Section[];
}

const TABLES = { articles: 'articles', services: 'service_pages', content: 'content_pages' } as const;
const PUBLISHED: readonly Filter[] = [['status', 'eq', 'published']];
const isLang = (l: unknown): l is Lang => (LANGUAGES as readonly unknown[]).includes(l);

const renderers = () => import('./render');

export const articleKey = (r: Row): string => `a:${String(r.id)}`;
const rowKey = (prefix: 's' | 'c', r: Row): string => `${prefix}:${String(r.slug)}:${String(r.language)}`;

/** The static pages in a fixed order. */
async function staticRoutes(): Promise<Array<{ key: string; kind: PageKind; route: ParsedRoute }>> {
  return (await renderers()).staticRoutes();
}

/** Keys of every page the source holds now. */
export async function keysOf(db: Db, source: PageSource): Promise<string[]> {
  if (source === 'static') return (await staticRoutes()).map((r) => r.key);
  const rows = (await selectAll<Row & { id: string }>(db, TABLES[source], { columns: source === 'articles' ? 'language' : 'slug,language', filters: PUBLISHED })).filter((r) => isLang(r.language));
  return rows.map((r) => (source === 'articles' ? articleKey(r) : rowKey(source === 'services' ? 's' : 'c', r)));
}

/** Up to `limit` pages of a source after `cursor` (null = from the start); next null = the source is done. */
export async function readPages(db: Db, source: PageSource, cursor: string | null, limit: number): Promise<{ pages: SitePage[]; next: string | null }> {
  if (source === 'static') {
    const { renderStatic } = await renderers();
    const from = Number(cursor ?? 0);
    const routes = await staticRoutes();
    const pages = routes.slice(from, from + limit).flatMap((r) => {
      const doc = renderStatic(r.route);
      return doc ? [{ key: r.key, kind: r.kind, lang: r.route.lang, path: doc.path, title: doc.title, sections: sectionsOf(doc.html) }] : [];
    });
    return { pages, next: from + limit < routes.length ? String(from + limit) : null };
  }
  const rows = await db.select<Row>(TABLES[source], {
    columns: source === 'articles' ? 'id,language,slug,title,content' : '*',
    filters: [...PUBLISHED, ...(cursor === null ? [] : [['id', 'gte', cursor] as Filter])],
    order: [{ column: 'id', ascending: true }],
    limit: limit + 1, // the page starts with the row the last one ended with
  });
  const next = rows.length <= limit ? null : String(rows[rows.length - 1].id);
  const usable = rows.filter((r) => isLang(r.language) && String(r.id) !== cursor);
  if (source === 'articles') {
    return {
      next,
      pages: usable.map((r) => ({
        key: articleKey(r),
        kind: 'article',
        lang: r.language as Lang,
        path: localizedPath(r.language as Lang, 'blog-article', String(r.slug)),
        title: String(r.title ?? '').trim(),
        sections: sectionsOf(String(r.content ?? '')),
      })),
    };
  }
  const { renderContentRow, renderServiceRow } = await renderers();
  const pages: SitePage[] = [];
  for (const r of usable) {
    const slug = String(r.slug);
    if (source === 'services' && slug !== 'index' && !(SERVICE_IDS as readonly string[]).includes(slug)) continue;
    const lang = r.language as Lang;
    const doc = source === 'services' ? renderServiceRow(lang, slug as ServiceId | 'index', r) : renderContentRow(lang, r);
    pages.push({ key: rowKey(source === 'services' ? 's' : 'c', r), kind: source === 'services' ? 'service' : 'content', lang, path: doc.path, title: doc.title, sections: sectionsOf(doc.html) });
  }
  return { pages, next };
}
