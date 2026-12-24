// Search in the index of the website (roadmap WP 3.1), for the assistants that answer from the published pages.
//
//   searchSite(d, q)   the sections that fit a question best, most useful group first:
//                      1. the page the visitor is on (q.page: its path or its page key)
//                      2. the other pages in the visitor's language
//                      3. English pages, only when 1 and 2 did not fill `topK`
//
// Rules
//   - Inside a group the order is the score. A German section with a lower score stays before an English one: the
//     visitor can read and check it.
//   - minScore drops weak hits before the groups are counted. Without it the page language nearly always fills topK, so
//     a caller that wants the English fallback sets it.
//   - One embedding per call; its cost is in `usage` and belongs on the caller's run.
//   - The texts are published page texts. A caller still passes them to a model in a delimited data block.

import type { Db, Row } from '../db/postgrest';
import type { EmbedPort, EmbedUsage, LlmMeta } from '../ports/index';
import { TABLE } from './sync';
import type { SiteHit, SiteVectors } from './vectors';

export interface SiteQuery {
  question: string;
  lang: string;
  /** Path of the page the visitor is on ('/de/blog/...', as in the address bar) or a page key. */
  page?: string;
  topK?: number;
  minScore?: number;
}

/** The page key of a path; null = not in the index. */
export async function pageKeyOf(db: Db, path: string): Promise<string | null> {
  let plain = path;
  try {
    plain = decodeURI(path);
  } catch {
    // keep the path as it came
  }
  const url = plain.replace(/[?#].*$/, '').replace(/(.)\/+$/, '$1');
  return (await db.select<Row & { id: string }>(TABLE, { columns: 'id', filters: [['url', 'eq', url]], limit: 1 }))[0]?.id ?? null;
}

export async function searchSite(d: { db: Db; embed: EmbedPort; vectors: SiteVectors }, q: SiteQuery, meta: LlmMeta): Promise<{ hits: SiteHit[]; usage: EmbedUsage }> {
  const topK = q.topK ?? 8;
  const page = q.page === undefined ? null : q.page.startsWith('/') ? await pageKeyOf(d.db, q.page) : q.page;
  const { vectors, usage } = await d.embed.embed([q.question], meta);
  const find = async (filter: { lang?: string; page?: string }): Promise<SiteHit[]> =>
    (await d.vectors.query(vectors[0], { topK, filter })).filter((h) => h.score >= (q.minScore ?? -1));
  const [here, own] = await Promise.all([page ? find({ page }) : [], find({ lang: q.lang })]);
  const hits = new Map<string, SiteHit>();
  // Half of the places at most go to the current page, so the rest of the site is always heard.
  for (const h of here.slice(0, Math.ceil(topK / 2))) hits.set(h.id, h);
  for (const h of own) if (hits.size < topK) hits.set(h.id, h);
  if (hits.size < topK && q.lang !== 'en') for (const h of await find({ lang: 'en' })) if (hits.size < topK) hits.set(h.id, h);
  return { hits: [...hits.values()], usage };
}
