// Nightly repair of what the site audit found (roadmap WP 1.6): job 'site-repair' of cron/schedule.ts, 04:10 UTC, flag
// agent.site_repair (seeded off).
//
//   night 1   the full audit (.github/workflows/seo-audit.yml) stores its findings in site_findings
//   night 2   this job repairs what it can; the next audit no longer sees the problem and sets fixed_at
//
// Rules
//   - Only repairs that exist already: the link pass, the cache purge, the request for the translation queue, the sitemap
//     Workflow. Which check gets which one: checks.ts.
//   - Links, translations and sitemap write what 'agent.content_daily' owns, so they wait ('paused') while that flag is
//     off or in try-out mode; translations also while 'translate' is not among its steps. A paused repair does not count
//     as an attempt, and the digest lists its finding for a person.
//   - The cache is purged once, after all repairs of the night: article versions share keys, and Workers KV allows 1,000
//     operations per invocation. A repair whose keys could not be deleted failed.
//   - At most value.max_per_night repairs a night. A repair is one article group, one page, one missing translation or
//     the sitemap, however many findings it answers.
//   - A finding is repaired again only after an audit has seen it again, at most MAX_ATTEMPTS times, and only while the
//     audit still reports it (SEEN_WITHIN_MS). After that it waits for a person (the digest lists it).
//   - Findings of the weekly translation check (PAGE_CHECKS) are left alone: they are not counted here, only in the digest.
//   - This job never says that something is fixed. Only the audit does.
//   - A repair that throws counts as an attempt and the others go on. Log lines carry the check and an error name.

import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import { isAlreadyExists } from '../agents/ids';
import { pairKey, recentPairOutcomes, SLUG_CONFLICT } from '../content/backfill';
import { CONTENT_FLAG, errorCode, snapshotFlag, type ContentFlagSnap } from '../content/flag';
import { TARGET_LANGS } from '../content/languages';
import { linkPassForGroup, loadLinkData, type LinkData } from '../content/link-pass-db';
import { pageCacheKeys, purgeSeoKeys } from '../content/seo-purge';
import type { Db, Row } from '../db/postgrest';
import { readAll } from '../digest/collect';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import type { ParsedRoute } from '../../../../middleware/types';
import { isPageCheck, pageOf, repairFor, siteCheck, type Repair } from './checks';

export const REPAIR_AGENT = 'site_repair' as const;
export const REPAIR_FLAG = 'agent.site_repair' as const;
export const FINDINGS_TABLE = 'site_findings';
export const DEFAULT_PER_NIGHT = 20;
export const MAX_PER_NIGHT = 50;
export const MAX_ATTEMPTS = 3;
/** Without an audit for this long the findings are too old to act on. */
export const SEEN_WITHIN_MS = 3 * 86_400_000;

export interface FindingRow extends Row {
  id: string;
  check_name: string;
  url: string;
  first_seen_at: string;
  last_seen_at: string;
  repaired_at: string | null;
  repair_attempts: number;
}

const COLUMNS = 'id,check_name,url,first_seen_at,last_seen_at,repaired_at,repair_attempts';

/** Every finding the last audits and translation checks still saw. */
export function openFindings(db: Db): Promise<FindingRow[]> {
  return readAll<FindingRow>(db, FINDINGS_TABLE, COLUMNS, [['fixed_at', 'is', null]]);
}

/** The automatic repair this finding still has ahead, or null when a person has to look at it. */
export function repairAhead(f: FindingRow, now: Date): Repair | null {
  if (f.repair_attempts >= MAX_ATTEMPTS || now.getTime() - Date.parse(f.last_seen_at) > SEEN_WITHIN_MS) return null;
  return repairFor(f.check_name, f.url);
}

/** True while the owner of what this repair writes is switched off (see the rules above). */
function isPaused(repair: Repair, content: ContentFlagSnap): boolean {
  if (repair === 'purge') return false;
  return !content.enabled || content.mode === 'shadow' || (repair === 'translate' && !content.steps.includes('translate'));
}

/** True when no audit has looked at the page since the last repair. */
function waitsForAudit(f: FindingRow): boolean {
  return f.repaired_at !== null && Date.parse(f.repaired_at) >= Date.parse(f.last_seen_at);
}

export function perNight(value: Readonly<Record<string, unknown>>): number {
  const n = value.max_per_night;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_PER_NIGHT) : DEFAULT_PER_NIGHT;
}

interface Article extends Row {
  id: string;
  translation_id: string | null;
}

async function articleOf(db: Db, page: ParsedRoute): Promise<Article | null> {
  const rows = await db.select<Article>('articles', {
    columns: 'id,translation_id',
    filters: [['language', 'eq', page.lang], ['slug', 'eq', page.blogSlug ?? ''], ['status', 'eq', 'published']],
    limit: 1,
  });
  return rows[0] ?? null;
}

/** The cache keys of the rows behind a page. */
async function pageKeys(db: Db, page: ParsedRoute, translationId: string | null): Promise<string[]> {
  let content: string[] = [];
  if (page.type === 'content-page') {
    const rows = await db.select<{ slug: string; localized_slug: string | null }>('content_pages', { columns: 'slug,localized_slug', filters: [['language', 'eq', page.lang]] });
    const row = rows.find((r) => r.slug === page.contentSlug || r.localized_slug === page.contentSlug);
    content = row ? [row.slug, ...(row.localized_slug ? [row.localized_slug] : [])] : [];
  }
  return pageCacheKeys(page, { translation_id: translationId, content });
}

/** The same for every published version of an article. */
async function groupKeys(db: Db, translationId: string): Promise<string[]> {
  const rows = await db.select<{ language: string; slug: string }>('articles', { columns: 'language,slug', filters: [['translation_id', 'eq', translationId], ['status', 'eq', 'published']] });
  return rows.flatMap((r) => pageCacheKeys({ lang: r.language as ParsedRoute['lang'], type: 'blog-article', blogSlug: r.slug, pathAfterLang: '' }, { translation_id: translationId }));
}

/** Requests for the language versions that are missing, at most `max`. Left out: a request that is under way, and a
 *  version whose address belongs to another article (the queue could not store it). */
async function requestTranslations(db: Db, translationId: string, date: string, max: number): Promise<number> {
  const group: Array<['translation_id', 'eq', string]> = [['translation_id', 'eq', translationId]];
  const present = new Set((await db.select<{ language: string }>('articles', { columns: 'language', filters: group })).map((r) => r.language));
  const asked = await db.select<{ language: string; status: string; error: string | null }>('article_retranslate_requests', { columns: 'language,status,error', filters: [...group, ['status', 'in', ['pending', 'queued', 'failed']]] });
  const busy = new Set(asked.filter((r) => r.status !== 'failed' || r.error === SLUG_CONFLICT).map((r) => r.language));
  const recent = await recentPairOutcomes(db, date);
  const missing = TARGET_LANGS.filter((l) => !present.has(l) && !busy.has(l) && recent.get(pairKey(translationId, l)) !== 'conflict').slice(0, max);
  if (missing.length > 0) {
    const rows = missing.map((language) => ({ translation_id: translationId, language, change_set: `site-repair-${date}`, status: 'pending' }));
    await db.insert('article_retranslate_requests', rows, { onConflict: ['translation_id', 'language', 'change_set'], ignoreDuplicates: true });
  }
  return missing.length;
}

export interface RepairCounts {
  [k: string]: number;
  open: number;
  repaired: number;
  links: number;
  purge: number;
  translate: number;
  sitemap: number;
  /** Findings whose repair waits for 'agent.content_daily'. */
  paused: number;
  failed: number;
  /** Findings left for the next night by the limit. */
  left: number;
}

function failure(check: string, repair: Repair, e: unknown): void {
  console.error(formatLogLine(LOG_PREFIX, 'site repair failed', { check, repair, error: errorCode(e) }));
}

export async function runSiteRepair(env: OpsEnv, date: string, ports: Pick<Ports, 'db' | 'clock'>): Promise<RepairCounts> {
  const { db } = ports;
  const now = ports.clock.now();
  const flag = await readFlag(env, REPAIR_FLAG);
  const content = snapshotFlag(await readFlag(env, CONTENT_FLAG));
  const open = (await openFindings(db)).filter((f) => !isPageCheck(f.check_name));
  const counts: RepairCounts = { open: open.length, repaired: 0, links: 0, purge: 0, translate: 0, sitemap: 0, paused: 0, failed: 0, left: 0 };
  let budget = perNight(flag.value);
  let linkData: LinkData | undefined;
  /** Repairs of this night, by what they repaired, with the cache keys still to delete. */
  const units = new Map<string, { check: string; repair: Repair; ok: boolean; used: number; keys: string[] }>();
  const tried: Array<{ finding: FindingRow; repair: Repair; unit: string }> = [];

  // Tried least often first, then the oldest: a finding that cannot be repaired never holds up the others.
  const due = open
    .filter((f) => repairAhead(f, now) !== null && !waitsForAudit(f))
    .sort((a, b) => a.repair_attempts - b.repair_attempts || Date.parse(a.first_seen_at) - Date.parse(b.first_seen_at) || (a.id < b.id ? -1 : 1));

  for (const f of due) {
    const repair = repairAhead(f, now) as Repair;
    if (isPaused(repair, content)) {
      counts.paused++;
      continue;
    }
    let unit = `${repair}:${f.url}`;
    try {
      const page = pageOf(f.url);
      const article = page?.type === 'blog-article' ? await articleOf(db, page) : null;
      const group = article?.translation_id ?? null;
      if (repair === 'sitemap') unit = 'sitemap';
      else if (group) unit = `${repair}:${group}`;
      if (!units.has(unit)) {
        if (budget <= 0) {
          counts.left++;
          continue;
        }
        let used = 1;
        let keys: string[] = [];
        if (repair === 'sitemap') {
          if (!env.SITEMAP) throw new Error('config_missing');
          await env.SITEMAP.create({ id: `sitemap-${date}-site-repair`, params: { date, refresh: 'site-repair' } }).catch((e: unknown) => {
            if (!isAlreadyExists(e)) throw e;
          });
        } else if (repair === 'purge') {
          if (page) keys = await pageKeys(db, page, group);
        } else if (!group) {
          throw new Error('article_missing');
        } else if (repair === 'links') {
          linkData ??= await loadLinkData(db);
          await linkPassForGroup(db, group, linkData, { write: true, changeSet: `site-repair-${date}` });
          keys = await groupKeys(db, group);
        } else {
          used = Math.max(1, await requestTranslations(db, group, date, budget));
          // Nothing missing in the database: the page shows an old language list.
          keys = await groupKeys(db, group);
        }
        budget -= used;
        units.set(unit, { check: f.check_name, repair, ok: true, used, keys });
      }
    } catch (e) {
      failure(f.check_name, repair, e);
      budget -= 1;
      units.set(unit, { check: f.check_name, repair, ok: false, used: 0, keys: [] });
    }
    tried.push({ finding: f, repair, unit });
  }

  const deleted = new Set<string>();
  for (const u of units.values()) {
    const keys = u.keys.filter((k) => !deleted.has(k));
    if (keys.length > 0) {
      const r = await purgeSeoKeys(env.SEO_CACHE, keys);
      if (!r.configured || r.failed > 0) {
        // The page would go on showing the old state.
        failure(u.check, u.repair, new Error('purge_failed'));
        u.ok = false;
      } else for (const k of keys) deleted.add(k);
    }
    if (u.ok) counts[u.repair] += u.used;
  }

  for (const { finding: f, repair, unit } of tried) {
    if (units.get(unit)?.ok) counts.repaired++;
    else counts.failed++;
    await db.update(FINDINGS_TABLE, { repair, repaired_at: now.toISOString(), repair_attempts: f.repair_attempts + 1 }, { filters: [['id', 'eq', f.id]] });
  }
  return counts;
}

// ----- the digest -----

export interface SiteFindingsSummary {
  /** Findings a person has to look at, by check; also those whose repair is paused. */
  person: Record<string, number>;
  /** Findings the nightly repair will take care of. */
  waiting: number;
  /** Findings the audit or the translation check no longer sees, since the last digest. */
  fixed: number;
}

export async function siteFindings(env: OpsEnv, db: Db, since: Date, until: Date): Promise<SiteFindingsSummary> {
  const rows = await openFindings(db);
  const fixed = await readAll<Row>(db, FINDINGS_TABLE, 'id', [['fixed_at', 'gte', since.toISOString()], ['fixed_at', 'lt', until.toISOString()]]);
  const on = rows.length > 0 && (await readFlag(env, REPAIR_FLAG)).enabled;
  const content = snapshotFlag(await readFlag(env, CONTENT_FLAG));
  const person: Record<string, number> = {};
  let waiting = 0;
  for (const f of rows) {
    const repair = on ? repairAhead(f, until) : null;
    if (repair !== null && !isPaused(repair, content)) waiting++;
    else person[f.check_name] = (person[f.check_name] ?? 0) + 1;
  }
  return { person, waiting, fixed: fixed.length };
}

/** The lines of the digest, or null when there is nothing to say. */
export function siteFindingsText(s: SiteFindingsSummary): string | null {
  const lines: string[] = [];
  const checks = Object.entries(s.person).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));
  const total = checks.reduce((n, [, c]) => n + c, 0);
  if (total > 0) lines.push(`Site check, needs a look: ${total} (${checks.slice(0, 5).map(([c, n]) => `${siteCheck(c).label} ${n}`).join(', ')}${checks.length > 5 ? ', others' : ''})`);
  if (s.waiting > 0) lines.push(`Site check, repaired at night: ${s.waiting}`);
  if (s.fixed > 0) lines.push(`Site check, fixed: ${s.fixed}`);
  return lines.length > 0 ? lines.join('\n') : null;
}
