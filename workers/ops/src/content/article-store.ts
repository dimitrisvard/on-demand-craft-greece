// Saving fields of an existing article: the one path of the dashboard editor (save-article) and of approved proposals
// (search-console/article-edit.ts).
//
// Order: a body that would lose a table is refused; the link pass and the outbound-link rules; the old body to
// article_revisions; the update; when the address, status or language changed, the links of that language.
// Nothing is written when a step refuses.

import { DbError, type Db, type Filter } from '../db/postgrest';
import { prepareArticleBody, tablesRemoved, type PreparedBody, type TableCounts } from './article-save';
import { linkPassForLanguage, loadLinkData } from './link-pass-db';

export interface StoredArticle extends Record<string, unknown> {
  id: string;
  language: string;
  slug: string;
  status: string | null;
  content: string | null;
  updated_at: string | null;
}

export interface SaveOptions {
  /** article_revisions.change_set of the old body. */
  changeSet: string;
  /** change_set of the link pass after a move (default: changeSet). */
  relinkChangeSet?: () => string;
  /** The person says the tables were edited on purpose. */
  tablesEdited?: boolean;
  /** Refuse when somebody saved the article after `row` was read. */
  unchangedSince?: boolean;
}

export type SaveResult =
  | { ok: true; content: unknown; language: string; converted: number; unresolved: number; relinked: number }
  | { ok: false; code: 'tables_removed'; removed: TableCounts }
  | { ok: false; code: 'outbound_links'; problems: PreparedBody['errors'] }
  | { ok: false; code: 'slug_conflict' | 'changed_meanwhile' };

export async function saveArticleFields(db: Db, row: StoredArticle, fields: Readonly<Record<string, unknown>>, o: SaveOptions): Promise<SaveResult> {
  const patch = { ...fields };
  const language = typeof patch.language === 'string' && patch.language ? patch.language : row.language;
  let converted = 0;
  let unresolved = 0;
  if (typeof patch.content === 'string') {
    const removed = tablesRemoved(row.content ?? '', patch.content);
    if (removed && !o.tablesEdited) return { ok: false, code: 'tables_removed', removed };
    const prepared = prepareArticleBody(patch.content, language, await loadLinkData(db));
    if (prepared.errors.length > 0) return { ok: false, code: 'outbound_links', problems: prepared.errors };
    patch.content = prepared.html;
    converted = prepared.converted;
    unresolved = prepared.unresolved;
    if (prepared.html !== (row.content ?? '')) {
      await db.insert('article_revisions', { article_id: row.id, language: row.language, field: 'content', old_value: row.content ?? '', change_set: o.changeSet }, { onConflict: ['article_id', 'field', 'change_set'], ignoreDuplicates: true });
    }
  }
  const filters: [Filter, ...Filter[]] = [['id', 'eq', row.id]];
  if (o.unchangedSince && row.updated_at) filters.push(['updated_at', 'eq', row.updated_at]);
  try {
    const written = await db.update('articles', patch, { filters, ...(o.unchangedSince ? { returning: 'id' } : {}) });
    if (o.unchangedSince && written.length === 0) return { ok: false, code: 'changed_meanwhile' };
  } catch (e) {
    if (e instanceof DbError && e.code === '23505') return { ok: false, code: 'slug_conflict' };
    throw e;
  }
  // A new address or a newly published article: the other articles of that language link to it by reference;
  // recompile them now rather than at the nightly pass.
  let relinked = 0;
  const moved = (patch.slug !== undefined && patch.slug !== row.slug) || (patch.status !== undefined && patch.status !== row.status) || language !== row.language;
  if (moved) relinked = (await linkPassForLanguage(db, language, await loadLinkData(db), { write: true, changeSet: (o.relinkChangeSet ?? (() => o.changeSet))() })).written;
  return { ok: true, content: patch.content ?? row.content, language, converted, unresolved, relinked };
}
