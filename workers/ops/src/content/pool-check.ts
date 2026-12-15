// The weekly check of the outbound link pool (SEO work order 2026-12-15, Phase 2.4 item 4). Run by the nightly
// content-links workflow on Mondays (UTC).
//
//   isoIdOf(url)                    the ISO Open Data id of an https://www.iso.org/standard/<id>.html entry, or null
//   scanIsoOpenData(body, ids)      streams the ISO deliverables file (JSON lines, ~80 MB) and returns the records of
//                                   the ids asked for: stage, reference, replacedBy
//   isoVerdict(record)              published / withdrawn (stage 95.99) / not published / not found
//   httpVerdict(status, host)       ok / blocked (a publisher that refuses scripts) / missing (404, 410) / error
//   checkPool(db, o)                one chunk of entries: the request or the ISO record, then the row update
//
// Rules
//   - Nothing is deleted. Two consecutive 404 or 410 make an entry 'dead' (compileLinks then prints its anchors as
//     plain text); a 200 later makes it 'active' again.
//   - iso.org, eur-lex.europa.eu, thefabricator.com and iec.ch refuse scripts (403/202/429): 'blocked_check', listed
//     in the report for a browser check, the link kept.
//   - ISO catalogue pages are checked against ISO Open Data, not by request: a withdrawn standard keeps its link,
//     replacement_id is set to the pool entry of its successor when the pool has one, and the report lists the
//     articles that cite it.
//   - A 200 whose page title no longer shares a word with the entry title is reported (title_changed), not changed.

import type { Db } from '../db/postgrest';
import { selectAll } from './paged';

export const ISO_OPEN_DATA_URL = 'https://isopublicstorageprod.blob.core.windows.net/opendata/_latest/iso_deliverables_metadata/json/iso_deliverables_metadata.jsonl';
export const BLOCKING_HOSTS = ['iso.org', 'eur-lex.europa.eu', 'thefabricator.com', 'iec.ch'];
export const POOL_CHECK_CHUNK = 40;
const WITHDRAWN_STAGE = 9599;
const PUBLISHED_MIN = 6060;
const TIMEOUT_MS = 15_000;

export interface PoolCheckRow extends Record<string, unknown> {
  id: string;
  url: string;
  title: string;
  status: 'active' | 'blocked_check' | 'dead' | 'disabled';
  fail_count: number | null;
}

export interface IsoRecord {
  id: number;
  reference: string;
  currentStage: number | null;
  replacedBy: number[] | null;
}

export function isoIdOf(url: string): number | null {
  const m = /^https?:\/\/(?:www\.)?iso\.org\/(?:[a-z]{2}\/)?standard\/(\d+)\.html/i.exec(url);
  return m ? Number(m[1]) : null;
}

/** The records of `ids` in the ISO deliverables file; lines of other ids are skipped by a prefix test, unparsed. */
export async function scanIsoOpenData(body: ReadableStream<Uint8Array>, ids: ReadonlySet<number>): Promise<Map<number, IsoRecord>> {
  const found = new Map<number, IsoRecord>();
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  const line = (l: string) => {
    const m = /^\{"id":(\d+),/.exec(l);
    if (!m || !ids.has(Number(m[1]))) return;
    try {
      const o = JSON.parse(l) as Partial<IsoRecord>;
      found.set(Number(m[1]), { id: Number(m[1]), reference: String(o.reference ?? ''), currentStage: typeof o.currentStage === 'number' ? o.currentStage : null, replacedBy: Array.isArray(o.replacedBy) ? o.replacedBy.map(Number) : null });
    } catch {
      /* a malformed line is treated as not found */
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    rest += value;
    let nl = rest.indexOf('\n');
    let start = 0;
    while (nl !== -1) {
      line(rest.slice(start, nl));
      start = nl + 1;
      nl = rest.indexOf('\n', start);
    }
    rest = rest.slice(start);
    if (found.size === ids.size) {
      await reader.cancel();
      return found;
    }
  }
  if (rest) line(rest);
  return found;
}

export type IsoVerdict = 'published' | 'withdrawn' | 'not_published' | 'not_found';

export function isoVerdict(r: IsoRecord | undefined): IsoVerdict {
  if (!r || r.currentStage === null) return 'not_found';
  if (r.currentStage === WITHDRAWN_STAGE) return 'withdrawn';
  return r.currentStage >= PUBLISHED_MIN ? 'published' : 'not_published';
}

export type HttpVerdict = 'ok' | 'blocked' | 'missing' | 'error';

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function httpVerdict(status: number, host: string): HttpVerdict {
  if (status >= 200 && status < 300 && status !== 202) return 'ok';
  if (status === 404 || status === 410) return 'missing';
  if ((status === 403 || status === 202 || status === 429) && BLOCKING_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return 'blocked';
  return 'error';
}

/** The <title> of an HTML page (first 64 KB), entities left as they are. */
export function pageTitle(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html.slice(0, 65_536));
  return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, 300) : '';
}

const words = (s: string): Set<string> => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));

export function titleMatches(entryTitle: string, seen: string): boolean {
  if (!seen) return true;
  const a = words(entryTitle);
  for (const w of words(seen)) if (a.has(w)) return true;
  return a.size === 0;
}

export interface PoolCheckReport {
  checked: number;
  ok: number;
  blocked: string[];
  missing: string[];
  dead: string[];
  revived: string[];
  errors: string[];
  title_changed: string[];
  iso_withdrawn: Array<{ id: string; replacement_id: string | null; articles: string[] }>;
  iso_not_found: string[];
}

export function emptyPoolReport(): PoolCheckReport {
  return { checked: 0, ok: 0, blocked: [], missing: [], dead: [], revived: [], errors: [], title_changed: [], iso_withdrawn: [], iso_not_found: [] };
}

export function addPoolReports(a: PoolCheckReport, b: PoolCheckReport): PoolCheckReport {
  return {
    checked: a.checked + b.checked,
    ok: a.ok + b.ok,
    blocked: [...a.blocked, ...b.blocked],
    missing: [...a.missing, ...b.missing],
    dead: [...a.dead, ...b.dead],
    revived: [...a.revived, ...b.revived],
    errors: [...a.errors, ...b.errors],
    title_changed: [...a.title_changed, ...b.title_changed],
    iso_withdrawn: [...a.iso_withdrawn, ...b.iso_withdrawn],
    iso_not_found: [...a.iso_not_found, ...b.iso_not_found],
  };
}

export interface PoolCheckOptions {
  fetch: typeof fetch;
  now: string;
  write: boolean;
}

/** Entries the check covers (everything but 'disabled'), ordered by id; ISO catalogue pages and the rest apart. */
export async function poolCheckTargets(db: Db): Promise<{ iso: PoolCheckRow[]; web: PoolCheckRow[] }> {
  const rows = await selectAll<PoolCheckRow>(db, 'outbound_link_pool', { columns: 'id,url,title,status,fail_count' });
  const live = rows.filter((r) => r.status !== 'disabled').sort((a, b) => a.id.localeCompare(b.id));
  return { iso: live.filter((r) => isoIdOf(r.url) !== null), web: live.filter((r) => isoIdOf(r.url) === null) };
}

async function articlesCiting(db: Db, poolId: string): Promise<string[]> {
  const rows = await db.select<{ translation_id: string }>('article_outbound_links', { columns: 'translation_id', filters: [['pool_id', 'eq', poolId]] });
  return rows.map((r) => r.translation_id);
}

/** The ISO entries against ISO Open Data (one download for all of them). */
export async function checkIsoEntries(db: Db, rows: readonly PoolCheckRow[], o: PoolCheckOptions): Promise<PoolCheckReport> {
  const report = emptyPoolReport();
  if (rows.length === 0) return report;
  const res = await o.fetch(ISO_OPEN_DATA_URL, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok || !res.body) throw new Error(`iso_open_data_${res.status}`);
  const ids = new Set(rows.map((r) => isoIdOf(r.url)!));
  const records = await scanIsoOpenData(res.body, ids);
  // Pool entries by ISO id, to name the successor's entry.
  const all = await selectAll<{ id: string; url: string }>(db, 'outbound_link_pool', { columns: 'id,url' });
  const byIso = new Map<number, string>();
  for (const r of all) {
    const n = isoIdOf(r.url);
    if (n !== null) byIso.set(n, r.id);
  }
  for (const row of rows) {
    report.checked++;
    const rec = records.get(isoIdOf(row.url)!);
    const v = isoVerdict(rec);
    const patch: Record<string, unknown> = { last_checked_at: o.now };
    if (v === 'published') {
      report.ok++;
      patch.fail_count = 0;
    } else if (v === 'withdrawn') {
      const successor = (rec?.replacedBy ?? []).map((n) => byIso.get(n)).find((x): x is string => typeof x === 'string') ?? null;
      if (successor) patch.replacement_id = successor;
      report.iso_withdrawn.push({ id: row.id, replacement_id: successor, articles: await articlesCiting(db, row.id) });
    } else {
      report.iso_not_found.push(`${row.id} (${v})`);
    }
    if (o.write) await db.update('outbound_link_pool', patch, { filters: [['id', 'eq', row.id]] });
  }
  return report;
}

/** One chunk of non-ISO entries, by request. */
export async function checkWebEntries(db: Db, rows: readonly PoolCheckRow[], o: PoolCheckOptions): Promise<PoolCheckReport> {
  const report = emptyPoolReport();
  for (const row of rows) {
    report.checked++;
    let status = 0;
    let title = '';
    try {
      const res = await o.fetch(row.url, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'Mozilla/5.0 (compatible; link-check)', accept: 'text/html,*/*' } });
      status = res.status;
      if (res.ok && (res.headers.get('content-type') ?? '').includes('html')) title = pageTitle(await res.text());
      else await res.body?.cancel();
    } catch {
      status = 0;
    }
    const v = httpVerdict(status, hostOf(row.url));
    const fails = row.fail_count ?? 0;
    const patch: Record<string, unknown> = { last_checked_at: o.now, last_http_status: status || null };
    if (v === 'ok') {
      report.ok++;
      patch.fail_count = 0;
      if (title) patch.last_title = title;
      if (row.status !== 'active') {
        patch.status = 'active';
        report.revived.push(row.id);
      }
      if (!titleMatches(row.title, title)) report.title_changed.push(`${row.id}: ${title.slice(0, 80)}`);
    } else if (v === 'blocked') {
      if (row.status !== 'blocked_check') patch.status = 'blocked_check';
      report.blocked.push(row.id);
    } else if (v === 'missing') {
      patch.fail_count = fails + 1;
      if (fails + 1 >= 2) {
        patch.status = 'dead';
        report.dead.push(row.id);
      } else report.missing.push(row.id);
    } else {
      report.errors.push(`${row.id}: ${status || 'network'}`);
    }
    if (o.write) await db.update('outbound_link_pool', patch, { filters: [['id', 'eq', row.id]] });
  }
  return report;
}
