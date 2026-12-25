// The end of a call (roadmap WP 5.1): its row, the notes in the private bucket, the lead, the event and the message.
//
//   finishCall(d, id, facts)   the call was held (src/do/phone-call.ts)
//   noteRefused(d, id, reason) the event of a call that was refused; phone_call_begin has written its row
//   missCall(d, id, reason)    nobody talked to the assistant
//   announce(...)              the Telegram message, once per call (notify rules call_received and call_missed)
//
// Rules
//   - Both may run again: only the first changes the row, the lead and the event have a key, and the message too while
//     the digest is on. finishCall() throws when the row or the notes could not be written, so that it is tried again.
//   - The row names the notes before they are written, so that retention (upkeep.ts) finds them whatever fails afterwards.
//   - Without a yes that still holds, no audio object survives finishCall().
//   - The message names the masked number, the language, minutes and the state of the link: no name, address, company or
//     word of the call. Everything else is in the RFQ inbox, where staff are signed in.
//   - lead_attribution (channel phone) and the event call_received only for a caller who asked something or gave
//     details. A missed call is the event call_missed.

import { eventKey } from '../../../shared/src/business/events';
import { formatLogLine } from '../../../shared/src/http/log';
import { emitEvent } from '../business/events';
import { recordAttribution } from '../business/records';
import type { Row } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { notifyVia } from '../notify/index';
import { NOTIFY_RULES } from '../notify/rules';
import type { Ports } from '../ports/index';
import { factsOf, type CallState, type EndReason } from './conversation';
import { isPhoneLang, maskNumber, PHONE_LANG_NAMES } from './number';
import { dropAudio, transcriptObject } from './recording';

export interface FinishDeps {
  env: OpsEnv;
  ports: Pick<Ports, 'db' | 'clock' | 'telegram'>;
}

export interface CallRow extends Row {
  id: string;
  call_sid: string;
  number_key: string;
  caller: string | null;
  /** 'web': from the browser. */
  source?: string | null;
  language: string;
  state: string;
}
export const CALL_COLUMNS = 'id,call_sid,number_key,caller,source,language,state';

const REASONS: Readonly<Record<EndReason, string>> = {
  goodbye: 'the caller said goodbye',
  silence: 'nobody spoke',
  longest_time: 'the longest time was reached',
  hung_up: 'the caller hung up',
  assistant_failed: 'the assistant could not answer',
  session_failed: 'the connection to the assistant failed',
  not_connected: 'the caller hung up before the assistant spoke',
  hour_limit: 'too many calls in this hour',
  not_available: 'the assistant was not available',
  lost: 'the assistant stopped without an end of the call',
};

export interface Announcement {
  type: 'call_received' | 'call_missed';
  caller: string | null;
  source?: string | null;
  language: string;
  reason: EndReason;
  seconds?: number;
  link?: CallState['link'];
  questions?: number;
  /** Same key: one message while the digest is on. */
  key: string;
  call_id?: string;
}

/** Pure. */
export function announcement(a: Announcement, origin: string): string {
  const minutes = a.seconds === undefined ? '' : `, ${Math.max(1, Math.round(a.seconds / 60))} min`;
  const from = `From ${a.source === 'web' ? 'the website (browser call)' : maskNumber(a.caller)}, ${isPhoneLang(a.language) ? PHONE_LANG_NAMES[a.language] : 'unknown language'}${minutes}.`;
  const link = a.link === 'sent' ? ' Upload link sent.' : a.link === 'not_sent' ? ' The upload link could not be sent.' : '';
  return [
    a.type === 'call_missed' ? `Missed call: ${REASONS[a.reason]}.` : 'Call answered by the phone assistant.',
    from,
    ...(a.type === 'call_received' || a.questions ? [`Questions: ${a.questions ?? 0}.${link}`] : link ? [link.trim()] : []),
    `${origin}${NOTIFY_RULES[a.type].path}`,
  ].join('\n');
}

export async function announce(d: FinishDeps, a: Announcement): Promise<void> {
  try {
    const origin = (d.env.SITE_ORIGIN || 'https://www.micronshub.eu').replace(/\/+$/, '');
    await notifyVia(d.env, d.ports, { type: a.type, content: { text: announcement(a, origin) }, ...(a.call_id ? { subject: { type: 'call', id: a.call_id } } : {}), key: a.key });
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'call not announced', { type: a.type }));
  }
}

export async function finishCall(d: FinishDeps, row: CallRow, s: CallState, seconds: number): Promise<void> {
  const f = factsOf(s);
  const { db } = d.ports;
  let object: string | null = null;
  if (s.lines.length > 0 && d.env.PRIVATE_FILES) {
    object = transcriptObject(row.id);
    await db.update('phone_calls', { transcript_object: object }, { filters: [['id', 'eq', row.id]] });
    await d.env.PRIVATE_FILES.put(object, f.transcript, { httpMetadata: { contentType: 'text/plain; charset=utf-8' } });
  }
  const text = (v: string | undefined): string | null => (v ? v : null);
  const written = await db.update('phone_calls', {
    state: f.state, reason: f.reason, language: s.lang, summary: f.summary, transcript_object: object, questions: s.questions.length, duration_seconds: Math.max(0, Math.round(seconds)),
    name: text(s.details.name), company: text(s.details.company), part: text(s.details.part), quantity: text(s.details.quantity), email: s.email,
    // An answer that was never given counts as none; the recording of a call without a yes is never kept (recording.ts).
    recording_consent: s.consent ?? 'unclear', ended_at: d.ports.clock.now().toISOString(),
  }, { filters: [['id', 'eq', row.id], ['ended_at', 'is', null]], returning: 'id' });
  if (s.consent !== 'yes') await dropAudio({ env: d.env, db }, row.id);
  const lead = s.questions.length > 0 || s.email !== null || Object.values(s.details).some(Boolean);
  if (lead) await recordAttribution(db, { subject_type: 'lead', subject_id: row.id, channel: 'phone', language: s.lang });
  if (f.state === 'done') await emitEvent(d.env, db, { type: 'call_received', subject_type: 'lead', subject_id: row.id, payload: { language: s.lang }, key: eventKey('call_received', row.id) });
  else await emitEvent(d.env, db, { type: 'call_missed', subject_type: 'call', subject_id: row.id, payload: { reason: f.reason }, key: eventKey('call_missed', row.id) });
  if (written.length === 0) return;
  await announce(d, {
    type: f.state === 'done' ? 'call_received' : 'call_missed', caller: row.caller, source: row.source, language: s.lang, reason: f.reason, seconds, link: s.link, questions: s.questions.length, key: `call:${row.id}`, call_id: row.id,
  });
}

/** Never throws. */
export async function noteRefused(d: FinishDeps, id: string, reason: EndReason): Promise<void> {
  try {
    await emitEvent(d.env, d.ports.db, { type: 'call_missed', subject_type: 'call', subject_id: id, payload: { reason }, key: eventKey('call_missed', id) });
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'refused call not reported', { call_id: id }));
  }
}

/** For a call without a conversation. `from`: the states it may be in; another one means somebody else ended it. */
export async function missCall(d: FinishDeps, id: string, reason: EndReason, from: readonly string[] = ['ringing']): Promise<boolean> {
  const { db } = d.ports;
  const [row] = await db.update<CallRow>('phone_calls', { state: 'missed', reason, ended_at: d.ports.clock.now().toISOString() }, {
    filters: [['id', 'eq', id], ['state', 'in', [...from]], ['ended_at', 'is', null]], returning: CALL_COLUMNS,
  });
  if (!row) return false;
  await emitEvent(d.env, db, { type: 'call_missed', subject_type: 'call', subject_id: id, payload: { reason }, key: eventKey('call_missed', id) });
  await announce(d, { type: 'call_missed', caller: row.caller, source: row.source, language: row.language, reason, key: `call:${id}`, call_id: id });
  return true;
}
