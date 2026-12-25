// Tells staff and the customer about a reorder (roadmap WP 8.1): the messages of a new request (data-plane/rfq-notify.ts),
// marked "Reorder of <number>: please quote fast".
//
// Rules
//   - They go out before the files are copied: copying can take longer than the runtime gives the work after an answer.
//   - reorders.notified_at is set once the mail to staff was accepted. A row without it is taken up again by the dispatcher
//     (sendMissedNotices), until NOTICE_GIVE_UP_MS. The mails carry an idempotency key per request that the provider keeps
//     for 24 hours, so a repeat inside that time sends nothing twice.
//   - Not gated: the request exists, with the flag off, too.

import type { SqlDriver } from '../../../shared/src/data/types';
import { notifyNewRfq, type NotifyEnv } from '../data-plane/rfq-notify';
import type { Db } from '../db/postgrest';
import type { MailerPort } from '../ports/index';

/** The run that follows the click has ended by then. */
export const NOTICE_WAIT_MS = 2 * 60_000;
export const NOTICE_GIVE_UP_MS = 20 * 3_600_000;
export const NOTICES_PER_TICK = 5;

export interface NoticeDeps { env: NotifyEnv; driver: SqlDriver; db: Db; mailer: MailerPort }
export interface NoticeOf { id: string; rfq_id: string; order_number: string | null; language: string | null }

/** True when staff have the mail. */
export async function announceReorder(deps: NoticeDeps, r: NoticeOf, now: Date): Promise<boolean> {
  const sent = await notifyNewRfq(deps, r.rfq_id, { language: r.language ?? undefined, reorder_of: r.order_number ?? 'an earlier order' });
  if (sent.admin !== 'sent') return false;
  await deps.db.update('reorders', { notified_at: now.toISOString() }, { filters: [['id', 'eq', r.id]] });
  return true;
}

/** Dispatcher job: reorders staff were not told about. */
export async function sendMissedNotices(deps: Omit<NoticeDeps, 'driver'> & { driver: SqlDriver | null }, now: Date): Promise<number> {
  const { driver } = deps;
  if (!driver) return 0;
  const rows = await deps.db.select<{ id: string; rfq_id: string | null; order_number: string | null; language: string | null }>('reorders', {
    columns: 'id,rfq_id,order_number,language',
    filters: [['notified_at', 'is', null], ['created_at', 'gte', new Date(now.getTime() - NOTICE_GIVE_UP_MS).toISOString()], ['created_at', 'lt', new Date(now.getTime() - NOTICE_WAIT_MS).toISOString()]],
    order: [{ column: 'created_at', ascending: true }], limit: 100,
  });
  let sent = 0;
  for (const r of rows.filter((x) => x.rfq_id !== null).slice(0, NOTICES_PER_TICK)) if (await announceReorder({ ...deps, driver }, { ...r, rfq_id: String(r.rfq_id) }, now)) sent++;
  return sent;
}
