// What happens after calls (roadmap WP 5.1): retention (decision D-6), lost calls, recordings that were not fetched.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CALL_RETENTION_DAYS } from '../../../shared/src/data/rpc/phone';
import { keepRecording, CALL_DAYS, RECORDING_DAYS } from '../../src/phone/recording';
import { phoneUpkeep } from '../../src/phone/upkeep';
import { ACCOUNT, FLAG, NUMBERS, phoneWorld, type World } from './helpers';

let w: World;
afterEach(() => { w?.close(); vi.restoreAllMocks(); });
const DAY = 86_400_000;
const later = (days: number): Date => new Date(w.clock.now().getTime() + days * DAY);
const upkeep = (now: Date) => phoneUpkeep(w.env, w.ports, now, w.api.fetch);

async function recordedCall() {
  const call = await w.dial(NUMBERS.en);
  await call.say('Yes');
  await call.say('quote');
  await call.say('Jane Miller');
  await call.hangUp();
  return call;
}

describe('retention', () => {
  it('the recording goes after 30 days, notes and row after 180, with the switch off as well', async () => {
    expect([RECORDING_DAYS, CALL_DAYS, CALL_RETENTION_DAYS]).toEqual([30, 180, 180]);
    w = phoneWorld();
    const { id } = await recordedCall();
    await w.ports.db.insert('lead_scores', { subject_type: 'call', subject_id: id, score: 10 } as never).catch(() => undefined);
    w.flag({ ...FLAG, enabled: false });
    expect(w.objects()).toHaveLength(2);
    await upkeep(later(29));
    expect(w.objects()).toHaveLength(2);
    expect(await upkeep(later(31))).toMatchObject({ files_deleted: 1, calls_deleted: 0 });
    expect(w.objects()).toEqual([`phone-transcripts/${id}.txt`]);
    expect(w.rows('SELECT recording_object FROM phone_calls')).toEqual([{ recording_object: null }]);
    await upkeep(later(179));
    expect(w.rows('SELECT id FROM phone_calls')).toHaveLength(1);
    expect(await upkeep(later(181))).toMatchObject({ files_deleted: 1, calls_deleted: 1 });
    expect(w.objects()).toEqual([]);
    expect(w.rows('SELECT id FROM phone_calls')).toEqual([]);
    expect(w.rows("SELECT id FROM lead_scores WHERE subject_type = 'call'")).toEqual([]);
  });

  it('a file that cannot be deleted keeps its row, so that it is not forgotten', async () => {
    w = phoneWorld();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await recordedCall();
    const del = w.bucket.delete.bind(w.bucket);
    w.bucket.delete = async () => { throw new Error('r2'); };
    await expect(upkeep(later(200))).rejects.toThrow('phone upkeep: 2 failed');
    expect(w.rows('SELECT id FROM phone_calls')).toHaveLength(1);
    w.bucket.delete = del;
    expect((await upkeep(later(200))).calls_deleted).toBe(1);
  });
});

describe('recordings', () => {
  it('not fetched at the first try: fetched later, stored once, deleted at the telephone service', async () => {
    w = phoneWorld();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    w.api.fail = '.mp3';
    const call = await recordedCall();
    expect(call.row()).toMatchObject({ recording_consent: 'yes', recording_object: null });
    expect(w.api.recordings.size).toBe(1);
    w.api.fail = null;
    expect((await upkeep(new Date(w.clock.now().getTime() + 10 * 60_000))).recordings).toBe(1);
    expect(call.row()).toMatchObject({ recording_object: `phone-recordings/${call.id}.mp3`, recording_sid: null });
    expect(w.api.recordings.size).toBe(0);
  });

  it('never fetched: deleted at the telephone service after three days', async () => {
    w = phoneWorld();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    w.api.fail = '.mp3';
    const call = await recordedCall();
    await upkeep(later(4));
    expect(w.api.recordings.size).toBe(0);
    expect(call.row()).toMatchObject({ recording_sid: null, recording_object: null });
  });

  it('the yes is taken back while the audio is read: nothing is stored', async () => {
    w = phoneWorld();
    const call = await w.dial(NUMBERS.en);
    await call.say('Yes');
    const sid = [...w.api.recordings][0];
    const slow: typeof fetch = async (input, init) => {
      if (String(input).endsWith('.mp3')) await w.ports.db.update('phone_calls', { recording_consent: 'no' }, { filters: [['id', 'eq', call.id]] });
      return w.api.fetch(input, init);
    };
    expect(await keepRecording({ env: w.env, db: w.ports.db, fetch: slow }, call.sid, sid)).toBe('deleted');
    expect(w.objects()).toEqual([]);
    expect(w.api.recordings.size).toBe(0);
  });

  it('a report that nothing was recorded empties the id', async () => {
    w = phoneWorld();
    const call = await w.dial(NUMBERS.en);
    await call.say('Yes');
    const sid = String(call.row().recording_sid);
    await w.post('/voice/recording', { AccountSid: ACCOUNT, CallSid: call.sid, RecordingSid: sid, RecordingStatus: 'absent' });
    expect(call.row().recording_sid).toBeNull();
  });
});

describe('calls nobody closed', () => {
  it('rang in vain, or lost: missed, one alert each', async () => {
    w = phoneWorld();
    await w.ring(NUMBERS.en);
    await w.dial(NUMBERS.de);
    const at = (minutes: number): Date => new Date(w.clock.now().getTime() + minutes * 60_000);
    expect((await upkeep(at(2))).lost).toBe(0);
    expect((await upkeep(at(4))).lost).toBe(1);
    expect((await upkeep(at(50))).lost).toBe(1);
    expect((await upkeep(at(60))).lost).toBe(0);
    expect(w.rows('SELECT state, reason FROM phone_calls ORDER BY call_sid')).toEqual([{ state: 'missed', reason: 'not_connected' }, { state: 'missed', reason: 'lost' }]);
    expect(w.ports.telegram.texts).toHaveLength(2);
  });
});
