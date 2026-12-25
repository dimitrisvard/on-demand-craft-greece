// The recording of a call (roadmap WP 5.1): started at the telephone service after a clear yes, copied to the private
// bucket when the call is over and deleted at the telephone service. https://www.twilio.com/docs/voice/api/recording
//
// THESE ARE THE ONLY CALLS OF THE TELEPHONE API IN THE REPOSITORY. There is no code that starts a call, and there must
// never be one (docs/roadmap/PLAN.md WP 5.1: no outbound calls ever); test/phone/no-outbound.test.ts looks for it.
//
// Rules
//   - recording_sid on the row = there is still something at the telephone service; it is emptied when that is deleted.
//   - An audio object is written in one place, keepRecording(), and only when the row of the call says
//     recording_consent = 'yes' and names this recording. For anything else the recording is deleted at the telephone
//     service and nothing is stored.
//   - A caller who takes the yes back: recording_consent becomes 'no' first, then the recording is stopped and deleted.
//     A step that fails does not stop the other, and both are tried again (src/do/phone-call.ts).
//   - A row whose recording_consent is not 'yes' has no audio object: keepRecording(), finishCall() and upkeep.ts delete it.
//   - A recording the row does not know and that cannot be deleted at once gets on the row, for upkeep.ts.
//   - Deleted after RECORDING_DAYS (upkeep.ts).
//   - Errors carry a status, never an address with the id of the account.

import type { Db, Row } from '../db/postgrest';
import type { OpsEnv } from '../env';
import { voiceAccount, type VoiceAccount } from './number';

const API = 'https://api.twilio.com/2010-04-01/Accounts';
export const RECORDING_PREFIX = 'phone-recordings/';
export const TRANSCRIPT_PREFIX = 'phone-transcripts/';
/** Decision D-6 of docs/roadmap/PLAN.md; also in docs/roadmap/drafts/privacy-phone.md. */
export const RECORDING_DAYS = 30;
export const CALL_DAYS = 180;
/** Half an hour (the longest call) as mp3 is about 7 MB. */
const MAX_BYTES = 30 * 1024 * 1024;
const TIMEOUT_MS = 20_000;

export const recordingObject = (callId: string): string => `${RECORDING_PREFIX}${callId}.mp3`;
export const transcriptObject = (callId: string): string => `${TRANSCRIPT_PREFIX}${callId}.txt`;
export const isRecordingSid = (v: unknown): v is string => typeof v === 'string' && /^RE[0-9a-zA-Z]{8,64}$/.test(v);

export interface RecordingApi {
  start(callSid: string, callbackUrl: string): Promise<string>;
  /** Stops it when it still runs, then deletes it; a recording that is gone counts as deleted. */
  remove(callSid: string, recordingSid: string): Promise<void>;
  audio(recordingSid: string): Promise<ArrayBuffer>;
}

export function recordingApi(account: VoiceAccount, fetchImpl: typeof fetch = (...a) => fetch(...a)): RecordingApi {
  const base = `${API}/${encodeURIComponent(account.sid)}`;
  const call = async (what: string, path: string, init: { method?: string; form?: Record<string, string> } = {}, fine: readonly number[] = []): Promise<Response> => {
    const res = await fetchImpl(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Basic ${btoa(`${account.sid}:${account.token}`)}`, ...(init.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      ...(init.form ? { body: new URLSearchParams(init.form).toString() } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok && !fine.includes(res.status)) {
      await res.body?.cancel();
      throw new Error(`recording ${what}: ${res.status}`);
    }
    return res;
  };
  return {
    async start(callSid, callbackUrl) {
      const res = await call('start', `/Calls/${encodeURIComponent(callSid)}/Recordings.json`, {
        method: 'POST', form: { RecordingStatusCallback: callbackUrl, RecordingStatusCallbackEvent: 'completed absent', RecordingStatusCallbackMethod: 'POST' },
      });
      const sid = ((await res.json()) as { sid?: unknown }).sid;
      if (!isRecordingSid(sid)) throw new Error('recording start: no id');
      return sid;
    },
    async remove(callSid, recordingSid) {
      const id = encodeURIComponent(recordingSid);
      // Refused when it has ended already.
      const stopped = await call('stop', `/Calls/${encodeURIComponent(callSid)}/Recordings/${id}.json`, { method: 'POST', form: { Status: 'stopped' } }, [400, 404, 409]);
      await stopped.body?.cancel();
      const gone = await call('delete', `/Recordings/${id}.json`, { method: 'DELETE' }, [404]);
      await gone.body?.cancel();
    },
    async audio(recordingSid) {
      const res = await call('audio', `/Recordings/${encodeURIComponent(recordingSid)}.mp3`);
      if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) {
        await res.body?.cancel();
        throw new Error('recording audio: too long');
      }
      const audio = await res.arrayBuffer();
      if (audio.byteLength === 0 || audio.byteLength > MAX_BYTES) throw new Error('recording audio: size');
      return audio;
    },
  };
}

export interface RecordingDeps {
  env: OpsEnv;
  db: Db;
  fetch?: typeof fetch;
}

/** The copy in the private bucket, also one whose row was not written. */
export async function dropAudio(d: RecordingDeps, callId: string): Promise<void> {
  await d.env.PRIVATE_FILES?.delete(recordingObject(callId));
  await d.db.update('phone_calls', { recording_object: null }, { filters: [['id', 'eq', callId], ['recording_object', 'gte', RECORDING_PREFIX]] });
}

export type KeepResult = 'stored' | 'deleted' | 'known';

/** A finished recording: into the private bucket, or away when it may not exist. Throws when it must be tried again. */
export async function keepRecording(d: RecordingDeps, callSid: string, recordingSid: string): Promise<KeepResult> {
  const account = voiceAccount(d.env);
  if (!account) throw new Error('telephone account not configured');
  const api = recordingApi(account, d.fetch);
  const read = async () => (await d.db.select<Row & { id: string; recording_consent: string | null; recording_sid: string | null; recording_object: string | null }>('phone_calls', {
    columns: 'id,recording_consent,recording_sid,recording_object', filters: [['call_sid', 'eq', callSid]], limit: 1,
  }))[0];
  const row = await read();
  const away = async (): Promise<void> => {
    try {
      await api.remove(callSid, recordingSid);
    } catch (e) {
      // Never to be kept, so 'no': otherwise upkeep.ts would fetch it.
      if (row && row.recording_sid === null) await d.db.update('phone_calls', { recording_sid: recordingSid, recording_consent: 'no' }, { filters: [['id', 'eq', row.id], ['recording_sid', 'is', null], ['recording_object', 'is', null]] });
      throw e;
    }
    if (row?.recording_sid === recordingSid) await d.db.update('phone_calls', { recording_sid: null }, { filters: [['id', 'eq', row.id]] });
  };
  if (row && row.recording_consent !== 'yes') {
    try {
      await dropAudio(d, row.id);
    } finally {
      await away();
    }
    return 'deleted';
  }
  if (row?.recording_object) {
    // Stored by an earlier attempt, which may have failed to delete the original.
    if (row.recording_sid === recordingSid) await away();
    return 'known';
  }
  if (!row || row.recording_sid !== recordingSid) {
    await away();
    return 'deleted';
  }
  if (!d.env.PRIVATE_FILES) throw new Error('private files not configured');
  const audio = await api.audio(recordingSid);
  const file = recordingObject(row.id);
  // The caller may have taken the yes back while the audio was read.
  if ((await read())?.recording_consent !== 'yes') {
    await away();
    return 'deleted';
  }
  await d.env.PRIVATE_FILES.put(file, audio, { httpMetadata: { contentType: 'audio/mpeg' } });
  const kept = await d.db.update('phone_calls', { recording_object: file }, { filters: [['id', 'eq', row.id], ['recording_consent', 'eq', 'yes']], returning: 'id' });
  if (kept.length === 0) await dropAudio(d, row.id);
  await away();
  if (kept.length === 0) return 'deleted';
  return 'stored';
}
