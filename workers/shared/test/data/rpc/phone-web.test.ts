// phone_web_grant and phone_web_claim (roadmap WP 5.2) on the migrated schema: one call per permission, one call at a time,
// the limits, and the deletion after two days.
import { describe, expect, it } from 'vitest';
import { GRANT_SECONDS } from '../../../src/data/rpc/phone-web';
import { ANON, attempt, makeWorld, user, type World } from './harness';

const sid = (n: number): string => `CA${n.toString(16).padStart(32, '0')}`;
const visitor = (n: number): string => n.toString(16).padStart(64, '0');
const id = (n: number): string => `web_${n.toString(16).padStart(32, '0')}`;
const LIMITS = { per_visitor: 2, per_hour: 3, per_day: 4 };
const grant = (w: World, n: number, who = 1, p_limits: Record<string, unknown> = LIMITS) => w.rpc('phone_web_grant', { p_identity: id(n), p_ip_key: visitor(who), p_limits });
const claim = (w: World, n: number, call = n) => w.rpc('phone_web_claim', { p_identity: id(n), p_call_sid: sid(call) });
const begin = (w: World, n: number) => w.rpc('phone_call_begin', { p_call_sid: sid(n), p_number_key: visitor(0), p_caller: null, p_language: 'de', p_source: 'web', p_limits: { calls_per_hour: 9, calls_per_number: 9 } });
const no = (reason: string) => ({ ok: false, reason });

describe('phone_web_grant', () => {
  it('counts per visitor, hour and day; used or not', async () => {
    const w = makeWorld();
    expect([await grant(w, 1), await grant(w, 2), await grant(w, 3)]).toEqual([{ ok: true }, { ok: true }, no('visitor_limit')]);
    expect([await grant(w, 4, 2), await grant(w, 5, 3)]).toEqual([{ ok: true }, no('hour_limit')]);
    w.tick(3_600_001);
    expect([await grant(w, 6, 3), await grant(w, 7, 3)]).toEqual([{ ok: true }, no('day_limit')]);
    expect(await grant(w, 8, 1)).toEqual(no('visitor_limit'));
    w.tick(86_400_000);
    expect(await grant(w, 9, 1)).toEqual({ ok: true });
  });

  it('requests that arrive together get through only while there is room', async () => {
    const w = makeWorld();
    const all = (await Promise.all(Array.from({ length: 9 }, (_, i) => grant(w, i + 1, i)))) as Array<{ ok: boolean }>;
    expect(all.filter((r) => r.ok)).toHaveLength(3);
  });

  it('a missing limit or a wrong identity is an error, and only the service may call both', async () => {
    const w = makeWorld();
    for (const l of [{}, { ...LIMITS, per_day: null }]) expect(await attempt(() => grant(w, 1, 1, l))).toMatchObject({ error: { code: '22023' } });
    expect(await attempt(() => w.rpc('phone_web_grant', { p_identity: 'x', p_ip_key: visitor(1), p_limits: LIMITS }))).toMatchObject({ error: { code: '22023' } });
    for (const p of [ANON, user('11111111-1111-4111-8111-111111111111')]) for (const name of ['phone_web_grant', 'phone_web_claim']) expect(await attempt(() => w.rpc(name, {}, w.ctx(p), 'rest')), name).toHaveProperty('error');
    expect(w.rows('phone_web_grants')).toEqual([]);
  });
});

describe('phone_web_claim', () => {
  it('one permission is one call that starts in time', async () => {
    const w = makeWorld();
    expect(await claim(w, 1)).toEqual({ ok: false });
    await grant(w, 1);
    expect([await claim(w, 1), await claim(w, 1), await claim(w, 1, 2)]).toEqual([{ ok: true }, { ok: true }, { ok: false }]);
    w.tick(120_000);
    await grant(w, 3);
    w.tick(GRANT_SECONDS * 1000);
    expect(await claim(w, 3)).toEqual({ ok: false });
  });

  it('one call at a time per visitor; another visitor is free', async () => {
    const w = makeWorld();
    await grant(w, 1);
    await grant(w, 2);
    await grant(w, 3, 2);
    expect(await claim(w, 1)).toEqual({ ok: true });
    await begin(w, 1);
    expect(w.rows('phone_calls')).toMatchObject([{ source: 'web', language: 'de', caller: null }]);
    expect([await claim(w, 2), await claim(w, 3)]).toEqual([{ ok: false }, { ok: true }]);
    w.exec(`UPDATE phone_calls SET connected_at = '${w.now.toISOString()}', state = 'talking'`);
    w.tick(70_000);
    expect(await grant(w, 4, 1, { ...LIMITS, per_visitor: 9 })).toEqual(no('busy'));
    w.exec(`UPDATE phone_calls SET ended_at = '${w.now.toISOString()}'`);
    expect(await claim(w, 2)).toEqual({ ok: true });
    // Its call was refused and has no row: the visitor is free again after a minute.
    expect(await grant(w, 5, 1, { ...LIMITS, per_visitor: 9, per_hour: 9, per_day: 9 })).toEqual(no('busy'));
    w.tick(61_000);
    expect(await grant(w, 6, 1, { ...LIMITS, per_visitor: 9, per_hour: 9, per_day: 9 })).toEqual({ ok: true });
  });

  it('a call that was hung up before it connected blocks only for a minute, though its row is still open', async () => {
    const w = makeWorld();
    await grant(w, 1);
    await claim(w, 1);
    await begin(w, 1);
    w.tick(59_000);
    expect(await grant(w, 2)).toEqual(no('busy'));
    w.tick(2_000);
    expect(w.rows('phone_calls')).toMatchObject([{ state: 'ringing', connected_at: null, ended_at: null }]);
    expect([await grant(w, 2), await claim(w, 2)]).toEqual([{ ok: true }, { ok: true }]);
  });

  it('two calls with one token at the same time: one', async () => {
    const w = makeWorld();
    await grant(w, 1);
    const all = (await Promise.all([1, 2, 3].map((n) => claim(w, 1, n)))) as Array<{ ok: boolean }>;
    expect(all.filter((r) => r.ok)).toHaveLength(1);
  });
});

it('phone_cleanup deletes permissions after two days', async () => {
  const w = makeWorld();
  await grant(w, 1);
  w.tick(86_400_000 + 1000);
  await grant(w, 2);
  w.tick(86_400_000);
  await w.rpc('phone_cleanup', { p_now: w.now.toISOString() });
  expect(w.rows('phone_web_grants').map((r) => r.identity)).toEqual([id(2)]);
});
