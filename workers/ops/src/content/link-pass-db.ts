// The link pass over stored articles (SEO work order 2026-12-15, Phases 2.1 and 2.3), replacing fix-links.ts.
//
//   loadLinkData(db)                     every article's translation_id, language, slug and status, and the outbound
//                                        link pool: the LinkContext and ArticleIndex of the pass (one paged read)
//   linkPassForLanguage(db, lang, data, o)  pages of PAGE rows of one language by id; a row whose body changes is
//                                        written: first its previous content to article_revisions (change set o.changeSet,
//                                        once per row), then the new content, guarded by the updated_at it was read with
//   linkPassForGroup(db, translationId, data, o)  the same for every article of one translation group (the dashboard
//                                        "Fix Links" button and the save path)
//
// Rules
//   - Rows are changed only by linkPass() of workers/shared/src/content/link-pass.ts: references, computed addresses,
//     spacing. Tables and tag order never change (the spacing function only edits whitespace in text).
//   - o.write false counts what would change and writes nothing (dry run).
//   - A row changed by someone else between read and write is left alone (the guarded update matches no row) and
//     counted as skipped; the next pass picks it up.

import { articleIndexFromRows, contextFromRows, type ArticleIndex, type LinkContext, type PoolEntry } from '../../../shared/src/content/links';
import { linkPass } from '../../../shared/src/content/link-pass';
import type { Db, Filter } from '../db/postgrest';
import { forEachPage, selectAll } from './paged';

export const LINK_PASS_PAGE = 100;
/** Samples kept in a report (step results must stay small). */
const SAMPLES = 20;

export interface LinkData {
  ctx: LinkContext;
  index: ArticleIndex;
}

interface IndexRow extends Record<string, unknown> {
  id: string;
  translation_id: string | null;
  language: string;
  slug: string;
  status: string | null;
}

interface PoolRow extends Record<string, unknown> {
  id: string;
  url: string;
  url_by_lang: Record<string, string> | string | null;
  lang: string | null;
  status: PoolEntry['status'];
  publisher?: string | null;
  title?: string | null;
}

function urlByLang(v: PoolRow['url_by_lang']): Record<string, string> {
  if (!v) return {};
  if (typeof v === 'string') {
    try {
      const o = JSON.parse(v) as unknown;
      return o && typeof o === 'object' ? (o as Record<string, string>) : {};
    } catch {
      return {};
    }
  }
  return v;
}

/** The context of a pass: every article (any status, for the index; published ones resolve) and the pool. */
export async function loadLinkData(db: Db): Promise<LinkData> {
  const [rows, pool] = await Promise.all([
    selectAll<IndexRow>(db, 'articles', { columns: 'id,translation_id,language,slug,status' }),
    selectAll<PoolRow>(db, 'outbound_link_pool', { columns: 'id,url,url_by_lang,lang,status,publisher,title' }),
  ]);
  const entries: PoolEntry[] = pool.map((p) => ({ id: p.id, url: p.url, urlByLang: urlByLang(p.url_by_lang), lang: p.lang ?? 'en', status: p.status, ...(p.publisher ? { publisher: p.publisher } : {}), ...(p.title ? { title: p.title } : {}) }));
  return { ctx: contextFromRows(rows, entries), index: articleIndexFromRows(rows) };
}

export interface LinkPassReport {
  scanned: number;
  changed: number;
  written: number;
  skipped: number;
  converted: number;
  unmapped: number;
  unresolved: number;
  external: number;
  samples: { unmapped: string[]; external: string[] };
}

export function emptyReport(): LinkPassReport {
  return { scanned: 0, changed: 0, written: 0, skipped: 0, converted: 0, unmapped: 0, unresolved: 0, external: 0, samples: { unmapped: [], external: [] } };
}

export function addReports(a: LinkPassReport, b: LinkPassReport): LinkPassReport {
  return {
    scanned: a.scanned + b.scanned,
    changed: a.changed + b.changed,
    written: a.written + b.written,
    skipped: a.skipped + b.skipped,
    converted: a.converted + b.converted,
    unmapped: a.unmapped + b.unmapped,
    unresolved: a.unresolved + b.unresolved,
    external: a.external + b.external,
    samples: {
      unmapped: [...a.samples.unmapped, ...b.samples.unmapped].slice(0, SAMPLES),
      external: [...a.samples.external, ...b.samples.external].slice(0, SAMPLES),
    },
  };
}

interface BodyRow extends Record<string, unknown> {
  id: string;
  language: string;
  slug: string;
  content: string | null;
  updated_at: string | null;
}

export interface PassOptions {
  write: boolean;
  /** article_revisions.change_set of this pass (one saved previous value per row and change set). */
  changeSet: string;
  pageSize?: number;
}

async function passRows(db: Db, rows: readonly BodyRow[], data: LinkData, o: PassOptions, report: LinkPassReport): Promise<void> {
  for (const row of rows) {
    report.scanned++;
    const before = row.content ?? '';
    if (!before) continue;
    const r = linkPass(before, row.language, data.ctx, data.index);
    report.converted += r.converted;
    report.unmapped += r.unmapped.length;
    report.unresolved += r.unresolved.length;
    report.external += r.external.length;
    for (const u of r.unmapped) if (report.samples.unmapped.length < SAMPLES) report.samples.unmapped.push(`${row.language}/${row.slug} ${u}`);
    for (const u of r.external) if (report.samples.external.length < SAMPLES) report.samples.external.push(`${row.language}/${row.slug} ${u}`);
    if (!r.changed) continue;
    report.changed++;
    if (!o.write) continue;
    await db.insert('article_revisions', { article_id: row.id, language: row.language, field: 'content', old_value: before, change_set: o.changeSet }, { onConflict: ['article_id', 'field', 'change_set'], ignoreDuplicates: true });
    // Guarded by the updated_at the row was read with (a row without one, as in older fixtures, is matched by id).
    const byId: Filter = ['id', 'eq', row.id];
    const filters: readonly [Filter, ...Filter[]] = typeof row.updated_at === 'string' && row.updated_at ? [byId, ['updated_at', 'eq', row.updated_at]] : [byId];
    const done = await db.update('articles', { content: r.html }, { filters, returning: 'id' });
    if (done.length === 1) report.written++;
    else report.skipped++;
  }
}

/** One language, pages of LINK_PASS_PAGE rows by id. */
export async function linkPassForLanguage(db: Db, lang: string, data: LinkData, o: PassOptions): Promise<LinkPassReport> {
  const report = emptyReport();
  await forEachPage<BodyRow>(db, 'articles', { columns: 'id,language,slug,content,updated_at', filters: [['language', 'eq', lang]], pageSize: o.pageSize ?? LINK_PASS_PAGE }, (rows) =>
    passRows(db, rows, data, o, report));
  return report;
}

/** Every article of one translation group (English included). */
export async function linkPassForGroup(db: Db, translationId: string, data: LinkData, o: PassOptions): Promise<LinkPassReport> {
  const report = emptyReport();
  const rows = await db.select<BodyRow>('articles', { columns: 'id,language,slug,content,updated_at', filters: [['translation_id', 'eq', translationId]] });
  await passRows(db, rows, data, o, report);
  return report;
}
