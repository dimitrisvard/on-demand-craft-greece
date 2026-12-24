// The daily digest and the message after the quiet hours (roadmap WP 1.4).
//
//   runDailyDigest()  job 'daily-digest' of cron/schedule.ts (16:30 UTC, flag agent.daily_digest): one message with
//                     what happened since the last digest that arrived: business events, notices that waited, failed
//                     runs, messages that did not get through, and what waits for a decision now
//   releaseHeld()     every dispatcher tick (10 minutes): once the quiet hours are over, one message that names what
//                     was held
//   announceEvent()   the consumer of business events: the events that nobody else announces (order won, missed call)
//
// Rules
//   - Both read rows up to SETTLE_MS ago only, so a row that is still being written is never skipped.
//   - Counts and links only: no name, address, text, amount or request number. The labels come from rules.ts, agent
//     names from agent_runs.agent.
//   - The window starts where the last delivered digest ended (its run's output.until_ms), at most MAX_WINDOW_DAYS ago;
//     without one, a day ago. A digest that did not get through closes its run 'failed' with its counts, and the next
//     one covers its time too.
//   - Business events are counted from their table, so they appear even when no notice was written for them.
//   - A quiet day still sends a line: no message at all would look like an outage.
//   - releaseHeld() does not look at the flag's switch: when the digest is switched off, what was held still goes out.
//     When that message fails, the rows become 'failed' and the digest counts them; it is not tried every 10 minutes.

import { BUSINESS_EVENT_TYPES, type BusinessEventType } from '../../../shared/src/business/events';
import { UUID_RE } from '../../../shared/src/agent-api';
import { TELEGRAM_TEXT_MAX } from '../agents/cards/index';
import { readFlag } from '../agents/flags';
import type { Db, Row } from '../db/postgrest';
import { readAll } from '../digest/collect';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import type { BusinessEventMessageV1 } from '../queues/messages';
import { DIGEST_FLAG, NOTICE_TABLE, notifyVia } from './index';
import { DIGEST_PATHS, isQuiet, ruleFor } from './rules';

export const DIGEST_AGENT = 'daily_digest' as const;
export const MAX_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;
/** Longer than any write of a row takes (RECORD_TIMEOUT_MS, EMIT_TIMEOUT_MS). */
export const SETTLE_MS = 60_000;
const DEFAULT_ORIGIN = 'https://www.micronshub.eu';
/** Agents named in the line of failed runs. */
const NAMED_AGENTS = 5;

type Counts = Record<string, number>;
type DigestPorts = Pick<Ports, 'db' | 'telegram' | 'clock'>;

export interface DigestFacts {
  since: Date;
  until: Date;
  /** Business events by type. */
  events: Counts;
  /** Notices that waited for the digest, by type. */
  waited: Counts;
  /** Messages that did not get through, by type. */
  undelivered: Counts;
  /** Failed runs by agent. */
  failed_runs: Counts;
  /** Cards that wait for a decision now. */
  open_approvals: number;
}

/** The digest was made and did not get through; the counts go to the run. */
export class DigestNotDelivered extends Error {
  constructor(readonly counts: Counts) {
    super('digest not delivered');
    this.name = 'digest_not_delivered';
  }
}

function tally(rows: readonly Row[], column: string): Counts {
  const out: Counts = {};
  for (const r of rows) {
    const key = String(r[column] ?? 'unknown');
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

const total = (c: Counts): number => Object.values(c).reduce((a, b) => a + b, 0);

/** Largest first, then by name. */
function ranked(c: Counts): Array<[string, number]> {
  return Object.entries(c).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));
}

/** Where the last digest that arrived ended. */
export async function windowStart(db: Db, now: Date): Promise<Date> {
  const rows = await db.select<{ output: unknown }>('agent_runs', {
    columns: 'output',
    filters: [['agent', 'eq', DIGEST_AGENT], ['status', 'eq', 'succeeded']],
    order: [{ column: 'started_at', ascending: false }],
    limit: 1,
  });
  const last = Number((rows[0]?.output as { until_ms?: unknown } | null | undefined)?.until_ms);
  const t = now.getTime();
  if (!Number.isFinite(last) || last <= 0 || last > t) return new Date(t - DAY_MS);
  return new Date(Math.max(last, t - MAX_WINDOW_DAYS * DAY_MS));
}

export async function collectDigest(db: Db, since: Date, until: Date): Promise<DigestFacts> {
  const within = (column: string) => [[column, 'gte', since.toISOString()], [column, 'lt', until.toISOString()]] as const;
  const events = await readAll<Row>(db, 'business_events', 'id,type', within('created_at'));
  const notices = await readAll<Row>(db, NOTICE_TABLE, 'id,notice_type,outcome', within('created_at'));
  const failed = await readAll<Row>(db, 'agent_runs', 'id,agent', [['status', 'eq', 'failed'], ...within('finished_at')]);
  const waiting = await readAll<Row>(db, 'agent_runs', 'id,approval_token_sha256', [['status', 'eq', 'waiting_human']]);
  const known = new Set<string>(BUSINESS_EVENT_TYPES);
  return {
    since,
    until,
    events: tally(events, 'type'),
    waited: tally(notices.filter((r) => r.outcome === 'digest' && !known.has(String(r.notice_type))), 'notice_type'),
    undelivered: tally(notices.filter((r) => r.outcome === 'failed'), 'notice_type'),
    failed_runs: tally(failed, 'agent'),
    open_approvals: waiting.filter((r) => r.approval_token_sha256 !== null && r.approval_token_sha256 !== undefined).length,
  };
}

const stamp = (d: Date): string => `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** One block per dashboard page: its counts, then its link. */
function blocks(counts: Counts, origin: string): string[] {
  const pages = new Map<string, string[]>();
  // Two unknown types share one label; their numbers are added up.
  const labels = new Map<string, { path: string; n: number }>();
  for (const [type, n] of Object.entries(counts)) {
    const { label, path } = ruleFor(type);
    labels.set(label, { path, n: (labels.get(label)?.n ?? 0) + n });
  }
  const order = Object.values(DIGEST_PATHS) as string[];
  for (const [label, { path, n }] of labels) pages.set(path, [...(pages.get(path) ?? []), `${label}: ${n}`]);
  return [...pages].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)).map(([path, lines]) => [...lines, `${origin}${path}`].join('\n'));
}

function inWords(counts: Counts, name: (key: string) => string, max = Infinity): string {
  const all = ranked(counts);
  const shown = all.slice(0, max).map(([k, n]) => `${name(k)} ${n}`);
  return [...shown, ...(all.length > max ? ['others'] : [])].join(', ');
}

export function renderDigest(f: DigestFacts, siteOrigin: string | undefined): string {
  const origin = (siteOrigin || DEFAULT_ORIGIN).replace(/\/+$/, '');
  const merged: Counts = { ...f.waited };
  for (const [type, n] of Object.entries(f.events)) merged[type] = (merged[type] ?? 0) + n;
  const parts: string[] = [];
  if (f.open_approvals > 0) parts.push(`Waiting for your decision: ${f.open_approvals}\n${origin}${DIGEST_PATHS.approvals}`);
  parts.push(...blocks(merged, origin));
  if (total(f.failed_runs) > 0) parts.push(`Failed runs: ${total(f.failed_runs)} (${inWords(f.failed_runs, (a) => a, NAMED_AGENTS)})`);
  if (total(f.undelivered) > 0) parts.push(`Messages that did not reach you: ${total(f.undelivered)} (${inWords(f.undelivered, (t) => ruleFor(t).label.toLowerCase())})`);
  const head = `Daily digest\n${stamp(f.since)} to ${stamp(f.until)}`;
  let text = head;
  for (const part of parts.length ? parts : ['Nothing new.']) {
    if (text.length + part.length + 2 > TELEGRAM_TEXT_MAX) break;
    text += `\n\n${part}`;
  }
  return text;
}

export async function runDailyDigest(env: OpsEnv, ports: DigestPorts): Promise<Counts> {
  const until = new Date(ports.clock.now().getTime() - SETTLE_MS);
  const facts = await collectDigest(ports.db, await windowStart(ports.db, until), until);
  const counts: Counts = {
    until_ms: until.getTime(),
    events: total(facts.events),
    waited: total(facts.waited),
    failed_runs: total(facts.failed_runs),
    undelivered: total(facts.undelivered),
    open_approvals: facts.open_approvals,
  };
  const sent = await notifyVia(env, ports, { type: 'summary', content: { text: renderDigest(facts, env.SITE_ORIGIN) } });
  if (sent.outcome !== 'sent') throw new DigestNotDelivered(counts);
  return counts;
}

/** The number of held notices that were named in a message (or marked as not delivered). */
export async function releaseHeld(env: OpsEnv, ports: DigestPorts, now: Date): Promise<number> {
  const flag = await readFlag(env, DIGEST_FLAG);
  if (flag.enabled && isQuiet(flag.value, now)) return 0;
  const held = [['outcome', 'eq', 'held'], ['created_at', 'lt', new Date(now.getTime() - SETTLE_MS).toISOString()]] as const;
  const rows = await readAll<Row>(ports.db, NOTICE_TABLE, 'id,notice_type', held);
  if (rows.length === 0) return 0;
  const origin = (env.SITE_ORIGIN || DEFAULT_ORIGIN).replace(/\/+$/, '');
  const text = ['During your quiet hours', ...blocks(tally(rows, 'notice_type'), origin)].join('\n\n');
  const r = await notifyVia(env, ports, { type: 'summary', content: { text } });
  await ports.db.update(NOTICE_TABLE, { outcome: r.outcome === 'sent' ? 'sent' : 'failed', error: r.error ?? null }, { filters: held });
  return rows.length;
}

// ----- business events -----

/**
 * The instant events nobody else announces. rfq_received is not here: the form's message comes from
 * data-plane/rfq-notify.ts and a request from a mail from its own card, both with more to read than an event holds.
 */
const EVENT_TEXTS: Partial<Record<BusinessEventType, (m: BusinessEventMessageV1, origin: string) => string>> = {
  quote_won: (m, origin) => `Order won: a quote was accepted.\n${origin}/dashboard/requests/${m.subject_id}`,
  call_missed: (_m, origin) => `Missed call.\n${origin}${DIGEST_PATHS.leads}`,
};

/** Only while the digest is on; before that these events were silent. Once per event. */
export async function announceEvent(env: OpsEnv, ports: DigestPorts, m: BusinessEventMessageV1): Promise<string> {
  if (typeof m.event !== 'string' || !UUID_RE.test(m.event_id ?? '')) return 'bad_input';
  const text = Object.prototype.hasOwnProperty.call(EVENT_TEXTS, m.event) ? EVENT_TEXTS[m.event] : undefined;
  if (!text || !(await readFlag(env, DIGEST_FLAG)).enabled) return 'noted';
  const origin = (env.SITE_ORIGIN || DEFAULT_ORIGIN).replace(/\/+$/, '');
  const r = await notifyVia(env, ports, { type: m.event, content: { text: text(m, origin) }, subject: { type: m.subject_type, id: m.subject_id }, key: `event:${m.event_id}` });
  return r.outcome;
}
