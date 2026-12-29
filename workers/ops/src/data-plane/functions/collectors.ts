// hn-collector and reddit-collector (PHASE7_SPEC.md §4.11 rows 16, 22) on the Phase 5 collectors, and the scan
// enqueue shared with leads-api /collect (row 17).
//
//   hn-collector       STAFF; any method -> one 'hn-scan' message on the queue "scrapes" (the scheduled handler of
//                      collectors/hn.ts runs it) -> 200 {success: true, queued: 1, run_id}
//   reddit-collector   STAFF (F7-24); GET ?subreddit=<name> -> one synchronous scan of that subreddit, as the live
//                      targeted scan: the newest 100 posts (no `after`), the live keyword scoring (reddit variant),
//                      new leads upserted on source_url (ignore-duplicates), the live Telegram text for a new 'high'
//                      lead, last_scanned_at of a monitored row set -> 200 {success: true, subredditsScanned: 1,
//                      totalNewLeads, results: {<name>: {newPosts}}}; no or an invalid name -> 400 {error}; the
//                      source unreachable (30 s timeout) -> 502 {error}
//   enqueueScan()      opens the run growth.hn:manual:<slot> or growth.reddit:t<N>:manual:<slot> (trigger dashboard;
//                      slot = the current UTC minute), then sends the Phase 5 envelope with requested_by 'manual';
//                      a run of the same minute that exists already -> nothing sent, {queued: 0, run_id}; a failed
//                      send closes the run 'failed' (enqueue_failed) and throws
//
// Rules
//   - Error bodies are those of the leads-api staff gate: 401 {"error":"unauthorized"}, 403 {"error":"forbidden"}.
//   - A lead counts as new only when the upsert inserted it, and only such a lead alerts (a post read again never
//     alerts twice, as the scheduled collector).
//   - The queued scans re-read their flag (agent.growth.hn, agent.growth.reddit); the targeted scan is a staff action
//     and runs whatever the flags say.
//   - Log lines carry the function, counts and codes only, never a subreddit, a post or a lead.

import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { closeRun, EMPTY_USAGE, openRun } from '../../agents/runs';
import { countStatus, SOURCE_TIMEOUT_MS } from '../../collectors/common';
import { loadKeywords, matchKeywords } from '../../collectors/keywords';
import { PULLPUSH_USER_AGENT, plainPost, pullpushUrl, redditLeadRow, type RedditPost } from '../../collectors/reddit';
import { redditLeadAlert } from '../../collectors/telegram-lead';
import { notifyText } from '../../notify/index';
import { tenantOf } from '../../content/flag';
import { DbError, type Db } from '../../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../../env';
import { makeP5Ports, type P5Ports } from '../../ports/p5';
import type { P5ScrapeMessage, RedditTierParams } from '../../queues/messages';
import { sendP5Scrape } from '../../queues/scrapes-p5';
import { callDb, errorName, roleGate, type RoleGateBodies } from './auth-gate';
import type { FnContext, FnHandler } from './registry';

/** The leads-api staff gate's bodies (P6-4), shared by the lead monitor functions. */
export const LEAD_MONITOR_BODIES: RoleGateBodies = Object.freeze({ unauthenticated: { error: 'unauthorized' }, forbidden: { error: 'forbidden' } });

/** Highest tier a reddit-tier scan message can carry (RedditTierParams, tiers 1-5; the scheduled jobs scan tiers 1,
 *  1-2 and 1-3, the dashboard's /collect up to 5). */
export const MAX_REDDIT_TIER = 5;
/** Highest tier of monitored_subreddits (CHECK tier 1-5); the live batch scan without a tier covered tiers 1-5. */
export const MAX_SUBREDDIT_TIER = 5;

const SUBREDDIT = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,99}$/;

export interface CollectorFnDeps {
  /** The Db port of a call (default: callDb). */
  db?: (fc: FnContext) => Db;
  /** Phase 5 ports (default: makeP5Ports). */
  p5?: (env: OpsEnv) => P5Ports;
}

export type ScanKind = { kind: 'hn' } | { kind: 'reddit'; tier: RedditTierParams['tier'] };

export interface EnqueueResult {
  queued: 0 | 1;
  run_id: string;
}

/** The current UTC minute in the slot form of the Phase 5 envelope (YYYY-MM-DDTHH:MMZ). */
export function manualSlot(now: Date): string {
  return `${now.toISOString().slice(0, 16)}Z`;
}

/** Opens the manual run of a scan and sends its message (see the header). */
export async function enqueueScan(fc: FnContext, db: Db, scan: ScanKind): Promise<EnqueueResult> {
  const slot = manualSlot(fc.now());
  const spec: { agent: 'growth.hn' | 'growth.reddit'; key: string; kind: P5ScrapeMessage['kind']; params: P5ScrapeMessage['params'] } =
    scan.kind === 'hn'
      ? { agent: 'growth.hn', key: `growth.hn:manual:${slot}`, kind: 'hn-scan', params: { slot } }
      : { agent: 'growth.reddit', key: `growth.reddit:t${scan.tier}:manual:${slot}`, kind: 'reddit-tier', params: { tier: scan.tier, max: 40, slot } };
  const run = await openRun(db, { agent: spec.agent, trigger: 'dashboard', idempotency_key: spec.key, tenant_id: tenantOf(fc.env) });
  if (!run.created) return { queued: 0, run_id: run.run_id };
  try {
    await sendP5Scrape(fc.env, { kind: spec.kind, params: spec.params, run_id: run.run_id, requested_by: 'manual' });
  } catch (e) {
    try {
      await closeRun(db, run.run_id, { status: 'failed', error: 'enqueue_failed' }, { ...EMPTY_USAGE, by_step: {} });
    } catch {
      console.error(formatLogLine(LOG_PREFIX, 'data functions scan run close failed', { kind: spec.kind, run_id: run.run_id }));
    }
    throw e;
  }
  return { queued: 1, run_id: run.run_id };
}

interface TargetedScan {
  fetched: number;
  newPosts: number;
  high: number;
  errors: number;
  status: Record<string, number>;
}

class SourceUnreachable extends Error {
  constructor() {
    super('source_unreachable');
    this.name = 'SourceUnreachable';
  }
}

/** The live targeted scan of one subreddit (see the header). */
async function scanSubreddit(env: OpsEnv, db: Db, p5: P5Ports, subreddit: string, now: () => Date): Promise<TargetedScan> {
  const out: TargetedScan = { fetched: 0, newPosts: 0, high: 0, errors: 0, status: {} };
  const keywords = await loadKeywords(db);
  const url = pullpushUrl(p5.sources.base('pullpush'), subreddit, null);
  let response: Response;
  try {
    response = await p5.sources.fetch(url, { headers: { 'User-Agent': PULLPUSH_USER_AGENT }, signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS) });
  } catch {
    countStatus(out.status, 'error');
    throw new SourceUnreachable();
  }
  countStatus(out.status, response.status);
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return out;
  }
  let json: { data?: unknown };
  try {
    json = (await response.json()) as { data?: unknown };
  } catch {
    throw new SourceUnreachable();
  }
  const posts = Array.isArray(json.data) ? (json.data as RedditPost[]) : [];
  for (const raw of posts) {
    const post = plainPost(raw);
    out.fetched++;
    const m = matchKeywords(`${post.title} ${(post.selftext as string) || ''}`, keywords, 'reddit');
    if (m.score === 'noise') continue;
    let inserted: unknown[];
    try {
      inserted = await db.insert('leads', redditLeadRow(post, m), { onConflict: ['source_url'], ignoreDuplicates: true, returning: 'id' });
    } catch (e) {
      if (!(e instanceof DbError) || e.status >= 500) throw e;
      if (e.code === '23505') continue; // stored from an alert mail, under the same post id
      out.errors++;
      continue;
    }
    if (inserted.length === 0) continue;
    out.newPosts++;
    if (m.score === 'high') {
      out.high++;
      await notifyText(env, db, p5.telegramText, 'hot_lead', redditLeadAlert(post, m, now().getTime()), { preview_off: true, now });
    }
  }
  return out;
}

export function createCollectorFunctions(deps: CollectorFnDeps = {}): { hnCollector: FnHandler; redditCollector: FnHandler } {
  const dbOf = deps.db ?? callDb;
  const p5Of = deps.p5 ?? ((env: OpsEnv) => makeP5Ports(env));

  const hnCollector: FnHandler = async (_request, _rest, fc) => {
    const denied = roleGate(fc, 'STAFF', LEAD_MONITOR_BODIES);
    if (denied) return denied;
    const result = await enqueueScan(fc, dbOf(fc), { kind: 'hn' });
    return jsonResponse(200, { success: true, queued: result.queued, run_id: result.run_id });
  };

  const redditCollector: FnHandler = async (request, _rest, fc) => {
    const denied = roleGate(fc, 'STAFF', LEAD_MONITOR_BODIES);
    if (denied) return denied;
    const subreddit = (new URL(request.url).searchParams.get('subreddit') ?? '').trim().replace(/^\/?r\//i, '');
    if (subreddit === '') return jsonResponse(400, { error: 'subreddit is required' });
    if (!SUBREDDIT.test(subreddit)) return jsonResponse(400, { error: 'invalid subreddit' });
    const db = dbOf(fc);
    const p5 = p5Of(fc.env);
    const monitored = await db.select<{ id: string }>('monitored_subreddits', { columns: 'id', filters: [['subreddit', 'eq', subreddit]], limit: 1 });
    let scan: TargetedScan;
    try {
      scan = await scanSubreddit(fc.env, db, p5, subreddit, () => fc.now());
    } catch (e) {
      if (!(e instanceof SourceUnreachable)) throw e;
      console.error(formatLogLine(LOG_PREFIX, 'data functions reddit-collector source unreachable', { error: errorName(e) }));
      return jsonResponse(502, { error: 'Reddit source unreachable, please retry' });
    }
    if (monitored.length > 0) {
      await db.update('monitored_subreddits', { last_scanned_at: fc.now().toISOString() }, { filters: [['subreddit', 'eq', subreddit]] });
    }
    console.log(
      formatLogLine(LOG_PREFIX, 'data functions reddit-collector', { fetched: scan.fetched, leads_new: scan.newPosts, high: scan.high, errors: scan.errors }),
    );
    return jsonResponse(200, { success: true, subredditsScanned: 1, totalNewLeads: scan.newPosts, results: { [subreddit]: { newPosts: scan.newPosts } } });
  };

  return { hnCollector, redditCollector };
}

const defaults = createCollectorFunctions();

/** /functions/v1/hn-collector (STAFF). */
export const hnCollector: FnHandler = defaults.hnCollector;

/** /functions/v1/reddit-collector (STAFF, F7-24). */
export const redditCollector: FnHandler = defaults.redditCollector;
