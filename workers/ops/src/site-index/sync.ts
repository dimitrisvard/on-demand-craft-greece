// Brings the index site-v1 in line with the published pages (roadmap WP 3.1). The table site_index_pages says which
// vectors each page has in the index.
//
//   syncBatch(d, at, o)   one part of the work: reads pages from `at` on until the budget is used; answers where to go on
//   sweep(d)              pages that are no longer published: their vectors are deleted, the row stays with sections []
//
// Rules
//   - Every page is read and split each time; `updated_at` is not trusted (data migrations do not always set it). Only
//     the embedding costs money, and only sections that are new or changed are embedded.
//   - A vector id holds the hash of everything the vector depends on (address, title, heading, text, FORMAT), so an
//     unchanged section keeps its id and the work is a difference of two lists. The same text twice on a page is one
//     vector.
//   - Order per batch: new vectors, deletion of the vectors that are no longer wanted, then the row. A batch that stops in
//     between is repeated whole and ends the same (writing or deleting a vector twice is harmless).
//   - sweep() refuses (SiteIndexGuard) when more than half of a source of over GUARD_MIN pages would go: an empty or
//     broken read must not empty the index.

import { sha256hex } from '../agents/ids';
import { selectAll } from '../content/paged';
import type { Db, Row } from '../db/postgrest';
import type { EmbedPort, EmbedUsage } from '../ports/index';
import { keysOf, PAGE_SOURCES, readPages, type PageKind, type PageSource, type SitePage } from './pages';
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

/** Works from `at` on until about `maxEmbed` sections were embedded or `maxPages` pages were read. next null = done. */
export async function syncBatch(d: SyncDeps, at: Cursor, o: { maxEmbed: number; maxPages: number; rebuild?: boolean }): Promise<{ counts: SyncCounts; next: Cursor | null }> {
  let counts: SyncCounts = { ...NO_COUNTS };
  let cursor: Cursor | null = at;
  while (cursor && counts.embedded < o.maxEmbed && counts.pages < o.maxPages) {
    const { pages, next } = await readPages(d.db, cursor.source, cursor.after, READ_PAGES);
    const rows = pages.length === 0 ? [] : await d.db.select<IndexRow>(TABLE, { columns: 'id,kind,sections', filters: [['id', 'in', pages.map((p) => p.key)]] });
    const have = new Map(rows.map((r) => [r.id, r.sections]));
    const add: Wanted[] = [];
    const drop: string[] = [];
    const write: Row[] = [];
    for (const page of pages) {
      const wanted = await wantedOf(page);
      const before = have.get(page.key) ?? [];
      const ids = new Set(wanted.map((w) => w.id));
      const fresh = o.rebuild ? wanted : wanted.filter((w) => !before.includes(w.id));
      const gone = before.filter((id) => !ids.has(id));
      counts.pages++;
      counts.sections += wanted.length;
      if (fresh.length === 0 && gone.length === 0) continue;
      counts.changed_pages++;
      add.push(...fresh);
      drop.push(...gone);
      write.push({ id: page.key, kind: page.kind, language: page.lang, url: page.path, sections: [...ids], indexed_at: d.now().toISOString() });
    }
    const usage = await embedAll(d, add);
    if (drop.length > 0) await d.vectors.remove(drop);
    if (write.length > 0) await d.db.insert(TABLE, write, { onConflict: ['id'], ignoreDuplicates: false });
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

/** Removes what is no longer published. */
export async function sweep(d: SyncDeps): Promise<{ gone_pages: number; removed: number }> {
  const rows = (await selectAll<IndexRow>(d.db, TABLE, { columns: 'kind,sections' })).filter((r) => r.sections.length > 0);
  let gonePages = 0;
  let removed = 0;
  for (const source of PAGE_SOURCES) {
    const mine = rows.filter((r) => SOURCE_OF[r.kind] === source);
    const live = new Set(await keysOf(d.db, source));
    const gone = mine.filter((r) => !live.has(r.id));
    if (mine.length > GUARD_MIN && gone.length * 2 > mine.length) throw new SiteIndexGuard();
    for (const r of gone) {
      await d.vectors.remove(r.sections);
      await d.db.update(TABLE, { sections: [], url: '', indexed_at: d.now().toISOString() }, { filters: [['id', 'eq', r.id]] });
      removed += r.sections.length;
    }
    gonePages += gone.length;
  }
  return { gone_pages: gonePages, removed };
}
