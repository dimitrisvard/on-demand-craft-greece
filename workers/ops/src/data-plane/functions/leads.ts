// leads-api (PHASE7_SPEC.md §4.11 row 17): the Lead Monitor backend with the routes and answers of the deployed
// function, on the data engine as the service principal after the staff check.
//
// Routes (rest = the path after /functions/v1/leads-api)
//   GET    /leads (or /)        ?source, score (auto_score), status, industry (industry_tags contains), keyword
//                               (matched_keywords contains), days_back (default 7; > 0 filters discovered_at),
//                               limit (default 50, at most 200), offset, search (title or body contains the text)
//                               -> {leads, total, limit, offset}, newest discovered_at first
//   GET    /leads/<id>          -> {lead, activity} (activity newest first); unknown -> 404 {error: "Lead not found"}
//   PATCH  /leads/<id>          fields manual_score, auto_score, status, notes, suggested_response, response_sent_at,
//                               response_platform, industry_tags -> {lead}; activity rows for a status change, a
//                               manual score, a note and a drafted response
//   DELETE /leads/<id>          -> {success: true}
//   GET    /stats?days_back=    -> {total_all_time, period_days, period_total, today, by_source, by_score, by_status,
//                               daily_volume, conversion_rate}
//   GET/POST/PATCH/DELETE /keywords[/<id>], /subreddits[/<id>]   -> {keywords}/{keyword}/{subreddits}/{subreddit}/
//                               {success: true}; POST answers 201
//   GET    /collect?source=all|reddit|hackernews|hn[&tier=1-5]   -> queues the scans (collectors.ts enqueueScan) ->
//                               {success: true, results: {reddit?: {queued, run_id, tiers[, unscanned_tiers, note]} |
//                               {error}, hackernews?: {queued, run_id} | {error}}}. The reddit scan is one reddit-tier
//                               message of tiers 1..tier (no tier = tiers 1-5, as live); unscanned_tiers and note
//                               appear only for tiers above MAX_REDDIT_TIER (none while it is 5); another tier value
//                               -> reddit {error} (the other source still runs)
//   anything else              -> 404 {error: "Not found"}
//
// Rules
//   - Staff only: 401 {"error":"unauthorized"} without a session, 403 {"error":"forbidden"} otherwise (P6-4 bodies).
//   - The search text is matched as a substring of title or body (ASCII case-insensitive) with its %, _ and \
//     escaped, so they never widen the match (a * stays a wildcard, as the PostgREST pattern syntax reads it).
//   - Leads are answered as plain text (plainLead): rows stored before 29 Dec 2026 hold HTML entities. The search reads what
//     is stored.
//   - Activity rows are lead_activity {lead_id, action, details: {old_value?, new_value?, performed_by}}.
//   - Stats count every lead of the period (read in pages of 1,000, at most STATS_MAX_ROWS rows).
//   - A refused write answers 400 {error: <message>} as the deployed function did; a database that cannot answer
//     throws to the router (503).
//   - The data-plane app writes the request's log line; this handler logs only a refused activity row (its code).

import { plainLead } from '../../../../shared/src/business/post-text';
import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { MAX_ROWS } from '../../../../shared/src/data/constants';
import { DataError, type AuthContext, type Condition, type Logic, type OrderTerm, type ReadQuery, type SelectItem, type WriteOptions } from '../../../../shared/src/data/types';
import { LOG_PREFIX } from '../../env';
import type { Db } from '../../db/postgrest';
import type { RedditTierParams } from '../../queues/messages';
import { callDb, readJsonObject, roleGate } from './auth-gate';
import { enqueueScan, LEAD_MONITOR_BODIES, MAX_REDDIT_TIER, MAX_SUBREDDIT_TIER } from './collectors';
import type { FnContext, FnHandler } from './registry';

/** Fields a PATCH of a lead may set (the deployed allow-list). */
export const LEAD_PATCH_FIELDS: readonly string[] = Object.freeze([
  'manual_score',
  'auto_score',
  'status',
  'notes',
  'suggested_response',
  'response_sent_at',
  'response_platform',
  'industry_tags',
]);

export const DEFAULT_LIST_LIMIT = 50;
export const MAX_LIST_LIMIT = 200;
/** Rows the stats read at most (pages of MAX_ROWS). */
export const STATS_MAX_ROWS = 20 * MAX_ROWS;

export interface LeadsFnDeps {
  /** The Db port of a call, for the scan runs of /collect (default: callDb). */
  db?: (fc: FnContext) => Db;
}

type Where = Array<Condition | Logic>;

const STAR: readonly SelectItem[] = Object.freeze([{ kind: 'star' }]);

function cond(column: string, op: Condition['op'], value: string): Condition {
  return { kind: 'cond', column, op, negate: false, value };
}

function read(o: Partial<ReadQuery> & { where: Where }): ReadQuery {
  return { select: STAR, order: [], limit: null, offset: null, count: false, single: false, head: false, ...o };
}

const WRITE: WriteOptions = Object.freeze({ onConflict: null, resolution: null, returning: STAR, missingDefault: false, columns: null, single: false });

function desc(column: string): OrderTerm {
  return { column, desc: true, nulls: null };
}

function asc(column: string): OrderTerm {
  return { column, desc: false, nulls: null };
}

/** The pattern of a literal substring match for the engine's ilike (the text's %, _ and \ escaped). */
export function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** parseInt as the deployed function did, with a default for a missing or unreadable value. */
function intParam(raw: string | null, fallback: number): number {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

/** A refused write or read: 400 {error}; a database that cannot answer is thrown to the router (503). */
function refused(e: unknown): Response {
  if (e instanceof DataError && e.status < 500) return jsonResponse(400, { error: e.body.message });
  throw e;
}

function notFound(): Response {
  return jsonResponse(404, { error: 'Not found' });
}

/** The one row of a write answer, or the PostgREST single-object refusal. */
function single(rows: unknown[] | null): { ok: true; row: unknown } | { ok: false; response: Response } {
  if (rows && rows.length === 1) return { ok: true, row: rows[0] };
  return { ok: false, response: jsonResponse(400, { error: 'JSON object requested, multiple (or no) rows returned' }) };
}

/** Fields of `body` named in `names` whose value is not undefined (JSON keeps no undefined values). */
function pick(body: Record<string, unknown>, names: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of names) if (Object.hasOwn(body, name) && body[name] !== undefined) out[name] = body[name];
  return out;
}

interface Call {
  request: Request;
  url: URL;
  parts: string[];
  fc: FnContext;
  ctx: AuthContext;
  db: () => Db;
}

async function listLeads(c: Call): Promise<Response> {
  const p = c.url.searchParams;
  const where: Where = [];
  const source = p.get('source');
  const score = p.get('score');
  const status = p.get('status');
  const industry = p.get('industry');
  const keyword = p.get('keyword');
  const search = p.get('search');
  const daysBack = intParam(p.get('days_back'), 7);
  const limit = Math.max(0, Math.min(intParam(p.get('limit'), DEFAULT_LIST_LIMIT), MAX_LIST_LIMIT));
  const offset = Math.max(0, intParam(p.get('offset'), 0));
  if (source && source !== 'all') where.push(cond('source', 'eq', source));
  if (score && score !== 'all') where.push(cond('auto_score', 'eq', score));
  if (status && status !== 'all') where.push(cond('status', 'eq', status));
  if (industry) where.push(cond('industry_tags', 'cs', JSON.stringify([industry])));
  if (keyword) where.push(cond('matched_keywords', 'cs', JSON.stringify([keyword])));
  if (daysBack > 0) where.push(cond('discovered_at', 'gte', new Date(c.fc.now().getTime() - daysBack * 86_400_000).toISOString()));
  if (search) where.push({ kind: 'or', items: [cond('title', 'ilike', containsPattern(search)), cond('body', 'ilike', containsPattern(search))] });
  let result: Awaited<ReturnType<FnContext['engine']['select']>>;
  try {
    result = await c.fc.engine.select('leads', read({ where, order: [desc('discovered_at')], limit, offset, count: true }), c.ctx);
  } catch (e) {
    return refused(e);
  }
  return jsonResponse(200, { leads: (result.rows as object[]).map(plainLead), total: result.total, limit, offset });
}

async function getLead(c: Call, id: string): Promise<Response> {
  let rows: unknown[];
  try {
    rows = (await c.fc.engine.select('leads', read({ where: [cond('id', 'eq', id)], limit: 2 }), c.ctx)).rows;
  } catch (e) {
    if (e instanceof DataError && e.status < 500) return jsonResponse(404, { error: 'Lead not found' });
    throw e;
  }
  if (rows.length !== 1) return jsonResponse(404, { error: 'Lead not found' });
  const activity = await c.fc.engine.select('lead_activity', read({ where: [cond('lead_id', 'eq', id)], order: [desc('created_at')] }), c.ctx);
  return jsonResponse(200, { lead: plainLead(rows[0] as object), activity: activity.rows });
}

async function patchLead(c: Call, id: string): Promise<Response> {
  const body = await readJsonObject(c.request);
  if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
  const input = body.value;
  const updates: Record<string, unknown> = { updated_at: c.fc.now().toISOString(), ...pick(input, LEAD_PATCH_FIELDS) };
  let current: Record<string, unknown> | undefined;
  try {
    const before = await c.fc.engine.select('leads', read({ where: [cond('id', 'eq', id)], limit: 1 }), c.ctx);
    current = before.rows[0] as Record<string, unknown> | undefined;
  } catch (e) {
    if (!(e instanceof DataError && e.status < 500)) throw e;
  }
  let written: unknown[] | null;
  try {
    written = (await c.fc.engine.update('leads', updates, [cond('id', 'eq', id)], WRITE, c.ctx)).rows;
  } catch (e) {
    return refused(e);
  }
  const one = single(written);
  if (!one.ok) return one.response;

  const performedBy = typeof input.performed_by === 'string' && input.performed_by.trim() !== '' ? input.performed_by : 'dashboard';
  const activity: Array<Record<string, unknown>> = [];
  if (input.status && current?.status !== input.status) {
    activity.push({ lead_id: id, action: 'status_changed', details: { old_value: current?.status ?? null, new_value: input.status, performed_by: performedBy } });
  }
  if (input.manual_score) {
    activity.push({ lead_id: id, action: 'scored', details: { old_value: current?.manual_score || current?.auto_score || null, new_value: input.manual_score, performed_by: performedBy } });
  }
  if (input.notes) activity.push({ lead_id: id, action: 'note_added', details: { new_value: input.notes, performed_by: performedBy } });
  if (input.suggested_response) activity.push({ lead_id: id, action: 'response_drafted', details: { performed_by: performedBy } });
  if (activity.length > 0) {
    try {
      await c.fc.engine.insert('lead_activity', activity, { ...WRITE, returning: null }, c.ctx);
    } catch (e) {
      // The lead is updated; a refused activity row does not fail the call (as the deployed function).
      if (!(e instanceof DataError && e.status < 500)) throw e;
      console.error(formatLogLine(LOG_PREFIX, 'data functions leads-api activity not written', { code: e.body.code }));
    }
  }
  return jsonResponse(200, { lead: plainLead(one.row as object) });
}

async function deleteRow(c: Call, table: string, id: string): Promise<Response> {
  try {
    await c.fc.engine.delete(table, [cond('id', 'eq', id)], { ...WRITE, returning: null }, c.ctx);
  } catch (e) {
    return refused(e);
  }
  return jsonResponse(200, { success: true });
}

/** Every row of the period, in pages (bounded by STATS_MAX_ROWS). */
async function periodRows(c: Call, since: string): Promise<Array<Record<string, unknown>>> {
  const select: SelectItem[] = ['source', 'auto_score', 'manual_score', 'status', 'discovered_at'].map((name) => ({ kind: 'column', name }));
  const out: Array<Record<string, unknown>> = [];
  for (let offset = 0; offset < STATS_MAX_ROWS; offset += MAX_ROWS) {
    const page = await c.fc.engine.select(
      'leads',
      read({ select, where: [cond('discovered_at', 'gte', since)], order: [asc('discovered_at'), asc('id')], limit: MAX_ROWS, offset }),
      c.ctx,
    );
    out.push(...(page.rows as Array<Record<string, unknown>>));
    if (page.rows.length < MAX_ROWS) break;
  }
  return out;
}

async function stats(c: Call): Promise<Response> {
  const daysBack = intParam(c.url.searchParams.get('days_back'), 7);
  const now = c.fc.now();
  const since = new Date(now.getTime() - daysBack * 86_400_000).toISOString();
  const rows = await periodRows(c, since);
  const total = await c.fc.engine.select('leads', read({ select: [{ kind: 'column', name: 'id' }], where: [], count: true, head: true }), c.ctx);

  const sourceCount: Record<string, number> = {};
  const scoreCount: Record<string, number> = {};
  const statusCount: Record<string, number> = {};
  const dailyVolume: Record<string, number> = {};
  for (const r of rows) {
    const source = String(r.source);
    sourceCount[source] = (sourceCount[source] || 0) + 1;
    const score = String(r.manual_score || r.auto_score);
    scoreCount[score] = (scoreCount[score] || 0) + 1;
    const status = String(r.status);
    statusCount[status] = (statusCount[status] || 0) + 1;
    if (typeof r.discovered_at === 'string') {
      const day = r.discovered_at.slice(0, 10);
      dailyVolume[day] = (dailyVolume[day] || 0) + 1;
    }
  }
  const today = now.toISOString().slice(0, 10);
  return jsonResponse(200, {
    total_all_time: total.total,
    period_days: daysBack,
    period_total: rows.length,
    today: dailyVolume[today] || 0,
    by_source: sourceCount,
    by_score: scoreCount,
    by_status: statusCount,
    daily_volume: dailyVolume,
    conversion_rate: statusCount.converted ? Math.round((statusCount.converted / (rows.length || 1)) * 100) : 0,
  });
}

async function keywords(c: Call, id: string | undefined): Promise<Response | null> {
  const method = c.request.method;
  if (method === 'GET') {
    const rows = await c.fc.engine.select('lead_keywords', read({ where: [], order: [asc('category'), desc('weight')] }), c.ctx);
    return jsonResponse(200, { keywords: rows.rows });
  }
  if (method === 'POST') {
    const body = await readJsonObject(c.request);
    if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
    const b = body.value;
    if (!b.keyword || !b.category) return jsonResponse(400, { error: 'keyword and category are required' });
    let written: unknown[] | null;
    try {
      written = (await c.fc.engine.insert('lead_keywords', [{ keyword: b.keyword, category: b.category, weight: b.weight || 1 }], WRITE, c.ctx)).rows;
    } catch (e) {
      return refused(e);
    }
    const one = single(written);
    return one.ok ? jsonResponse(201, { keyword: one.row }) : one.response;
  }
  if (method === 'PATCH' && id) {
    const body = await readJsonObject(c.request);
    if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
    return patchById(c, 'lead_keywords', id, pick(body.value, ['is_active', 'weight']), 'keyword');
  }
  if (method === 'DELETE' && id) return deleteRow(c, 'lead_keywords', id);
  return null;
}

async function subreddits(c: Call, id: string | undefined): Promise<Response | null> {
  const method = c.request.method;
  if (method === 'GET') {
    const rows = await c.fc.engine.select('monitored_subreddits', read({ where: [], order: [asc('tier'), asc('subreddit')] }), c.ctx);
    return jsonResponse(200, { subreddits: rows.rows });
  }
  if (method === 'POST') {
    const body = await readJsonObject(c.request);
    if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
    const b = body.value;
    if (typeof b.subreddit !== 'string' || b.subreddit === '') return jsonResponse(400, { error: 'subreddit is required' });
    let written: unknown[] | null;
    try {
      written = (
        await c.fc.engine.insert(
          'monitored_subreddits',
          [{ subreddit: b.subreddit.replace(/^\/r\//, ''), tier: b.tier || 3, scan_interval_minutes: b.scan_interval_minutes || 30, industry_tags: b.industry_tags || [] }],
          WRITE,
          c.ctx,
        )
      ).rows;
    } catch (e) {
      return refused(e);
    }
    const one = single(written);
    return one.ok ? jsonResponse(201, { subreddit: one.row }) : one.response;
  }
  if (method === 'PATCH' && id) {
    const body = await readJsonObject(c.request);
    if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
    return patchById(c, 'monitored_subreddits', id, pick(body.value, ['tier', 'scan_interval_minutes', 'is_active', 'industry_tags']), 'subreddit');
  }
  if (method === 'DELETE' && id) return deleteRow(c, 'monitored_subreddits', id);
  return null;
}

/** PATCH one row by id and answer {<key>: row}; an empty patch answers the row as it is. */
async function patchById(c: Call, table: string, id: string, patch: Record<string, unknown>, key: string): Promise<Response> {
  let rows: unknown[] | null;
  try {
    rows =
      Object.keys(patch).length === 0
        ? (await c.fc.engine.select(table, read({ where: [cond('id', 'eq', id)], limit: 2 }), c.ctx)).rows
        : (await c.fc.engine.update(table, patch, [cond('id', 'eq', id)], WRITE, c.ctx)).rows;
  } catch (e) {
    return refused(e);
  }
  const one = single(rows);
  return one.ok ? jsonResponse(200, { [key]: one.row }) : one.response;
}

/**
 * The reddit part of /collect: ?tier=N asks for tiers 1..N, no tier for every tier (1-5), as the live batch scan. The
 * queued scan covers tiers 1..min(N, MAX_REDDIT_TIER) (MAX_REDDIT_TIER is 5, so every tier); a tier above it would be
 * answered in unscanned_tiers with a note. Any other tier value is refused for this source.
 */
async function collectReddit(c: Call, db: Db, tierParam: string | null): Promise<Record<string, unknown>> {
  let requested = MAX_SUBREDDIT_TIER;
  if (tierParam !== null && tierParam !== '') {
    const t = tierParam.trim();
    if (!/^[1-9]$/.test(t) || Number(t) > MAX_SUBREDDIT_TIER) return { error: `tier must be an integer from 1 to ${MAX_SUBREDDIT_TIER}` };
    requested = Number(t);
  }
  const queuedTier = Math.min(requested, MAX_REDDIT_TIER) as RedditTierParams['tier'];
  const unscanned: number[] = [];
  for (let t = MAX_REDDIT_TIER + 1; t <= requested; t++) unscanned.push(t);
  let queued: Record<string, unknown>;
  try {
    queued = { ...(await enqueueScan(c.fc, db, { kind: 'reddit', tier: queuedTier })) };
  } catch {
    queued = { error: 'enqueue_failed' };
  }
  queued.tiers = Array.from({ length: queuedTier }, (_, i) => i + 1);
  if (unscanned.length > 0) {
    queued.unscanned_tiers = unscanned;
    queued.note = `Tier ${unscanned.join(' and ')} subreddits are not part of the queued scan; scan them one at a time (reddit-collector?subreddit=<name>)`;
  }
  return queued;
}

async function collect(c: Call): Promise<Response> {
  const p = c.url.searchParams;
  const source = p.get('source') || 'all';
  const results: Record<string, unknown> = {};
  const db = c.db();
  if (source === 'reddit' || source === 'all') {
    results.reddit = await collectReddit(c, db, p.get('tier'));
  }
  if (source === 'hackernews' || source === 'hn' || source === 'all') {
    try {
      results.hackernews = await enqueueScan(c.fc, db, { kind: 'hn' });
    } catch {
      results.hackernews = { error: 'enqueue_failed' };
    }
  }
  return jsonResponse(200, { success: true, results });
}

function segments(rest: string): string[] | null {
  const out: string[] = [];
  for (const raw of rest.split('/')) {
    if (raw === '') continue;
    try {
      out.push(decodeURIComponent(raw));
    } catch {
      return null;
    }
  }
  return out;
}

export function createLeadsApi(deps: LeadsFnDeps = {}): FnHandler {
  const dbOf = deps.db ?? callDb;
  return async (request, rest, fc) => {
    const denied = roleGate(fc, 'STAFF', LEAD_MONITOR_BODIES);
    if (denied) return denied;
    const parts = segments(rest);
    if (parts === null) return notFound();
    const [resource, id] = parts;
    let db: Db | undefined;
    const c: Call = { request, url: new URL(request.url), parts, fc, ctx: await fc.engine.context({ kind: 'service' }), db: () => (db ??= dbOf(fc)) };
    const method = request.method;
    let response: Response | null = null;
    if (resource === 'leads' || resource === undefined) {
      if (method === 'GET' && !id) response = await listLeads(c);
      else if (method === 'GET' && id) response = await getLead(c, id);
      else if (method === 'PATCH' && id) response = await patchLead(c, id);
      else if (method === 'DELETE' && id) response = await deleteRow(c, 'leads', id);
    } else if (resource === 'stats') {
      response = await stats(c);
    } else if (resource === 'keywords') {
      response = await keywords(c, id);
    } else if (resource === 'subreddits') {
      response = await subreddits(c, id);
    } else if (resource === 'collect') {
      response = await collect(c);
    }
    return response ?? notFound();
  };
}

/** /functions/v1/leads-api[/…] (STAFF). */
export const leadsApi: FnHandler = createLeadsApi();
