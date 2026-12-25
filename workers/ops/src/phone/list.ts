// The calls for staff (roadmap WP 5.1): GET /api/agent/calls, shown in the RFQ inbox. The only place where a caller's
// number, name and address can be read. `caller` is
// 'website' for a call from the browser. Newest first; deleted after CALL_DAYS (upkeep.ts).

import type { PhoneCallItem, PhoneCalls } from '../../../shared/src/agent-api';
import type { Db, Row } from '../db/postgrest';

/** More are not shown. */
export const CALLS_SHOWN = 30;

type Fields = Pick<PhoneCallItem, 'id' | 'language' | 'caller' | 'name' | 'company' | 'part' | 'quantity' | 'email' | 'summary'>;
interface CallRow extends Row, Fields { source: string | null; state: string; link_state: string | null; duration_seconds: number | null; recording_object: string | null; transcript_object: string | null; created_at: string }

export async function listCalls(db: Db): Promise<PhoneCalls> {
  const rows = await db.select<CallRow>('phone_calls', {
    columns: 'id,language,caller,source,name,company,part,quantity,email,summary,state,link_state,duration_seconds,recording_object,transcript_object,created_at',
    order: [{ column: 'created_at', ascending: false }],
    limit: CALLS_SHOWN + 1,
  });
  const calls = rows.slice(0, CALLS_SHOWN).map((r): PhoneCallItem => ({
    id: r.id, at: r.created_at, state: r.state === 'done' || r.state === 'missed' ? r.state : 'open', language: r.language, caller: r.caller ?? (r.source === 'web' ? 'website' : null),
    name: r.name, company: r.company, part: r.part, quantity: r.quantity, email: r.email, link: r.link_state === null ? null : r.link_state === 'sent' ? 'sent' : 'not_sent',
    seconds: r.duration_seconds, summary: r.summary, recording: r.recording_object, notes: r.transcript_object,
  }));
  return { v: 1, ok: true, calls, more: rows.length > CALLS_SHOWN };
}
