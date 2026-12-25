// Failed calls of the public forms (roadmap WP 1.7): a counter for the weekly digest (src/digest/additions.ts).
//
//   noteFormResult()   app.ts calls it with the answer of every request; it acts only on a failed POST of
//                      create_public_rfq (table form_errors: one row per UTC day, form and reason, with a count)
//   noteFormStatus()   the same for a form with a route of its own: the non-disclosure agreement (src/routes/nda.ts)
//
// Rules
//   - Numbers only. The recorder gets the status of the answer and nothing of the request, so no address, IP, text or
//     id can reach the table or a log line.
//   - The call is recognised as the gate of WP 2.1 recognises it (isNewRfqPath), so no spelling of the path escapes.
//   - reason: 'rate_limited' (429: the limit per IP, or the one per address of public-rfq-gate.ts), 'security_check' (403:
//     only that gate answers it on this path), 'server' (5xx: our fault, or the security check could not be reached),
//     'refused' (the rest: a payload the RPC does not take, an expired sign-in). A stranger who posts nonsense counts as
//     refused too; the counter cannot tell.
//   - Bounded: at most four rows a day and form, and at most WRITES_PER_MINUTE writes a minute per isolate, because a refused call
//     (429 above all) must stay cheap. What comes on top waits in memory and goes with the next write; it is lost when the
//     isolate ends first, so during a flood the number is a lower limit.
//   - It never throws, never changes the answer and never holds it up (ctx.waitUntil, at most RECORD_TIMEOUT_MS).
//   - Not seen here: a visitor whose request never reached microns-ops (no connection, an error of microns-site; for the
//     agreement also what microns-site refuses itself: the limit per IP address and the security check), and
//     a database that is down for the counter as well.

import { REST_PREFIX } from '../../../shared/src/data/constants';
import { d1Driver } from '../../../shared/src/data/driver';
import { isNewRfqPath } from '../../../shared/src/data/query/parse-request';
import { formatLogLine } from '../../../shared/src/http/log';
import { bounded } from '../business/events';
import { LOG_PREFIX } from '../env';

export const FORM_ERRORS_TABLE = 'form_errors';
export const QUOTE_FORM = 'quote';
export const NDA_FORM = 'nda';
export type CountedForm = typeof QUOTE_FORM | typeof NDA_FORM;
export const FORM_ERROR_REASONS = ['refused', 'rate_limited', 'security_check', 'server'] as const;
export type FormErrorReason = (typeof FORM_ERROR_REASONS)[number];

export const WRITES_PER_MINUTE = 10;
export const RECORD_TIMEOUT_MS = 3_000;
const MINUTE_MS = 60_000;

const UPSERT = `INSERT INTO "${FORM_ERRORS_TABLE}" ("day", "form", "reason", "count") VALUES (?, ?, ?, ?) `
  + 'ON CONFLICT ("day", "form", "reason") DO UPDATE SET "count" = "count" + excluded."count"';

/** Per isolate: writes of the current minute, and what waits for the next one (key '<day> <form> <reason>'). */
let minute = 0;
let writes = 0;
const waiting = new Map<string, number>();

/** Empties the per-isolate state (tests). */
export function resetFormErrors(): void {
  minute = 0;
  writes = 0;
  waiting.clear();
}

/** The reason of a failed answer, or null for a good one. */
export function formErrorReason(status: number): FormErrorReason | null {
  if (status >= 200 && status < 300) return null;
  if (status === 429) return 'rate_limited';
  if (status === 403) return 'security_check';
  return status >= 500 ? 'server' : 'refused';
}

const add = (key: string, n: number): void => void waiting.set(key, (waiting.get(key) ?? 0) + n);

async function flush(db: D1Database): Promise<void> {
  const due = [...waiting];
  waiting.clear();
  try {
    await d1Driver(db).batch(due.map(([key, n]) => {
      const [day, form, reason] = key.split(' ');
      return { sql: UPSERT, params: [day, form, reason, n] };
    }));
  } catch {
    // They go with the next write (four keys a day and form at most, so an outage collects next to nothing).
    for (const [key, n] of due) add(key, n);
    console.error(formatLogLine(LOG_PREFIX, 'form error not counted', { forms: [...new Set(due.map(([key]) => key.split(' ')[1]))].join(',') }));
  }
}

export function noteFormResult(env: { DB?: D1Database }, ctx: Pick<ExecutionContext, 'waitUntil'>, method: string, pathname: string, status: number, now: Date = new Date()): void {
  if (method !== 'POST' || !pathname.startsWith(REST_PREFIX) || !isNewRfqPath(pathname.slice(REST_PREFIX.length))) return;
  noteFormStatus(env, (p) => ctx.waitUntil(p), QUOTE_FORM, status, now);
}

export function noteFormStatus(env: { DB?: D1Database }, waitUntil: (p: Promise<unknown>) => void, form: CountedForm, status: number, now: Date = new Date()): void {
  const reason = formErrorReason(status);
  if (!reason) return;
  try {
    const db = env.DB;
    if (!db) return;
    add(`${now.toISOString().slice(0, 10)} ${form} ${reason}`, 1);
    const current = Math.floor(now.getTime() / MINUTE_MS);
    if (current !== minute) {
      minute = current;
      writes = 0;
    }
    if (writes >= WRITES_PER_MINUTE) return;
    writes += 1;
    waitUntil(bounded(flush(db), undefined, RECORD_TIMEOUT_MS));
  } catch {
    /* the counter never matters more than the answer */
  }
}
