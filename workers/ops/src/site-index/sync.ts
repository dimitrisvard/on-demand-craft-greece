// Brings the index site-v1 in line with the published pages (roadmap WP 3.1). The table site_index_pages says which
// vectors each page has in the index.
//
//   syncBatch(d, at, o)   one part of the work: reads pages from `at` on until the budget is used; answers where to go on
//   sweep(d)              pages that are no longer published: their vectors are deleted, the row stays with sections []
//   dropPages(d, rows)    the vectors of these pages go now (sweep, and a case study that is taken offline)
//   resetPages(d)         before a rebuild: no vector counts as confirmed any more, so the normal comparison writes all
//
// Rules
//   - Every page is read and split each time; `updated_at` is not trusted (data migrations do not always set it). Only
//     the embedding costs money, and only sections that are new or changed are embedded.
//   - A vector id holds the hash of everything the vector depends on (address, title, heading, text, FORMAT), so an
//     unchanged section keeps its id and the work is a difference of two lists. The same text twice on a page is one
//     vector.
//   - `sections` of a row = ids that are in the index for sure; `pending` = ids that may be there. Order per batch: every
//     id that is about to be written or deleted goes into `pending`, then the new vectors, then the deletions, then the
//     final row with an empty `pending`. So wherever a batch stops, the rows name every vector of the index, and the
//     next attempt (also of a later night, with other texts) writes what is missing and deletes what is left over.
//   - One run at a time (workflows/site-index.ts): two that read the same row would overwrite each other's `pending`.
//   - sweep() refuses (SiteIndexGuard) when more than half of a source of over GUARD_MIN pages would go: an empty or
//     broken read must not empty the index.

import { sha256hex } from '../agents/ids';
import { selectAll } from '../content/paged';
import type { Db, Row } from '../db/postgrest';
import type { EmbedPort, EmbedUsage } from '../ports/index';
import { articleKey, keysOf, PAGE_SOURCES, readPages, type PageKind, type PageSource, type SitePage } from './pages';
import type { SiteVectorMeta, SiteVectors } from './vectors';

export const TABLE = 'site_index_pages';
/** Part of every vector id. Raise it when the text that is embedded is built in another way. */
const FORMAT = 1;
/** Texts per embedding call: 50 sections of up to 1,500 characters stay under the 60,000 tokens of the model. */
export const EMBED_BATCH = 50;
/** Pages read at once (an article body is about 30 kB). */
export const READ_PAGES = 50;
export const GUARD_MIN = 20;

export interface SyncDeps {
  db: Db;
  embed: EmbedPort;
  vectors: SiteVectors;
  now(): Date;
  meta: { agent: string; run_id: string; tenant_id: string };
}

export interface Cursor {
  source: PageSource;
  after: string | null;
}

export interface SyncCounts {
  pages: number;
  sections: number;
  /** Pages with at least one section added or removed. */
  changed_pages: number;
  embedded: number;
  removed: number;
  tokens: number;
  cost_usd: number;
}

export const NO_COUNTS: Readonly<SyncCounts> = Object.freeze({ pages: 0, sections: 0, changed_pages: 0, embedded: 0, removed: 0, tokens: 0, cost_usd: 0 });

export function addCounts(a: SyncCounts, b: SyncCounts): SyncCounts {
  const out = { ...a };
  for (const k of Object.keys(b) as Array<keyof SyncCounts>) out[k] += b[k];
  return out;
}

interface IndexRow extends Row {
  id: string;
  kind: PageKind;
  sections: string[];
  pending: string[];
}

interface Wanted {
  id: string;
  text: string;
  metadata: SiteVectorMeta;
}

/** What is embedded: the title and the heading say what a short section is about. */
const embedText = (m: SiteVectorMeta): string => [m.title, m.heading, m.text].filter(Boolean).join('\n');

/** The vectors a page should have, in reading order. */
export async function wantedOf(page: SitePage): Promise<Wanted[]> {
  const prefix = (await sha256hex(page.key)).slice(0, 16);
  const out = new Map<string, Wanted>();
  for (const s of page.sections) {
    const metadata: SiteVectorMeta = { lang: page.lang, page: page.key, kind: page.kind, url: page.path, title: page.title, heading: s.heading, text: s.text };
    const id = `${prefix}-${(await sha256hex(JSON.stringify([FORMAT, page.lang, page.path, page.title, s.heading, s.text]))).slice(0, 24)}`;
    out.set(id, { id, text: embedText(metadata), metadata });
  }
  return [...out.values()];
}

async function embedAll(d: SyncDeps, items: readonly Wanted[]): Promise<EmbedUsage> {
  const usage: EmbedUsage = { input_tokens: 0, cost_usd: 0 };
  for (let i = 0; i < items.length; i += EMBED_BATCH) {
    const part = items.slice(i, i + EMBED_BATCH);
    const r = await d.embed.embed(part.map((x) => x.text), { ...d.meta, step: 'site-index' });
    usage.input_tokens += r.usage.input_tokens;
    usage.cost_usd += r.usage.cost_usd;
    await d.vectors.upsert(part.map((x, j) => ({ id: x.id, values: r.vectors[j], metadata: x.metadata })));
  }
  return usage;
}

const putRows = async (db: Db, rows: readonly Row[]): Promise<void> => {
  await db.insert(TABLE, rows, { onConflict: ['id'], ignoreDuplicates: false });
};

/** Works from `at` on until about `maxEmbed` sections were embedded or `maxPages` pages were read. next null = done. */
export async function syncBatch(d: SyncDeps, at: Cursor, o: { maxEmbed: number; maxPages: number }): Promise<{ counts: SyncCounts; next: Cursor | null }> {
  let counts: SyncCounts = { ...NO_COUNTS };
  let cursor: Cursor | null = at;
  while (cursor && counts.embedded < o.maxEmbed && counts.pages < o.maxPages) {
    const { pages, next } = await readPages(d.db, cursor.source, cursor.after, READ_PAGES);
    const rows = pages.length === 0 ? [] : await d.db.select<IndexRow>(TABLE, { columns: 'id,kind,sections,pending', filters: [['id', 'in', pages.map((p) => p.key)]] });
    const have = new Map(rows.map((r) => [r.id, r]));
    const add: Wanted[] = [];
    const drop: string[] = [];
    const ahead: Row[] = [];
    const write: Row[] = [];
    for (const page of pages) {
      const wanted = await wantedOf(page);
      const known = have.get(page.key);
      const sure = known?.sections ?? [];
      const pending = known?.pending ?? [];
      const ids = new Set(wanted.map((w) => w.id));
      const fresh = wanted.filter((w) => !sure.includes(w.id));
      const gone = [...new Set([...sure, ...pending])].filter((id) => !ids.has(id));
      counts.pages++;
      counts.sections += wanted.length;
      if (fresh.length === 0 && gone.length === 0) continue;
      counts.changed_pages++;
      add.push(...fresh);
      drop.push(...gone);
      const row = { id: page.key, kind: page.kind, language: page.lang, url: page.path, indexed_at: d.now().toISOString() };
      ahead.push({ ...row, sections: sure.filter((id) => ids.has(id)), pending: [...gone, ...fresh.map((w) => w.id)] });
      write.push({ ...row, sections: [...ids], pending: [] });
    }
    if (ahead.length > 0) await putRows(d.db, ahead);
    const usage = await embedAll(d, add);
    if (drop.length > 0) await d.vectors.remove(drop);
    if (write.length > 0) await putRows(d.db, write);
    counts = addCounts(counts, { ...NO_COUNTS, embedded: add.length, removed: drop.length, tokens: usage.input_tokens, cost_usd: usage.cost_usd });
    const source: PageSource | undefined = next === null ? PAGE_SOURCES[PAGE_SOURCES.indexOf(cursor.source) + 1] : cursor.source;
    cursor = source ? { source, after: next } : null;
  }
  return { counts, next: cursor };
}

export class SiteIndexGuard extends Error {
  override name = 'SiteIndexGuard';
}

const SOURCE_OF: Readonly<Record<PageKind, PageSource>> = { article: 'articles', service: 'services', content: 'content', material: 'static', service_sub: 'static' };

/** Every id of the table becomes unconfirmed. The rebuild that follows is the normal comparison, so one that stops in the
 *  middle goes on at the next run. Safe to repeat. */
export async function resetPages(d: SyncDeps): Promise<number> {
  const rows = (await selectAll<IndexRow & { language: string; url: string }>(d.db, TABLE, { columns: 'kind,language,url,sections,pending' })).filter((r) => r.sections.length > 0);
  for (let i = 0; i < rows.length; i += READ_PAGES) {
    await putRows(
      d.db,
      rows.slice(i, i + READ_PAGES).map((r) => ({ id: r.id, kind: r.kind, language: r.language, url: r.url, sections: [], pending: [...new Set([...r.pending, ...r.sections])], indexed_at: d.now().toISOString() })),
    );
  }
  return rows.length;
}

/** The vectors of these pages leave the index; stopped in the middle, the rows still name them. The number of vectors. */
export async function dropPages(d: Pick<SyncDeps, 'db' | 'vectors' | 'now'>, rows: ReadonlyArray<Pick<IndexRow, 'id' | 'sections' | 'pending'>>): Promise<number> {
  let removed = 0;
  for (const r of rows) {
    const ids = [...new Set([...r.sections, ...r.pending])];
    const put = (pending: string[]) => d.db.update(TABLE, { sections: [], pending, url: '', indexed_at: d.now().toISOString() }, { filters: [['id', 'eq', r.id]] });
    await put(ids);
    await d.vectors.remove(ids);
    await put([]);
    removed += ids.length;
  }
  return removed;
}

/** The rows of these articles that still have vectors in the index. */
export async function indexedArticles(db: Db, articleIds: readonly string[]): Promise<Array<IndexRow>> {
  const out: IndexRow[] = [];
  for (let i = 0; i < articleIds.length; i += READ_PAGES) {
    out.push(...(await db.select<IndexRow>(TABLE, { columns: 'id,kind,sections,pending', filters: [['id', 'in', articleIds.slice(i, i + READ_PAGES).map((id) => articleKey({ id }))]] })));
  }
  return out.filter((r) => r.sections.length + r.pending.length > 0);
}

/** Removes what is no longer published. */
export async function sweep(d: SyncDeps): Promise<{ gone_pages: number; removed: number }> {
  const rows = (await selectAll<IndexRow>(d.db, TABLE, { columns: 'kind,sections,pending' })).filter((r) => r.sections.length + r.pending.length > 0);
  let gonePages = 0;
  let removed = 0;
  for (const source of PAGE_SOURCES) {
    const mine = rows.filter((r) => SOURCE_OF[r.kind] === source);
    const live = new Set(await keysOf(d.db, source));
    const gone = mine.filter((r) => !live.has(r.id));
    if (mine.length > GUARD_MIN && gone.length * 2 > mine.length) throw new SiteIndexGuard();
    removed += await dropPages(d, gone);
    gonePages += gone.length;
  }
  return { gone_pages: gonePages, removed };
}
