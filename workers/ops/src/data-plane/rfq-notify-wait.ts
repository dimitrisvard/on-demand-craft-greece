// When the messages about a new request go out (browser test of 28 December 2026, step 2.1). The quote form creates the
// request first and uploads its files one after another afterwards, so a mail sent at once can only repeat what the visitor
// attached, not what arrived. notifyWhenReady() decides:
//
//   no file was attached   the messages go out at once (rfq-notify.ts), as before
//   files were attached    they wait until all of them are stored, and go out right after the last one: this module sees the
//                          rows the form writes to rfq_files (fileStored)
//   the visitor goes on    the upload page says so (functions/rfq-uploads.ts, uploadsEnded): the messages go out and name what
//   without a failed file  is missing
//   nothing is heard       a delayed message of the queue agent-events (type rfq-notice) looks FIRST_LOOK_S after the request, so
//                          a visitor who closes the tab gets the mail too. While files are still coming in it looks again,
//                          until MAX_WAIT_MS; then the messages go out and name what is missing
//
// Exactly once
//   - One agent_runs row per request (agent rfq_notice, key = RFQ id). Whoever sends claims it first, in one UPDATE, so of
//     the last file and the queue message only one sends. The row holds no address, only the language and whether the
//     visitor was signed in.
//   - A mail provider that is busy or does not answer: the row stays open and the queue message tries the mails again. The
//     Telegram message went out with the first try and said so (`told`), so it is not repeated.
//   - A sender that dies on the way leaves a claim that is void after CLAIM_MS: the queue message takes over. The mails keep
//     their idempotency key per request, so what the first one did send is not sent again.
//   - The queue message is sent before the row is written: there is no moment in which nothing would remember the mail.
//     Without the queue (not bound, or it refuses) the messages go out at once and claim nothing about missing files.
//   - Files of requests that do not wait (made by staff, by e-mail, long done) cost one read and send nothing.

import { filesNotStored } from '../../../shared/src/business/request-facts';
import { RECENT_RFQ_WINDOW_MS } from '../../../shared/src/data/constants';
import type { SqlDriver } from '../../../shared/src/data/types';
import { formatLogLine } from '../../../shared/src/http/log';
import { closeRun, EMPTY_USAGE, openRun } from '../agents/runs';
import type { Db } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { MailerPort } from '../ports/index';
import type { AgentEventV1 } from '../queues/messages';
import { loadRfq, notifyNewRfq, type NotifyEnv, type StoredFile, type SubmitHints } from './rfq-notify';

export const NOTICE_AGENT = 'rfq_notice' as const;
/** No file for this long: the upload is not going on any more. The largest file of the form (50 MB) needs as long with a slow
 *  line (1 Mbit/s), and its row comes at the end only; a mail that calls it missing meanwhile would be wrong. */
export const QUIET_MS = 7 * 60_000;
/** First look after a request whose files were announced. */
export const FIRST_LOOK_S = QUIET_MS / 1000;
export const NEXT_LOOK_S = 2 * 60;
/** Between two looks once the wait for files is over: only an outage (mail provider, database) is waited for then. */
export const SLOW_LOOK_S = 15 * 60;
/** The messages go out after this time, whatever is missing: a visitor's files are not taken any more then. */
export const MAX_WAIT_MS = RECENT_RFQ_WINDOW_MS;
export const CLAIM_MS = 2 * 60_000;
/** A run that cannot be finished is given up; every try before has sent what it could. */
const GIVE_UP_MS = 6 * 3_600_000;
/** More rows than any public request may have (MAX_PUBLIC_RFQ_FILES). */
const FILES_READ = 200;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NoticeMessage = Extract<AgentEventV1, { type: 'rfq-notice' }>;

export interface WaitDeps {
  env: NotifyEnv & Pick<OpsEnv, 'AGENT_EVENTS'>;
  driver: SqlDriver;
  db: Db;
  mailer: MailerPort;
  fetch?: typeof fetch;
  now?(): Date;
}

/** waiting: files are missing and nobody has to act; again: look once more later; sent: the messages are out;
 *  done: nothing (more) to do. */
export type NoticeOutcome = 'waiting' | 'again' | 'sent' | 'done';

const nowOf = (d: WaitDeps): Date => d.now?.() ?? new Date();

function failed(step: string, rfqId: string): void {
  console.error(formatLogLine(LOG_PREFIX, 'rfq notice failed', { step, rfq_id: rfqId }));
}

async function later(d: WaitDeps, m: Omit<NoticeMessage, 'v' | 'type'>, delaySeconds: number): Promise<boolean> {
  if (!d.env.AGENT_EVENTS) return false;
  try {
    await d.env.AGENT_EVENTS.send({ v: 1, type: 'rfq-notice', ...m }, { contentType: 'json', delaySeconds });
    return true;
  } catch {
    return false;
  }
}

/** The row that waits. It can be claimed once it has its output, so nobody sends in the wrong language in between; an
 *  output that is there (a claim, a result) stays. */
async function remember(d: WaitDeps, m: Omit<NoticeMessage, 'v' | 'type'>, told = false): Promise<void> {
  const run = await openRun(d.db, { agent: NOTICE_AGENT, trigger: 'queue', idempotency_key: m.rfq_id, subject_type: 'rfq', subject_id: m.rfq_id });
  await d.db.update('agent_runs', { output: { language: m.language, anonymous: m.anonymous, ...(told ? { told: 1 } : {}) } }, { filters: [['id', 'eq', run.run_id], ['output', 'is', null]] });
}

/** For a request that was just created: sends its messages now, or arranges that they follow its files. */
export async function notifyWhenReady(d: WaitDeps, rfqId: string, hints: SubmitHints): Promise<void> {
  const rfq = await loadRfq(d.driver, rfqId).catch(() => null);
  // A request that cannot be read now is one for the queue message, too.
  const attached = rfq ? rfq.parts.some((p) => p.files.length > 0) : true;
  const m = { rfq_id: rfqId, language: hints.language ?? null, anonymous: hints.anonymous === true, since: nowOf(d).getTime() };
  if (!attached || !(await later(d, m, FIRST_LOOK_S))) {
    const sent = await notifyNewRfq(d, rfqId, hints);
    if (attached || !sent.retry || !(await later(d, m, NEXT_LOOK_S))) return;
    await remember(d, m, sent.telegram !== 'failed').catch(() => failed('wait', rfqId));
    return;
  }
  try {
    await remember(d, m);
    await sendIfReady(d, rfqId, 'file'); // the files may have been faster than the row
  } catch {
    failed('wait', rfqId); // the queue message does it
  }
}

/** The run of a request that still waits, or null. */
async function waitingRun(d: WaitDeps, rfqId: string): Promise<{ id: string } | null> {
  const { rows } = await d.driver.all({ sql: 'SELECT "id" FROM "agent_runs" WHERE "agent" = ? AND "idempotency_key" = ? AND "status" = \'running\'', params: [NOTICE_AGENT, rfqId] });
  return rows[0] ? { id: String(rows[0].id) } : null;
}

interface Remembered { language?: unknown; anonymous?: unknown; told?: unknown }

async function claim(d: WaitDeps, runId: string): Promise<Remembered | null> {
  const at = nowOf(d).getTime();
  const { rows } = await d.driver.all({
    sql: 'UPDATE "agent_runs" SET "output" = json_set("output", \'$.claimed_ms\', ?) WHERE "id" = ? AND "status" = \'running\' '
      + 'AND "output" IS NOT NULL AND coalesce(json_extract("output", \'$.claimed_ms\'), 0) < ? RETURNING "output"',
    params: [at, runId, at - CLAIM_MS],
  });
  return rows[0] ? (JSON.parse(String(rows[0].output)) as Remembered) : null;
}

/** Sends the messages of a waiting request when its files are there. When they are not, it depends on who asks: a `file` that was
 *  stored waits for the others, the `timer` until the wait is over, and the `visitor` has said that no more follow. */
async function sendIfReady(d: WaitDeps, rfqId: string, by: 'file' | 'timer' | 'visitor'): Promise<NoticeOutcome> {
  const run = await waitingRun(d, rfqId);
  if (!run) return 'done';
  const rfq = (await d.driver.all({ sql: 'SELECT "parts_details", "created_at" FROM "rfqs" WHERE "id" = ?', params: [rfqId] })).rows[0];
  if (!rfq) {
    await closeRun(d.db, run.id, { status: 'skipped', error: 'request_gone' }, EMPTY_USAGE);
    return 'done';
  }
  const rows = (await d.driver.all({ sql: `SELECT "id", "file_name", "part_id", "created_at" FROM "rfq_files" WHERE "rfq_id" = ? ORDER BY "created_at", "id" LIMIT ${FILES_READ}`, params: [rfqId] })).rows;
  const stored: StoredFile[] = rows.map((f) => ({ id: String(f.id), name: String(f.file_name ?? ''), part_id: typeof f.part_id === 'string' ? f.part_id : null }));
  const missing = filesNotStored(typeof rfq.parts_details === 'string' ? JSON.parse(rfq.parts_details) : rfq.parts_details, stored);
  const now = nowOf(d).getTime();
  const created = Date.parse(String(rfq.created_at));
  const age = now - created;
  if (missing.length > 0 && by !== 'visitor') {
    if (by === 'file') return 'waiting';
    const last = Math.max(created, ...rows.map((f) => Date.parse(String(f.created_at)) || 0));
    if (age < MAX_WAIT_MS && now - last < QUIET_MS) return 'again';
  }
  const said = await claim(d, run.id);
  if (!said) return age < GIVE_UP_MS ? 'again' : 'done'; // somebody else is sending; the row says when that is over
  const sent = await notifyNewRfq(d, rfqId, { language: typeof said.language === 'string' ? said.language : undefined, anonymous: said.anonymous === true, told: said.told === 1, uploads: { stored, missing } });
  if (sent.admin === 'skipped') return age < GIVE_UP_MS ? 'again' : 'done'; // the request could not be read: nothing went out
  if (sent.retry && age < GIVE_UP_MS) {
    // Staff were told in Telegram: the next attempt repeats the mails only.
    if (sent.telegram !== 'failed') await d.driver.all({ sql: 'UPDATE "agent_runs" SET "output" = json_set("output", \'$.told\', 1) WHERE "id" = ? AND "status" = \'running\' RETURNING "id"', params: [run.id] });
    return 'again';
  }
  const ok = sent.admin !== 'failed' && sent.customer !== 'failed';
  await closeRun(d.db, run.id, { status: ok ? 'succeeded' : 'failed', ...(ok ? {} : { error: 'mail_not_sent' }), output: { files: stored.length, missing: missing.length, admin: sent.admin, customer: sent.customer } }, EMPTY_USAGE);
  return 'sent';
}

/** After a row was written to rfq_files (app.ts): the last file of a waiting request sends its messages. Never throws. */
export async function fileStored(d: WaitDeps, request: Request): Promise<void> {
  try {
    const body = (await request.json()) as unknown;
    const ids = (Array.isArray(body) ? body : [body]).map((f) => (f as { rfq_id?: unknown } | null)?.rfq_id);
    for (const id of new Set(ids)) if (typeof id === 'string' && UUID_RE.test(id)) await sendIfReady(d, id.toLowerCase(), 'file');
  } catch {
    failed('file', '-');
  }
}

/** The visitor went on without the files that failed (functions/rfq-uploads.ts). Never throws. */
export async function uploadsEnded(d: WaitDeps, rfqId: string): Promise<void> {
  try {
    await sendIfReady(d, rfqId, 'visitor');
  } catch {
    failed('ended', rfqId); // the queue message does it
  }
}

/** The queue message: looks at the request, and comes back to it while files are on the way. A thrown error retries it; on
 *  the last attempt a new message follows, so a database that is down for a while costs nobody the mail. */
export async function lookAtFiles(d: WaitDeps, m: NoticeMessage, last = false): Promise<NoticeOutcome | 'bad_input'> {
  if (!UUID_RE.test(m.rfq_id ?? '')) return 'bad_input';
  let outcome: NoticeOutcome;
  try {
    await remember(d, m);
    outcome = await sendIfReady(d, m.rfq_id, 'timer');
  } catch (error) {
    if (!last || !(nowOf(d).getTime() - m.since < GIVE_UP_MS)) throw error;
    failed('look', m.rfq_id);
    outcome = 'again';
  }
  const { rfq_id, language, anonymous, since } = m;
  const delay = nowOf(d).getTime() - since > MAX_WAIT_MS ? SLOW_LOOK_S : NEXT_LOOK_S;
  if (outcome === 'again' && !(await later(d, { rfq_id, language, anonymous, since }, delay))) throw new Error('rfq notice: queue not available');
  return outcome;
}
