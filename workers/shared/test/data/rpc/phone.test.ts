// phone_call_begin, phone_link_claim and phone_cleanup (roadmap WP 5.1) on the migrated schema, and the channel 'phone'
// of chat_turn_begin.

import { describe, expect, it } from 'vitest';
import { REFUSED_PER_HOUR } from '../../../src/data/rpc/phone';
import { ANON, attempt, makeWorld, user, type World } from './harness';

const DAY = 86_400_000;
const sid = (n: number): string => `CA${n.toString(16).padStart(32, '0')}`;
const key = (n: number): string => n.toString(16).padStart(64, '0');
type Result = { ok: boolean; reason?: string; call_id: string; language?: string };
const begin = async (w: World, n: number, o: Record<string, unknown> = {}): Promise<Result> =>
  (await w.rpc('phone_call_begin', { p_call_sid: sid(n), p_number_key: key(1), p_caller: '+441632960011', p_language: 'en', p_limits: { calls_per_hour: 5, calls_per_number: 2 }, ...o })) as Result;
const LINKS = { per_address: 1, per_number: 2, per_day: 3 };
const claim = (w: World, id: string, email: string, limits: Record<string, unknown> = LINKS) => w.rpc('phone_link_claim', { p_call_id: id, p_email: email, p_limits: limits }) as Promise<Result>;

describe('phone_call_begin', () => {
  it('one row per call; the same id again only for a minute and only while nobody is connected', async () => {
    const w = makeWorld();
    const a = await begin(w, 1, { p_language: 'el' });
    expect(a).toEqual({ ok: true, call_id: a.call_id });
    expect(await begin(w, 1)).toEqual({ ok: true, call_id: a.call_id, language: 'el' });
    expect(w.rows('phone_calls')).toMatchObject([{ call_sid: sid(1), state: 'ringing', language: 'el', recording_consent: null }]);
    w.exec("UPDATE phone_calls SET connected_at = created_at, state = 'talking'");
    expect(await begin(w, 1)).toEqual({ ok: false, reason: 'repeated' });
    await begin(w, 2);
    w.tick(61_000);
    expect(await begin(w, 2)).toEqual({ ok: false, reason: 'repeated' });
  });

  it('limits per number and day, and per hour; a hidden number has the second only', async () => {
    const w = makeWorld();
    expect([(await begin(w, 1)).ok, (await begin(w, 2)).ok]).toEqual([true, true]);
    expect(await begin(w, 3)).toEqual({ ok: false, reason: 'number_limit' });
    for (const n of [4, 5, 6]) expect((await begin(w, n, { p_number_key: key(0), p_caller: null })).ok).toBe(true);
    const over = await begin(w, 7, { p_number_key: key(2) });
    expect(over).toEqual({ ok: false, reason: 'hour_limit', call_id: over.call_id, first: true });
    w.tick(3_600_001);
    expect((await begin(w, 8, { p_number_key: key(2) })).ok).toBe(true);
    expect(await begin(w, 9)).toEqual({ ok: false, reason: 'number_limit' });
    w.tick(DAY);
    expect((await begin(w, 10)).ok).toBe(true);
  });

  it('a call over the limit of the hour is a missed one: it counts for its number, not for the hour', async () => {
    const w = makeWorld();
    const one = { p_limits: { calls_per_hour: 1, calls_per_number: 2 } };
    await begin(w, 1, { ...one, p_number_key: key(5) });
    const a = await begin(w, 2, one);
    expect(await begin(w, 2, one)).toEqual({ ok: false, reason: 'hour_limit', call_id: a.call_id, first: false });
    expect(await begin(w, 3, one)).toMatchObject({ reason: 'hour_limit', first: false });
    expect(await begin(w, 4, one)).toEqual({ ok: false, reason: 'number_limit' });
    expect(w.rows('phone_calls', "state = 'missed' AND reason = 'hour_limit' AND ended_at IS NOT NULL")).toHaveLength(2);
    w.exec("UPDATE phone_calls SET created_at = '2020-01-01T00:00:00.000Z' WHERE reason IS NULL");
    expect((await begin(w, 5, { ...one, p_number_key: key(6) })).ok).toBe(true);
  });

  it('hidden numbers over the limit: written down so many times only', async () => {
    const w = makeWorld();
    const none = { p_number_key: key(0), p_caller: null, p_limits: { calls_per_hour: 0, calls_per_number: 2 } };
    for (let n = 1; n <= REFUSED_PER_HOUR; n++) expect((await begin(w, n, none)).call_id).toBeTruthy();
    expect(await begin(w, 999, none)).toEqual({ ok: false, reason: 'hour_limit' });
  });

  it('calls that arrive together get through only while there is room', async () => {
    const w = makeWorld();
    const all = await Promise.all(Array.from({ length: 9 }, (_, i) => begin(w, i + 1, { p_number_key: key(i) })));
    expect(all.filter((r) => r.ok)).toHaveLength(5);
  });

  it('a missing limit is an error, and only the service may call these functions', async () => {
    const w = makeWorld();
    for (const p_limits of [{}, { calls_per_hour: 1 }, { calls_per_hour: null, calls_per_number: 1 }]) expect(await attempt(() => begin(w, 1, { p_limits }))).toMatchObject({ error: { code: '22023' } });
    expect(await attempt(() => begin(w, 1, { p_call_sid: 'x' }))).toMatchObject({ error: { code: '22023' } });
    for (const p of [ANON, user('11111111-1111-4111-8111-111111111111')]) {
      for (const name of ['phone_call_begin', 'phone_link_claim', 'phone_cleanup']) expect(await attempt(() => w.rpc(name, {}, w.ctx(p), 'rest')), name).toHaveProperty('error');
    }
    expect(w.rows('phone_calls')).toEqual([]);
  });
});

describe('phone_link_claim', () => {
  it('one mail per call, then the limits per address, number and day', async () => {
    const w = makeWorld();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push((await begin(w, i + 1, { p_number_key: key(i < 3 ? 1 : i), p_limits: { calls_per_hour: 99, calls_per_number: 99 } })).call_id);
    expect(await claim(w, ids[0], 'a@example.com')).toEqual({ ok: true });
    expect(await claim(w, ids[0], 'b@example.com')).toEqual({ ok: false, reason: 'claimed' });
    expect(await claim(w, ids[3], 'a@example.com')).toEqual({ ok: false, reason: 'address_limit' });
    expect(await claim(w, ids[1], 'b@example.com')).toEqual({ ok: true });
    expect(await claim(w, ids[2], 'c@example.com')).toEqual({ ok: false, reason: 'number_limit' });
    expect(await claim(w, ids[3], 'c@example.com')).toEqual({ ok: true });
    expect(await claim(w, ids[4], 'd@example.com')).toEqual({ ok: false, reason: 'day_limit' });
    expect(w.rows('phone_calls', 'email IS NOT NULL')).toHaveLength(3);
    w.tick(DAY + 1);
    expect(await claim(w, ids[4], 'a@example.com')).toEqual({ ok: true });
  });

  it('hidden numbers have no limit per number: they share one key', async () => {
    const w = makeWorld();
    for (let i = 1; i <= 4; i++) {
      const { call_id } = await begin(w, i, { p_number_key: key(0), p_caller: null });
      expect(await claim(w, call_id, `a${i}@example.com`)).toEqual(i <= 3 ? { ok: true } : { ok: false, reason: 'day_limit' });
    }
  });

  it('an unknown call, a missing limit, an address that is not in lower case', async () => {
    const w = makeWorld();
    const { call_id } = await begin(w, 1);
    expect(await claim(w, '00000000-0000-4000-8000-00000000000f', 'a@example.com')).toMatchObject({ ok: false });
    for (const [email, limits] of [['A@example.com', LINKS], ['', LINKS], ['a@example.com', {}]] as const) expect(await attempt(() => claim(w, call_id, email, limits))).toMatchObject({ error: { code: '22023' } });
  });
});

describe('phone_cleanup', () => {
  it('deletes calls after 180 days, but only when their files are gone', async () => {
    const w = makeWorld();
    const a = await begin(w, 1);
    const b = await begin(w, 2);
    w.exec(`UPDATE phone_calls SET transcript_object = 'x' WHERE id = '${b.call_id}'`);
    const clean = () => w.rpc('phone_cleanup', { p_now: w.now.toISOString() });
    w.tick(179 * DAY);
    expect(await clean()).toEqual({ calls_deleted: 0 });
    w.tick(2 * DAY);
    expect(await clean()).toEqual({ calls_deleted: 1 });
    expect(w.rows('phone_calls')).toMatchObject([{ id: b.call_id }]);
    expect(a.ok).toBe(true);
  });
});

describe("chat_turn_begin with the channel 'phone'", () => {
  const args = (more: Record<string, unknown>) => ({
    p_token_sha256: key(9), p_new: true, p_language: 'el', p_page: null, p_ip_key: 'phone:x', p_reserve_cents: 6,
    p_limits: { session_messages: 3, ip_messages: 9, ip_sessions: 9, day_cents: 10, month_cents: 100, session_minutes: 60 }, ...more,
  });
  it('has runs and a cap of its own', async () => {
    const w = makeWorld();
    expect(await w.rpc('chat_turn_begin', args({}))).toMatchObject({ ok: true });
    expect(await w.rpc('chat_turn_begin', args({ p_token_sha256: key(8), p_channel: 'phone' }))).toMatchObject({ ok: true });
    expect(await w.rpc('chat_turn_begin', args({ p_token_sha256: key(7), p_channel: 'phone' }))).toEqual({ ok: false, reason: 'day_cap' });
    expect(w.db.rows('SELECT agent FROM agent_runs ORDER BY agent')).toEqual([{ agent: 'chat' }, { agent: 'phone' }]);
    expect(w.rows('chat_sessions').map((s) => s.channel).sort()).toEqual(['chat', 'phone']);
    expect(await attempt(() => w.rpc('chat_turn_begin', args({ p_channel: 'fax' })))).toMatchObject({ error: { code: '22023' } });
  });
});
