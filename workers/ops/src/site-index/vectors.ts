// The Vectorize index site-v1 (binding SITE_INDEX): one vector per section of a published page (roadmap WP 3.1).
//
//   makeSiteVectors(env)   production: the binding; generated test configs (AGENT_STUBS with 'vector'): a JSON object in
//                          the local bucket, or memory without a bucket
//   MemorySiteVectors      the same behaviour in memory, for tests of everything that searches the site
//
// Rules
//   - Metadata indexes exist for lang, page and kind only (scripts/site-index-setup.mjs): a filter on another field
//     finds nothing in production.
//   - A write is visible to a search a few seconds later (Vectorize works asynchronously).
//   - Without the binding every call throws config_missing; nothing else of the Worker depends on it.

import { need } from '../agents/config';
import type { OpsEnv } from '../env';
import { MemoryVectorIndex, R2PersistedVectors } from '../ports/embed-vector';
import { parseStubTokens } from '../ports/index';
import type { PageKind } from './pages';

export interface SiteVectorMeta {
  lang: string;
  /** Page key (src/site-index/pages.ts). */
  page: string;
  kind: PageKind;
  /** Path of the page, e.g. /de/blog/... */
  url: string;
  title: string;
  /** H2 of the section; '' = the text before the first one. */
  heading: string;
  text: string;
}

export type SiteFilter = Partial<Pick<SiteVectorMeta, 'lang' | 'page' | 'kind'>>;

export interface SiteHit extends SiteVectorMeta {
  id: string;
  score: number;
}

export interface SiteVectors {
  upsert(items: Array<{ id: string; values: number[]; metadata: SiteVectorMeta }>): Promise<void>;
  remove(ids: readonly string[]): Promise<void>;
  query(values: number[], o: { topK: number; filter?: SiteFilter }): Promise<SiteHit[]>;
  /** Vectors in the index now. */
  count(): Promise<number>;
}

/** Vectorize answers at most this many matches with metadata. */
export const MAX_TOP_K = 50;
/** Vectorize takes up to 1,000 vectors per write from a Worker. */
const WRITE_CHUNK = 500;
/** Vectorize refuses more ids per deletion (error 40007 "max id count is 100"; not in its documentation). */
const DELETE_CHUNK = 100;

class VectorizeSiteVectors implements SiteVectors {
  constructor(private readonly env: OpsEnv) {}

  private get index(): Vectorize {
    need(this.env, 'SITE_INDEX');
    return this.env.SITE_INDEX as Vectorize;
  }

  async upsert(items: Array<{ id: string; values: number[]; metadata: SiteVectorMeta }>): Promise<void> {
    for (let i = 0; i < items.length; i += WRITE_CHUNK) {
      await this.index.upsert(items.slice(i, i + WRITE_CHUNK).map((v) => ({ id: v.id, values: v.values, metadata: { ...v.metadata } })));
    }
  }

  async remove(ids: readonly string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += DELETE_CHUNK) await this.index.deleteByIds(ids.slice(i, i + DELETE_CHUNK));
  }

  async query(values: number[], o: { topK: number; filter?: SiteFilter }): Promise<SiteHit[]> {
    const r = await this.index.query(values, { topK: Math.min(o.topK, MAX_TOP_K), returnMetadata: 'all', ...(o.filter ? { filter: { ...o.filter } } : {}) });
    return r.matches.map((m) => ({ ...(m.metadata as unknown as SiteVectorMeta), id: m.id, score: m.score }));
  }

  async count(): Promise<number> {
    return (await this.index.describe()).vectorCount;
  }
}

const NS = 'site-v1';

export class MemorySiteVectors implements SiteVectors {
  constructor(private readonly store: MemoryVectorIndex<SiteVectorMeta> | R2PersistedVectors<SiteVectorMeta> = new MemoryVectorIndex<SiteVectorMeta>()) {}

  upsert(items: Array<{ id: string; values: number[]; metadata: SiteVectorMeta }>): Promise<void> {
    return this.store.upsert(NS, items);
  }

  remove(ids: readonly string[]): Promise<void> {
    return this.store.remove(NS, ids);
  }

  async query(values: number[], o: { topK: number; filter?: SiteFilter }): Promise<SiteHit[]> {
    const hits = await this.store.query(NS, values, { topK: Math.min(o.topK, MAX_TOP_K), ...(o.filter ? { filter: { ...o.filter } } : {}) });
    return hits.map((h) => ({ ...h.metadata, id: h.id, score: h.score }));
  }

  async count(): Promise<number> {
    const index = this.store instanceof MemoryVectorIndex ? this.store : await this.store.load(NS);
    return index.namespaces.get(NS)?.size ?? 0;
  }
}

export function makeSiteVectors(env: OpsEnv): SiteVectors {
  if (!parseStubTokens(env).has('vector')) return new VectorizeSiteVectors(env);
  return new MemorySiteVectors(env.PRIVATE_FILES ? new R2PersistedVectors<SiteVectorMeta>(env.PRIVATE_FILES) : undefined);
}
