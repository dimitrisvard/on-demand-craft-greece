// Telegram bot webhook of the function router (PHASE7_SPEC.md §4.11 rows 29 and 30, F7-25): one handler serves
// /functions/v1/telegram-leads-bot (the webhook target) and /functions/v1/telegram-tenders-bot, because one bot token
// has one webhook. It answers the lead and tender commands of supabase/functions/telegram-{leads,tenders}-bot from
// D1 and the agent approval buttons through the decision logic of src/agents/decision.ts in-process (no relay).
//
// POST (Telegram update)
//   1 Webhook secret: X-Telegram-Bot-Api-Secret-Token must equal TELEGRAM_WEBHOOK_SECRET (constant-time compare,
//     before the body is read); a missing configured secret refuses every update. Refused -> 401 'Unauthorized'.
//   2 Origin: only updates of the owner chat count. A message or callback whose chat is not TELEGRAM_CHAT_ID is
//     ignored (200, no reply), so Telegram does not redeliver it.
//   3 Callback query (approval button): the sender must be the owner too (else the button answers 'Not allowed');
//     callback_data 'ap:<token>:<code>' (else 'Unknown button'); then decide() with channel 'telegram' and actor
//     'telegram:<from.id>', exactly once per update; the button is answered once (answerCallbackQuery, at most 200
//     characters): the decision's label (or 'Done'), 'Already decided' (409), 'Not possible for this card' (422),
//     else 'Could not record the decision. Use the dashboard.' as an alert. The card itself is edited by decide().
//   4 Text message: one command, '/<name>[_<argument>]' (the leading '/' and an '@<bot>' suffix are optional), answered
//     with one plain message (sendMessage without parse_mode, link previews off) to the owner chat. A command that
//     fails (database unavailable) answers COMMAND_FAILED instead, and changes nothing.
//   5 Always 200 'OK' after step 1, also when a step fails (logged), as the edge functions did.
// Commands
//   leads   /leads, /start (today's summary), /high, /stats (7 days), /digest (medium intent), /keywords,
//           /view_<lead id>, /contact_<lead id>, /save_<lead id>, /dismiss_<lead id> (status change and one
//           lead_activity row 'status_changed' with details {new_value, performed_by: 'telegram'}, written in one
//           batch: both or neither)
//   tenders /tenders (today's summary), /high_tenders, /tender_stats, /tender_digest (24 h), /tender_<8-character id
//           prefix>, /interested_<id prefix>, /bidding_<id prefix>, /dismiss_<id prefix> (status not_relevant)
//   /dismiss_<x> changes a lead when x is the full id of a lead, else the tender whose id starts with x.
//   Anything else answers the command list.
// GET
//   ?action=digest   staff only (roleGate 'STAFF'): sends the medium digest of the bot named by the path (leads or
//                    tenders) to the owner chat -> {success: true} (leads) / {ok: true} (tenders)
//   otherwise        the status answer of the bot ({status: 'Telegram leads bot running'} / 'OK')
// Rules
//   - Writes run as the service principal with the engine's hooks (F7-13): a single-table write goes through
//     fc.engine with the service context; the lead status change, which writes two tables at once, is one
//     fc.driver.batch() whose statements are built by the engine's hook helpers (updateClause, hookedInsert of
//     shared/src/data/hooks.ts, as the RPC ports build theirs), so updated_at and any other table hook come from
//     that one place and are never written here.
//   - Dates in the texts are computed in UTC from the request clock (fc.now); numbers use the en-US/en-GB formats
//     of the edge functions' runtime.
//   - The emoji of the live texts are written as \u escapes so this file stays plain ASCII.
//   - Log lines name the step and the outcome only: never the bot token (the Bot API URL carries it), an update
//     body, a callback token, a lead or tender text.

import { CALLBACK_DATA_RE, type DecisionResult } from '../../../../shared/src/agent-api';
import { plainLead } from '../../../../shared/src/business/post-text';
import { decodeValue, nowCanonical } from '../../../../shared/src/data/codec';
import { hookedInsert, updateClause, type HookContext } from '../../../../shared/src/data/hooks';
import { SCHEMA } from '../../../../shared/src/data/schema.generated';
import type { AuthContext, ColumnMeta, DataPrincipal, SqlStatement, SqlValue, WriteOptions } from '../../../../shared/src/data/types';
import { jsonResponse, textResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { decide, type DecideError } from '../../agents/decision';
import { LOG_PREFIX, type OpsEnv } from '../../env';
import { makePorts, type Ports } from '../../ports/index';
import { makeP5Ports, TELEGRAM_BASE, type TelegramTextPort } from '../../ports/p5';
import { roleGate } from './auth-gate';
import type { FnContext } from './registry';

export const WEBHOOK_SECRET_HEADER = 'X-Telegram-Bot-Api-Secret-Token';
export const MAX_UPDATE_BYTES = 64 * 1024;
export const ANSWER_MAX_CHARS = 200;
/** Telegram's message length limit. */
export const MESSAGE_MAX_CHARS = 4096;
const BOT_API_TIMEOUT_MS = 15_000;

export const CALLBACK_ANSWERS = Object.freeze({
  notAllowed: 'Not allowed',
  unknownButton: 'Unknown button',
  alreadyDecided: 'Already decided',
  notPossible: 'Not possible for this card',
  failed: 'Could not record the decision. Use the dashboard.',
  done: 'Done',
});

/** The answer to a command that could not be run (nothing was changed). */
export const COMMAND_FAILED = 'Temporarily unavailable. Nothing was changed; try again in a minute.';

// ----- Emoji and punctuation of the live texts -----

const E = Object.freeze({
  chart: '\u{1F4CA}',
  red: '\u{1F534}',
  yellow: '\u{1F7E1}',
  green: '\u{1F7E2}',
  inbox: '\u{1F4E5}',
  check: '\u{2705}',
  pushpin: '\u{1F4CC}',
  link: '\u{1F517}',
  clipboard: '\u{1F4CB}',
  office: '\u{1F3E2}',
  money: '\u{1F4B0}',
  calendar: '\u{1F4C5}',
  classical: '\u{1F3DB}',
  label: '\u{1F3F7}',
  key: '\u{1F511}',
  star: '\u{2B50}',
  cross: '\u{274C}',
  memo: '\u{1F4DD}',
  eye: '\u{1F441}',
  dash: '\u{2014}',
  bullet: '\u{2022}',
  euro: '\u{20AC}',
});

/** Countries whose flag the tender texts show (the live FLAG_MAP). */
const FLAG_COUNTRIES: ReadonlySet<string> = new Set([
  'NL', 'IE', 'FR', 'DE', 'IT', 'ES', 'PL', 'BE', 'SE', 'AT', 'DK', 'FI', 'PT', 'RO', 'EE', 'NO', 'CZ', 'HU', 'HR', 'SK',
  'SI', 'BG', 'LT', 'LV', 'CY', 'LU', 'MT',
]);

/** The flag emoji of a listed country code, else ''. */
export function flagOf(cc: unknown): string {
  if (typeof cc !== 'string' || !FLAG_COUNTRIES.has(cc)) return '';
  return String.fromCodePoint(0x1f1e6 + cc.charCodeAt(0) - 65, 0x1f1e6 + cc.charCodeAt(1) - 65);
}

const LEAD_HELP =
  `Available commands:\n/leads ${E.dash} Today's summary\n/high ${E.dash} High intent leads\n/stats ${E.dash} 7-day stats\n` +
  `/digest ${E.dash} Medium lead digest\n/keywords ${E.dash} Active keywords\n` +
  `/tenders ${E.dash} Today's tender summary\n/high_tenders ${E.dash} Top high-score tenders\n` +
  `/tender_stats ${E.dash} Country statistics\n/tender_digest ${E.dash} Medium-score digest`;

const TENDERS_URL = 'https://micronshub.eu/dashboard/tenders';

// ----- Dependencies -----

export interface TelegramBotDeps {
  /** Ports of decide() (default makePorts(env)). */
  ports?: (env: OpsEnv) => Ports;
  /** Plain messages to the owner chat (default makeP5Ports(env).telegramText). */
  telegramText?: (env: OpsEnv) => TelegramTextPort;
  /** fetch of answerCallbackQuery (default the global fetch). */
  fetch?: typeof fetch;
  /** The decision logic (default decide of src/agents/decision.ts). */
  decide?: typeof decide;
}

function log(event: string, fields: Record<string, string | number | boolean | undefined> = {}): void {
  console.log(formatLogLine(LOG_PREFIX, event, fields));
}

const encoder = new TextEncoder();

/** Equality of two strings in time that depends only on their lengths. */
export function constantTimeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** Step 1: true when the update carries exactly the configured, non-empty webhook secret. */
export function webhookSecretOk(request: Request, secret: string | undefined): boolean {
  if (typeof secret !== 'string' || secret === '') return false;
  const sent = request.headers.get(WEBHOOK_SECRET_HEADER);
  return sent !== null && constantTimeEqual(sent, secret);
}

// ----- Data access (D1) -----

const COLUMN_MAPS = new Map<string, ReadonlyMap<string, ColumnMeta>>();

function columnsOf(table: string): ReadonlyMap<string, ColumnMeta> {
  let map = COLUMN_MAPS.get(table);
  if (!map) {
    map = new Map((SCHEMA.tables[table]?.columns ?? []).map((c) => [c.name, c]));
    COLUMN_MAPS.set(table, map);
  }
  return map;
}

type Row = Record<string, unknown>;

async function rows(fc: FnContext, table: string, sql: string, params: SqlValue[]): Promise<Row[]> {
  const result = await fc.driver.all({ sql, params });
  const cols = columnsOf(table);
  return result.rows.map((r) => {
    const out: Row = {};
    for (const [k, v] of Object.entries(r)) {
      const col = cols.get(k);
      out[k] = col ? decodeValue(col, v) : v;
    }
    return out;
  });
}

function n(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v);
}

function utcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function canonicalOf(d: Date): string {
  return nowCanonical(d);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID_PREFIX_RE = /^[0-9a-f-]{1,36}$/;

// ----- Writes (service principal, engine hooks) -----

const SERVICE: DataPrincipal = Object.freeze({ kind: 'service' });
const NO_RETURN: WriteOptions = Object.freeze({ onConflict: null, resolution: null, returning: null, missingDefault: false, columns: null, single: false });

function quoted(name: string): string {
  return `"${name}"`;
}

/** The service context of this request (its `now` is the engine's request time). */
function serviceContext(fc: FnContext): Promise<AuthContext> {
  return fc.engine.context(SERVICE);
}

/** The hook context of a service write at the context's time. */
function hookContext(fc: FnContext, ctx: AuthContext): HookContext {
  return { now: ctx.now, uuid: () => fc.uuid(), principal: SERVICE };
}

// ----- Lead commands -----

async function leadSummary(fc: FnContext): Promise<string> {
  const since = `${utcDay(fc.now())}T00:00:00+00:00`;
  const [r] = await rows(
    fc,
    'leads',
    "SELECT count(*) AS total, sum(auto_score = 'high') AS high, sum(auto_score = 'medium') AS medium, sum(status = 'new') AS unreviewed FROM leads WHERE discovered_at >= ?",
    [since],
  );
  return (
    `${E.chart} TODAY'S LEAD SUMMARY\n\nTotal: ${n(r?.total)} leads\n${E.red} High Intent: ${n(r?.high)}\n${E.yellow} Medium Intent: ${n(r?.medium)}\n` +
    `${E.inbox} Unreviewed: ${n(r?.unreviewed)}\n\nCommands:\n/high ${E.dash} View high intent leads\n/stats ${E.dash} Full stats\n/digest ${E.dash} Medium lead digest`
  );
}

async function leadsHigh(fc: FnContext): Promise<string> {
  const leads = await rows(
    fc,
    'leads',
    "SELECT id, title, subreddit, source, author, discovered_at, source_url FROM leads WHERE auto_score = 'high' AND status = 'new' ORDER BY (discovered_at IS NULL) DESC, discovered_at DESC LIMIT 5",
    [],
  );
  if (leads.length === 0) return `${E.check} No unreviewed high intent leads.`;
  const nowMs = fc.now().getTime();
  let msg = `${E.red} HIGH INTENT LEADS (${leads.length} unreviewed)\n\n`;
  for (const lead of leads.map(plainLead)) {
    const timeAgo = Math.round((nowMs - new Date(str(lead.discovered_at)).getTime()) / 60000);
    const time = timeAgo < 60 ? `${timeAgo}m ago` : `${Math.round(timeAgo / 60)}h ago`;
    msg += `${E.pushpin} ${str(lead.title).slice(0, 60)}...\n`;
    msg += ` ${str(lead.subreddit) || str(lead.source)} ${E.bullet} ${time}\n`;
    msg += ` ${E.link} ${str(lead.source_url)}\n\n`;
  }
  return msg;
}

async function leadStats(fc: FnContext): Promise<string> {
  const since = canonicalOf(new Date(fc.now().getTime() - 7 * 86_400_000));
  const [t] = await rows(
    fc,
    'leads',
    "SELECT count(*) AS total, sum(auto_score = 'high') AS high, sum(auto_score = 'medium') AS medium, sum(auto_score = 'low') AS low, sum(status = 'converted') AS converted FROM leads WHERE discovered_at >= ?",
    [since],
  );
  const bySource = await rows(fc, 'leads', 'SELECT source, count(*) AS n FROM leads WHERE discovered_at >= ? GROUP BY source ORDER BY min(rowid)', [since]);
  const total = n(t?.total);
  const converted = n(t?.converted);
  return (
    `${E.chart} LEAD STATS ${E.dash} Last 7 Days\n\nTotal Leads: ${total}\n\nBy Source:\n${bySource.map((s) => ` ${str(s.source)}: ${n(s.n)}`).join('\n')}\n\n` +
    `By Score:\n ${E.red} High: ${n(t?.high)}\n ${E.yellow} Medium: ${n(t?.medium)}\n ${E.green} Low: ${n(t?.low)}\n\n` +
    `Converted: ${converted}\nConversion Rate: ${total ? Math.round((converted / total) * 100) : 0}%`
  );
}

async function leadDigest(fc: FnContext): Promise<string> {
  const leads = await rows(
    fc,
    'leads',
    "SELECT id, title, subreddit, source FROM leads WHERE auto_score = 'medium' AND status = 'new' ORDER BY (discovered_at IS NULL) DESC, discovered_at DESC LIMIT 10",
    [],
  );
  if (leads.length === 0) return 'No unreviewed medium intent leads.';
  let msg = `${E.chart} MEDIUM INTENT DIGEST ${E.dash} ${leads.length} leads\n\n`;
  leads.map(plainLead).forEach((lead, i) => {
    msg += `${i + 1}. [${str(lead.subreddit) || str(lead.source)}] ${str(lead.title).slice(0, 60)}...\n`;
  });
  msg += '\nOpen dashboard: /dashboard/leads';
  return msg;
}

async function leadKeywords(fc: FnContext): Promise<string> {
  const keywords = await rows(fc, 'lead_keywords', 'SELECT keyword, category FROM lead_keywords WHERE is_active = 1 ORDER BY category, keyword LIMIT 200', []);
  if (keywords.length === 0) return 'No active keywords.';
  const byCategory = new Map<string, string[]>();
  for (const k of keywords) {
    const category = str(k.category) || 'general';
    const list = byCategory.get(category) ?? [];
    list.push(str(k.keyword));
    byCategory.set(category, list);
  }
  const lines = [...byCategory].map(([category, list]) => `${category}: ${list.join(', ')}`);
  return `${E.key} ACTIVE KEYWORDS (${keywords.length})\n\n${lines.join('\n')}`;
}

async function leadView(fc: FnContext, id: string): Promise<string> {
  const [lead] = UUID_RE.test(id) ? (await rows(fc, 'leads', 'SELECT * FROM leads WHERE id = ? LIMIT 1', [id])).map(plainLead) : [];
  if (!lead) return `Lead ${id} not found.`;
  const keywords = Array.isArray(lead.matched_keywords) ? (lead.matched_keywords as unknown[]).map(str) : [];
  const body = str(lead.body);
  return (
    `${E.pushpin} ${str(lead.title)}\n\nSource: ${str(lead.subreddit) || str(lead.source)}\nAuthor: ${str(lead.author) || 'unknown'}\n` +
    `Score: ${str(lead.manual_score) || str(lead.auto_score)}\nStatus: ${str(lead.status)}\nKeywords: ${keywords.slice(0, 5).join(', ')}\n\n` +
    `${body ? `${body.slice(0, 500)}...` : ''}\n\n${E.link} ${str(lead.source_url)}`
  );
}

/**
 * The statements of a lead status change, for one batch: the UPDATE (SET list from the engine's updateClause, so
 * H-upd and any leads hook apply) and the lead_activity row (hookedInsert), inserted only when the lead exists.
 */
export function leadStatusStatements(fc: FnContext, ctx: AuthContext, id: string, status: string): SqlStatement[] {
  const hc = hookContext(fc, ctx);
  const set = updateClause('leads', { status }, hc);
  const activity = hookedInsert(
    'lead_activity',
    { id: fc.uuid(), lead_id: id, action: 'status_changed', details: { new_value: status, performed_by: 'telegram' }, created_at: ctx.now },
    hc,
  );
  const columns = Object.keys(activity.values);
  return [
    { sql: `UPDATE "leads" SET ${set.sql} WHERE "id" = ? RETURNING "id"`, params: [...set.params, id] },
    {
      sql: `INSERT INTO "lead_activity" (${columns.map(quoted).join(', ')}) SELECT ${columns.map(() => '?').join(', ')} WHERE EXISTS (SELECT 1 FROM "leads" WHERE "id" = ?)`,
      params: [...columns.map((c) => activity.values[c]), id],
    },
    ...activity.after,
  ];
}

/** Sets a lead's status and logs the change, both or neither; null when no lead has that id. */
async function leadStatus(fc: FnContext, id: string, status: 'contacted' | 'saved' | 'dismissed'): Promise<string | null> {
  if (!UUID_RE.test(id)) return null;
  const ctx = await serviceContext(fc);
  const [updated] = await fc.driver.batch(leadStatusStatements(fc, ctx, id, status));
  if (!updated || updated.rows.length === 0) return null;
  return `${E.check} Lead marked as ${status}.`;
}

// ----- Tender commands -----

function euros(v: unknown, none: string): string {
  return typeof v === 'number' && Number.isFinite(v) && v !== 0 ? `${E.euro}${Math.round(v).toLocaleString('en-US')}` : none;
}

function deadlineOf(v: unknown, none: string): string {
  if (typeof v !== 'string' || v === '') return none;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? none : d.toLocaleDateString('en-GB', { timeZone: 'UTC' });
}

async function countriesBy(fc: FnContext, where: string, params: SqlValue[], limit: number): Promise<Array<{ cc: string; count: number }>> {
  const list = await rows(fc, 'tenders', `SELECT country_code, count(*) AS n FROM tenders WHERE ${where} GROUP BY country_code ORDER BY count(*) DESC, min(rowid) LIMIT ?`, [...params, limit]);
  return list.map((r) => ({ cc: str(r.country_code), count: n(r.n) }));
}

async function tenderSummary(fc: FnContext): Promise<string> {
  const since = `${utcDay(fc.now())}T00:00:00+00:00`;
  const [t] = await rows(
    fc,
    'tenders',
    "SELECT count(*) AS total, sum(relevance_score >= 70) AS high, sum(relevance_score >= 40 AND relevance_score < 70) AS medium, sum(status = 'new') AS unreviewed FROM tenders WHERE discovered_at >= ?",
    [since],
  );
  const top = await countriesBy(fc, 'discovered_at >= ?', [since], 5);
  const topCountries = top.map((c) => `${flagOf(c.cc) || c.cc} ${c.cc}: ${c.count}`).join('\n');
  return (
    `${E.chart} TODAY'S TENDER SUMMARY\n\nTotal: ${n(t?.total)} tenders\n${E.green} High-score (70+): ${n(t?.high)}\n${E.yellow} Medium (40-69): ${n(t?.medium)}\n` +
    `${E.inbox} Unreviewed: ${n(t?.unreviewed)}\n\n` +
    (topCountries ? `Top countries:\n${topCountries}\n\n` : '') +
    `Commands:\n/high_tenders ${E.dash} High-score details\n/tender_stats ${E.dash} Full stats\n/tender_digest ${E.dash} Medium digest\n${E.link} ${TENDERS_URL}`
  );
}

async function tendersHigh(fc: FnContext): Promise<string> {
  const tenders = await rows(
    fc,
    'tenders',
    "SELECT id, country_code, title, buyer_name, estimated_value_eur, submission_deadline, relevance_score, portal_url FROM tenders WHERE relevance_score >= 70 AND status = 'new' ORDER BY (relevance_score IS NULL) DESC, relevance_score DESC LIMIT 5",
    [],
  );
  if (tenders.length === 0) return 'No new high-score tenders found.';
  let msg = `${E.green} TOP HIGH-SCORE TENDERS\n\n`;
  for (const t of tenders) {
    const shortId = str(t.id).substring(0, 8);
    msg += `${flagOf(t.country_code)} Score: ${n(t.relevance_score)}/100\n`;
    msg += `${E.clipboard} ${str(t.title).substring(0, 100)}\n`;
    if (str(t.buyer_name)) msg += `${E.office} ${str(t.buyer_name).substring(0, 60)}\n`;
    msg += `${E.money} ${euros(t.estimated_value_eur, E.dash)} | ${E.calendar} ${deadlineOf(t.submission_deadline, E.dash)}\n`;
    msg += `/tender_${shortId} | /interested_${shortId} | /dismiss_${shortId}\n\n`;
  }
  return msg.trim();
}

async function tenderStats(fc: FnContext): Promise<string> {
  const weekAgo = canonicalOf(new Date(fc.now().getTime() - 7 * 86_400_000));
  const [t] = await rows(fc, 'tenders', 'SELECT count(*) AS total, sum(is_relevant = 1) AS relevant, sum(discovered_at >= ?) AS week FROM tenders', [weekAgo]);
  const top = await countriesBy(fc, 'is_relevant = 1', [], 8);
  const topCountries = top.map((c) => `  ${flagOf(c.cc) || c.cc} ${c.cc}: ${c.count}`).join('\n');
  return (
    `${E.chart} TENDER STATISTICS\n\nTotal: ${n(t?.total)}\nRelevant: ${n(t?.relevant)}\nThis week: ${n(t?.week)}\n\n` +
    `Top countries (relevant):\n${topCountries || 'No data yet'}\n\n${E.link} ${TENDERS_URL}`
  );
}

async function tenderDigest(fc: FnContext): Promise<string> {
  const yesterday = canonicalOf(new Date(fc.now().getTime() - 24 * 3_600_000));
  const tenders = await rows(
    fc,
    'tenders',
    "SELECT id, country_code, title, estimated_value_eur, relevance_score FROM tenders WHERE relevance_score >= 40 AND relevance_score < 70 AND discovered_at >= ? AND status = 'new' ORDER BY relevance_score DESC LIMIT 10",
    [yesterday],
  );
  if (tenders.length === 0) return 'No medium-score tenders in the last 24 hours.';
  let msg = `${E.yellow} MEDIUM-SCORE TENDER DIGEST (24h)\n\n`;
  for (const t of tenders) {
    msg += `${flagOf(t.country_code)} ${str(t.title).substring(0, 80)}\n`;
    msg += `   Score: ${n(t.relevance_score)} | ${E.money} ${euros(t.estimated_value_eur, E.dash)}\n`;
    msg += `   /tender_${str(t.id).substring(0, 8)}\n\n`;
  }
  return msg.trim();
}

async function tenderByPrefix(fc: FnContext, prefix: string, columns: string): Promise<Row | null> {
  if (!ID_PREFIX_RE.test(prefix)) return null;
  const [t] = await rows(fc, 'tenders', `SELECT ${columns} FROM tenders WHERE substr(id, 1, ?) = ? LIMIT 1`, [prefix.length, prefix]);
  return t ?? null;
}

async function tenderView(fc: FnContext, shortId: string): Promise<string> {
  const t = await tenderByPrefix(fc, shortId, '*');
  if (!t) return `Tender ${shortId} not found.`;
  const full = str(t.id).substring(0, 8);
  const cpv = Array.isArray(t.cpv_codes) ? (t.cpv_codes as unknown[]).map(str).slice(0, 3).join(', ') : '';
  const keywords = Array.isArray(t.matched_keywords) ? (t.matched_keywords as unknown[]).map(str).slice(0, 5).join(', ') : '';
  return (
    `${E.classical} TENDER DETAILS\n\n${flagOf(t.country_code)} Country: ${str(t.country_name)}\n${E.clipboard} Title: ${str(t.title)}\n` +
    (str(t.buyer_name) ? `${E.office} Buyer: ${str(t.buyer_name)}\n` : '') +
    `${E.money} Value: ${euros(t.estimated_value_eur, 'Not specified')}\n${E.calendar} Deadline: ${deadlineOf(t.submission_deadline, 'Not specified')}\n` +
    `${E.chart} Score: ${n(t.relevance_score)}/100\n${E.label} CPV: ${cpv || 'N/A'}\n${E.key} Keywords: ${keywords || 'N/A'}\n${E.pushpin} Status: ${str(t.status)}\n\n` +
    (str(t.portal_url) ? `${E.link} ${str(t.portal_url)}\n\n` : '') +
    `/interested_${full} | /bidding_${full} | /dismiss_${full}`
  );
}

const TENDER_STATUS_MARK: Readonly<Record<string, string>> = Object.freeze({ interested: E.star, not_relevant: E.cross, bidding: E.memo, reviewed: E.eye });

async function tenderStatus(fc: FnContext, prefix: string, status: 'interested' | 'not_relevant' | 'bidding'): Promise<string> {
  const t = await tenderByPrefix(fc, prefix, 'id, title');
  if (!t) return `Tender ${prefix} not found.`;
  await fc.engine.update('tenders', { status }, [{ kind: 'cond', column: 'id', op: 'eq', negate: false, value: str(t.id) }], NO_RETURN, await serviceContext(fc));
  return `${TENDER_STATUS_MARK[status] ?? E.check} Tender marked as "${status}":\n${str(t.title).substring(0, 100)}`;
}

// ----- Command dispatch -----

/** '/<name>[_<argument>][@bot] ...' -> name and argument (lower case); the leading '/' is optional. */
export function parseCommand(text: string): { name: string; arg: string } {
  const head = (text.trim().split(/\s+/)[0] ?? '').replace(/^\//, '').replace(/@[A-Za-z0-9_]+$/, '').toLowerCase();
  const at = head.indexOf('_');
  return at < 0 ? { name: head, arg: '' } : { name: head.slice(0, at), arg: head.slice(at + 1) };
}

/** The answer text of one command. */
export async function answerCommand(fc: FnContext, text: string): Promise<string> {
  const { name, arg } = parseCommand(text);
  switch (name) {
    case 'leads':
    case 'start':
      return leadSummary(fc);
    case 'high':
      return arg === 'tenders' ? tendersHigh(fc) : arg === '' ? leadsHigh(fc) : LEAD_HELP;
    case 'stats':
      return leadStats(fc);
    case 'digest':
      return leadDigest(fc);
    case 'keywords':
      return leadKeywords(fc);
    case 'view':
      return arg ? leadView(fc, arg) : LEAD_HELP;
    case 'contact':
    case 'save': {
      if (!arg) return LEAD_HELP;
      return (await leadStatus(fc, arg, name === 'contact' ? 'contacted' : 'saved')) ?? `Lead ${arg} not found.`;
    }
    case 'dismiss': {
      if (!arg) return LEAD_HELP;
      return (await leadStatus(fc, arg, 'dismissed')) ?? tenderStatus(fc, arg, 'not_relevant');
    }
    case 'tenders':
      return tenderSummary(fc);
    case 'tender':
      if (arg === 'stats') return tenderStats(fc);
      if (arg === 'digest') return tenderDigest(fc);
      if (arg.length === 8) return tenderView(fc, arg);
      return LEAD_HELP;
    case 'interested':
      return arg ? tenderStatus(fc, arg, 'interested') : LEAD_HELP;
    case 'bidding':
      return arg ? tenderStatus(fc, arg, 'bidding') : LEAD_HELP;
    default:
      return LEAD_HELP;
  }
}

// ----- Approval buttons -----

interface CallbackQuery {
  id?: unknown;
  from?: { id?: unknown } | null;
  message?: { message_id?: unknown; chat?: { id?: unknown } | null } | null;
  data?: unknown;
}

function safeInt(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : null;
}

/** The button answer for a decide() outcome. */
export function callbackAnswer(result: { ok: true; result: DecisionResult } | { ok: false; error: DecideError } | null): { text: string; alert: boolean } {
  if (result?.ok) {
    const label = result.result.label.trim() !== '' ? result.result.label : CALLBACK_ANSWERS.done;
    return { text: label.slice(0, ANSWER_MAX_CHARS), alert: false };
  }
  if (result && result.error === 'already_decided') return { text: CALLBACK_ANSWERS.alreadyDecided, alert: false };
  if (result && result.error === 'verb_not_allowed') return { text: CALLBACK_ANSWERS.notPossible, alert: false };
  return { text: CALLBACK_ANSWERS.failed, alert: true };
}

async function answerCallback(env: OpsEnv, deps: TelegramBotDeps, callbackId: string, text: string, alert: boolean): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) {
    log('fn telegram answer skipped', { reason: 'config_missing' });
    return;
  }
  const base = (env.TELEGRAM_API_BASE || TELEGRAM_BASE).replace(/\/+$/, '');
  const payload: Record<string, unknown> = { callback_query_id: callbackId, text: text.slice(0, ANSWER_MAX_CHARS) };
  if (alert) payload.show_alert = true;
  const fetchImpl = deps.fetch ?? ((input, init) => fetch(input, init));
  try {
    const res = await fetchImpl(`${base}/bot${env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(BOT_API_TIMEOUT_MS),
    });
    if (!res.ok) log('fn telegram answer failed', { status: res.status });
    await res.body?.cancel().catch(() => undefined);
  } catch {
    log('fn telegram answer failed', { reason: 'network' });
  }
}

async function handleCallback(query: CallbackQuery, fc: FnContext, deps: TelegramBotDeps, owner: string): Promise<string> {
  const callbackId = typeof query.id === 'string' && query.id !== '' ? query.id : null;
  if (callbackId === null) return 'ignored';
  const chatId = safeInt(query.message?.chat?.id);
  if (chatId === null || String(chatId) !== owner) return 'ignored';
  const userId = safeInt(query.from?.id);
  if (userId === null || String(userId) !== owner) {
    await answerCallback(fc.env, deps, callbackId, CALLBACK_ANSWERS.notAllowed, false);
    return 'not_allowed';
  }
  const match = typeof query.data === 'string' ? CALLBACK_DATA_RE.exec(query.data) : null;
  if (!match) {
    await answerCallback(fc.env, deps, callbackId, CALLBACK_ANSWERS.unknownButton, false);
    return 'unknown_button';
  }
  let result: Awaited<ReturnType<typeof decide>> | null;
  try {
    const ports = (deps.ports ?? ((env: OpsEnv) => makePorts(env)))(fc.env);
    result = await (deps.decide ?? decide)(fc.env, ports, { channel: 'telegram', actor: `telegram:${userId}`, token: match[1], code: match[2] });
  } catch (error) {
    log('fn telegram decision failed', { error: error instanceof Error ? error.name : 'error' });
    result = null;
  }
  const answer = callbackAnswer(result);
  await answerCallback(fc.env, deps, callbackId, answer.text, answer.alert);
  return result?.ok ? 'decided' : (result?.error ?? 'failed');
}

// ----- Handler -----

function isTendersBot(request: Request): boolean {
  return /\/telegram-tenders-bot(\/|$)/.test(new URL(request.url).pathname);
}

async function sendText(fc: FnContext, deps: TelegramBotDeps, text: string): Promise<void> {
  const port = (deps.telegramText ?? ((env: OpsEnv) => makeP5Ports(env).telegramText))(fc.env);
  const sent = await port.send(text.slice(0, MESSAGE_MAX_CHARS), { disableWebPagePreview: true });
  if (!sent.ok) log('fn telegram send failed', { status: sent.status ?? undefined });
}

async function readUpdate(request: Request): Promise<Record<string, unknown> | null> {
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_UPDATE_BYTES) return null;
  const text = await request.text();
  if (encoder.encode(text).byteLength > MAX_UPDATE_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function handleTelegramBot(request: Request, fc: FnContext, deps: TelegramBotDeps = {}): Promise<Response> {
  const tenders = isTendersBot(request);
  if (request.method === 'GET') {
    const action = new URL(request.url).searchParams.get('action');
    if (action === 'digest') {
      const refused = roleGate(fc, 'STAFF', { unauthenticated: { error: 'Authentication required' }, forbidden: { error: 'Staff access required' } });
      if (refused) return refused;
      try {
        await sendText(fc, deps, tenders ? await tenderDigest(fc) : await leadDigest(fc));
      } catch (error) {
        log('fn telegram digest failed', { error: error instanceof Error ? error.name : 'error' });
        return jsonResponse(503, { error: 'Temporarily unavailable' });
      }
      return jsonResponse(200, tenders ? { ok: true } : { success: true });
    }
    return tenders ? textResponse(200, 'OK') : jsonResponse(200, { status: 'Telegram leads bot running' });
  }
  if (request.method !== 'POST') return textResponse(405, 'Method not allowed');

  if (!webhookSecretOk(request, fc.env.TELEGRAM_WEBHOOK_SECRET)) {
    log('fn telegram refused', { reason: fc.env.TELEGRAM_WEBHOOK_SECRET ? 'secret' : 'secret_not_configured' });
    return textResponse(401, 'Unauthorized');
  }
  const owner = (fc.env.TELEGRAM_CHAT_ID ?? '').trim();
  try {
    const update = await readUpdate(request);
    if (!update || owner === '') return textResponse(200, 'OK');
    const query = update.callback_query;
    if (typeof query === 'object' && query !== null) {
      const outcome = await handleCallback(query as CallbackQuery, fc, deps, owner);
      log('fn telegram callback', { outcome });
      return textResponse(200, 'OK');
    }
    const message = update.message as { text?: unknown; chat?: { id?: unknown } | null } | undefined;
    if (message && typeof message.text === 'string' && message.text.trim() !== '') {
      const chatId = safeInt(message.chat?.id);
      if (chatId === null || String(chatId) !== owner) {
        log('fn telegram ignored', { reason: 'chat' });
        return textResponse(200, 'OK');
      }
      let answer: string;
      let outcome = 'answered';
      try {
        answer = await answerCommand(fc, message.text);
      } catch (error) {
        log('fn telegram command failed', { error: error instanceof Error ? error.name : 'error' });
        answer = COMMAND_FAILED;
        outcome = 'failed';
      }
      await sendText(fc, deps, answer);
      log('fn telegram command', { outcome });
    }
    return textResponse(200, 'OK');
  } catch (error) {
    log('fn telegram failed', { error: error instanceof Error ? error.name : 'error' });
    return textResponse(200, 'OK');
  }
}

/** /functions/v1/telegram-leads-bot and /functions/v1/telegram-tenders-bot (one handler). */
export async function telegramBot(request: Request, rest: string, fc: FnContext): Promise<Response> {
  void rest;
  return handleTelegramBot(request, fc);
}
