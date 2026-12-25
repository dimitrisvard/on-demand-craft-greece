// What is left to do after calls (roadmap WP 5.1), every tick of cron/dispatcher.ts (10 minutes), also with the flag
// agent.voice off:
//
//   lost          a call that never reached the assistant (the caller hung up first), or whose object stopped: closed as
//                 missed, with the alert
//   refused       an audio object of a call without a yes (it was taken back while the row could not be written): deleted
//   recordings    a finished recording that was not fetched, or not deleted at the telephone service: tried again for
//                 FETCH_DAYS, then only deleted there
//   retention     decision D-6: the recording after RECORDING_DAYS, the notes and the row after CALL_DAYS. The files go
//                 first; rpc phone_cleanup deletes only rows without files. A lifecycle rule of the bucket for both
//                 prefixes is the second line (docs/rebuild/OWNER-TASKS.md)
//
// Each part and each row alone: a failure does not stop the others; the next tick tries it again.

import { formatLogLine } from '../../../shared/src/http/log';
import type { Row } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { missCall } from './finish';
import { voiceAccount } from './number';
import { CALL_DAYS, dropAudio, keepRecording, RECORDING_DAYS, recordingApi } from './recording';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A call that was not connected after this long rang in vain. */
export const RINGING_MS = 3 * MINUTE;
/** Longer than the longest call (number.ts voiceSettings: 30 minutes). */
export const TALKING_MS = 45 * MINUTE;
export const FETCH_DAYS = 3;
const BATCH = 50;

interface OldCall extends Row { id: string; call_sid: string; recording_sid: string | null; recording_object: string | null; transcript_object: string | null }
const FILES = 'id,call_sid,recording_sid,recording_object,transcript_object';

export interface UpkeepReport { lost: number; recordings: number; files_deleted: number; calls_deleted: number }

export async function phoneUpkeep(env: OpsEnv, ports: Pick<Ports, 'db' | 'clock' | 'telegram'>, now: Date, fetchImpl?: typeof fetch): Promise<UpkeepReport> {
  const { db } = ports;
  const r: UpkeepReport = { lost: 0, recordings: 0, files_deleted: 0, calls_deleted: 0 };
  let failures = 0;
  const attempt = async (what: string, id: string, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch {
      failures++;
      console.error(formatLogLine(LOG_PREFIX, 'phone upkeep failed', { what, call_id: id }));
    }
  };
  const before = (ms: number): string => new Date(now.getTime() - ms).toISOString();

  for (const [state, age, reason] of [['ringing', RINGING_MS, 'not_connected'], ['talking', TALKING_MS, 'lost']] as const) {
    const rows = await db.select<Row & { id: string }>('phone_calls', { columns: 'id', filters: [['state', 'eq', state], ['created_at', 'lt', before(age)]], limit: BATCH });
    for (const row of rows) await attempt('lost', row.id, async () => { if (await missCall({ env, ports }, row.id, reason, [state])) r.lost++; });
  }

  const refused = await db.select<OldCall>('phone_calls', { columns: FILES, filters: [['recording_object', 'gte', 'phone-'], ['recording_consent', 'in', ['no', 'unclear']]], limit: BATCH });
  for (const row of refused) await attempt('refused recording', row.id, async () => {
    if (!env.PRIVATE_FILES) throw new Error('private files not configured');
    await dropAudio({ env, db }, row.id);
    r.files_deleted++;
  });

  const account = voiceAccount(env);
  if (account) {
    // recording_sid is emptied when nothing is left at the telephone service.
    const open = await db.select<OldCall>('phone_calls', { columns: FILES, filters: [['recording_sid', 'gte', 'RE'], ['ended_at', 'lt', before(5 * MINUTE)], ['created_at', 'gte', before(FETCH_DAYS * DAY)]], order: [{ column: 'created_at', ascending: false }], limit: BATCH });
    for (const row of open) await attempt('recording', row.id, async () => {
      await keepRecording({ env, db, ...(fetchImpl ? { fetch: fetchImpl } : {}) }, row.call_sid, row.recording_sid as string);
      r.recordings++;
    });
    const late = await db.select<OldCall>('phone_calls', { columns: FILES, filters: [['recording_sid', 'gte', 'RE'], ['created_at', 'lt', before(FETCH_DAYS * DAY)]], limit: BATCH });
    for (const row of late) await attempt('late recording', row.id, async () => {
      // A copy that was written but never named on the row.
      if (row.recording_object === null) await dropAudio({ env, db }, row.id);
      await recordingApi(account, fetchImpl).remove(row.call_sid, row.recording_sid as string);
      await db.update('phone_calls', { recording_sid: null }, { filters: [['id', 'eq', row.id]] });
    });
  }

  for (const [column, days] of [['recording_object', RECORDING_DAYS], ['transcript_object', CALL_DAYS]] as const) {
    const rows = await db.select<OldCall>('phone_calls', { columns: FILES, filters: [[column, 'gte', 'phone-'], ['created_at', 'lt', before(days * DAY)]], limit: BATCH });
    for (const row of rows) await attempt(column, row.id, async () => {
      if (!env.PRIVATE_FILES) throw new Error('private files not configured');
      await env.PRIVATE_FILES.delete(row[column] as string);
      await db.update('phone_calls', { [column]: null }, { filters: [['id', 'eq', row.id]] });
      r.files_deleted++;
    });
  }
  r.calls_deleted = Number((await db.rpc<{ calls_deleted?: number }>('phone_cleanup', { p_now: now.toISOString() }))?.calls_deleted ?? 0);
  // The dispatcher names the job in its report.
  if (failures > 0) throw new Error(`phone upkeep: ${failures} failed`);
  return r;
}
