// Stuck items of the ops digest (PHASE5_SPEC §6.6; AGENTS.md §3.6 step `stuck`; D-18).
//
// Rules
//   - Point in time (read when the digest runs): agent_runs 'running' or 'waiting_human' that started more than
//     48 h before `now`; quote_workflows in 'awaiting_approval'. Not stale: a draft that waits for the owner's yes
//     (mayWait; it has 7 days, and the "Needs you" list names the oldest approval). Q12b counts it still;
//     scripts/roadmap/digest-figures.v2.sql has the rule of today.
//   - Week-bound (the reported window, same rules as scripts/phase5/parity.sql Q12b): final failures of the queue
//     consumers = agent_runs with status 'failed' that a queue consumer finishes: every run with trigger 'queue',
//     and the runs of QUEUE_FINISHED_AGENTS (the dispatcher opens them with trigger 'cron', the scrapes consumer
//     closes them). Each consumer records its final failure there, so no Cloudflare API credential is needed.
//     cad_jobs enqueued in the week that ended 'failed', 'timed_out' or 'dead_letter'.
//   - Lists keep at most STUCK_LIST_MAX entries (oldest first) with ids and times only; counts cover every row.

import type { Db, Row } from '../db/postgrest';
import { readAll, type DigestWindow } from './collect';

export const STALE_AFTER_MS = 48 * 3_600_000;
export const STUCK_LIST_MAX = 20;
export const CAD_FAILED_STATUSES = ['failed', 'timed_out', 'dead_letter'] as const;
/** Agents whose runs the dispatcher opens with trigger 'cron' and the scrapes queue consumer finishes. */
export const QUEUE_FINISHED_AGENTS: readonly string[] = ['growth.hn', 'growth.reddit', 'growth.xometry'];

/** A failed run counts as a queue final failure when a queue consumer finishes runs of its kind. */
export function isQueueFinalFailure(r: { agent?: unknown; trigger?: unknown; status?: unknown }): boolean {
  return r.status === 'failed' && (r.trigger === 'queue' || QUEUE_FINISHED_AGENTS.includes(String(r.agent)));
}

/** Cards that wait for something in the real world (a parcel on its way), not for an answer that is overdue. */
export const WAITS_BY_NATURE: readonly string[] = ['order_status'];

/** A card that may wait longer than STALE_AFTER_MS: a drafted text (src/drafts/) or one of WAITS_BY_NATURE. A run whose
 *  decision died is 'running' and does count. */
export function mayWait(r: { agent?: unknown; status?: unknown }): boolean {
  return r.status === 'waiting_human' && (r.agent === 'drafts' || WAITS_BY_NATURE.includes(String(r.agent)));
}

export interface StuckReport {
  as_of: string;
  stale_runs: { count: number; items: Array<{ run_id: string; agent: string; status: string; started_at: string }> };
  quotes_awaiting_approval: { count: number; items: Array<{ quote_workflow_id: string; rfq_id: string; since: string }> };
  queue_failures: Record<string, number>;
  cad_failed: number;
}

function byTime<T>(key: (x: T) => string): (a: T, b: T) => number {
  return (a, b) => Date.parse(key(a)) - Date.parse(key(b));
}

export async function collectStuck(db: Db, w: DigestWindow, now: Date): Promise<StuckReport> {
  const staleBefore = new Date(now.getTime() - STALE_AFTER_MS).toISOString();
  const stale = await readAll<Row>(db, 'agent_runs', 'id,agent,status,started_at', [
    ['status', 'in', ['running', 'waiting_human']],
    ['started_at', 'lt', staleBefore],
  ]);
  const staleItems = stale
    .filter((r) => !mayWait(r))
    .map((r) => ({ run_id: String(r.id), agent: String(r.agent), status: String(r.status), started_at: String(r.started_at) }))
    .sort(byTime((x) => x.started_at));

  const awaiting = await readAll<Row>(db, 'quote_workflows', 'id,rfq_id,updated_at', [['status', 'eq', 'awaiting_approval']]);
  const awaitingItems = awaiting
    .map((r) => ({ quote_workflow_id: String(r.id), rfq_id: String(r.rfq_id), since: String(r.updated_at) }))
    .sort(byTime((x) => x.since));

  // every failed run of the week (one paged read; PostgREST filters are AND-ed), then the consumer rule above
  const failed = await readAll<Row>(db, 'agent_runs', 'id,agent,trigger,status', [
    ['status', 'eq', 'failed'],
    ['started_at', 'gte', w.start],
    ['started_at', 'lt', w.end],
  ]);
  const queue_failures: Record<string, number> = {};
  for (const r of failed) if (isQueueFinalFailure(r)) queue_failures[String(r.agent)] = (queue_failures[String(r.agent)] ?? 0) + 1;

  const cad = await readAll<Row>(db, 'cad_jobs', 'id', [
    ['status', 'in', [...CAD_FAILED_STATUSES]],
    ['enqueued_at', 'gte', w.start],
    ['enqueued_at', 'lt', w.end],
  ]);

  return {
    as_of: now.toISOString(),
    stale_runs: { count: staleItems.length, items: staleItems.slice(0, STUCK_LIST_MAX) },
    quotes_awaiting_approval: { count: awaitingItems.length, items: awaitingItems.slice(0, STUCK_LIST_MAX) },
    queue_failures: Object.fromEntries(Object.entries(queue_failures).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    cad_failed: cad.length,
  };
}
