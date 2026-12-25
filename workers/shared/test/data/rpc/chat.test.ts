// chat_turn_begin and chat_cleanup (roadmap WP 3.2) on the migrated schema.

import { describe, expect, it } from 'vitest';
import { ANON, attempt, makeWorld, user, type World } from './harness';

const LIMITS = { session_messages: 3, ip_messages: 5, ip_sessions: 2, day_cents: 10, month_cents: 100, session_minutes: 60 };
const token = (n: number): string => n.toString(16).padStart(64, '0');
const args = (more: Record<string, unknown> = {}) => ({ p_token_sha256: token(1), p_new: true, p_language: 'en', p_page: '/en', p_ip_key: 'ip', p_limits: LIMITS, p_reserve_cents: 1, ...more });
type Result = { ok: boolean; reason?: string; run_id: string; session_id: string; turn: number };
const begin = async (w: World, more: Record<string, unknown> = {}): Promise<Result> => (await w.rpc('chat_turn_begin', args(more))) as Result;
/** Ends the turn: the conversation is free again. */
const end = (w: World): unknown => w.db.rows('UPDATE chat_sessions SET busy_until = NULL RETURNING id');

describe('chat_turn_begin', () => {
  it('starts a conversation, counts its messages and reserves the cost', async () => {
    const w = makeWorld();
    const a = await begin(w);
    expect(a).toMatchObject({ ok: true, turn: 1 });
    expect(w.db.rows("SELECT id, agent, status, cost_cents FROM agent_runs")).toEqual([{ id: a.run_id, agent: 'chat', status: 'running', cost_cents: 1 }]);
    end(w);
    expect(await begin(w, { p_new: false })).toMatchObject({ ok: true, turn: 2, session_id: a.session_id });
    expect(w.db.rows('SELECT messages, sessions FROM chat_limits')).toEqual([{ messages: 2, sessions: 1 }]);
  });

  it('names the reason and changes nothing', async () => {
    const w = makeWorld();
    const count = () => w.db.rows('SELECT (SELECT count(*) FROM agent_runs) AS runs, (SELECT coalesce(sum(messages), 0) FROM chat_limits) AS n, (SELECT coalesce(sum(messages), 0) FROM chat_sessions) AS m');
    const refused = async (reason: string, more: Record<string, unknown>): Promise<void> => {
      const before = count();
      expect(await begin(w, more)).toEqual({ ok: false, reason });
      expect(count()).toEqual(before);
    };
    await refused('session_expired', { p_new: false });
    await begin(w);
    await refused('session_expired', {}); // a token starts one conversation only
    await refused('busy', { p_new: false });
    end(w);
    await refused('day_cap', { p_new: false, p_reserve_cents: 9.5 });
    await refused('month_cap', { p_new: false, p_limits: { ...LIMITS, day_cents: 1000, month_cents: 1.5 } });
    await refused('day_cap', { p_new: false, p_limits: { ...LIMITS, day_cents: 0 } });
    for (let i = 0; i < 2; i++) {
      expect((await begin(w, { p_new: false })).ok).toBe(true);
      end(w);
    }
    await refused('session_limit', { p_new: false });
    expect((await begin(w, { p_token_sha256: token(2) })).ok).toBe(true);
    await refused('ip_limit', { p_token_sha256: token(3) }); // third conversation of the address
    expect((await begin(w, { p_token_sha256: token(3), p_ip_key: 'other' })).ok).toBe(true);
    w.tick(61 * 60_000);
    await refused('session_expired', { p_new: false });
  });

  it('lets requests that arrive together through only while there is room', async () => {
    const w = makeWorld();
    const all = await Promise.all(Array.from({ length: 8 }, (_, i) => begin(w, { p_token_sha256: token(i + 1), p_ip_key: `ip${i}`, p_reserve_cents: 3 })));
    expect(all.filter((r) => r.ok)).toHaveLength(3);
    expect(Number(w.db.rows('SELECT sum(cost_cents) AS c FROM agent_runs')[0].c)).toBeLessThanOrEqual(LIMITS.day_cents);
    const same = makeWorld();
    await begin(same);
    end(same);
    const two = await Promise.all([begin(same, { p_new: false }), begin(same, { p_new: false })]);
    expect(two.map((r) => r.ok).sort()).toEqual([false, true]);
  });

  it('starts again on the next day', async () => {
    const w = makeWorld();
    expect((await begin(w, { p_reserve_cents: 10 })).ok).toBe(true);
    expect((await begin(w, { p_token_sha256: token(2) })).reason).toBe('day_cap');
    w.tick(24 * 3_600_000);
    expect((await begin(w, { p_token_sha256: token(2) })).ok).toBe(true);
  });

  it('refuses a call without every limit or without a reservation', async () => {
    const w = makeWorld();
    for (const key of Object.keys(LIMITS)) for (const bad of [undefined, null, -1, '5']) expect(await attempt(() => begin(w, { p_limits: { ...LIMITS, [key]: bad } })), key).toHaveProperty('error');
    for (const more of [{ p_reserve_cents: 0 }, { p_ip_key: '' }, { p_token_sha256: 'x' }]) expect(await attempt(() => begin(w, more))).toHaveProperty('error');
    expect(w.db.rows('SELECT id FROM agent_runs')).toEqual([]);
  });

  it('is not open to the browser', async () => {
    const w = makeWorld();
    for (const who of [ANON, user('10000000-0000-4000-8000-000000000001')]) {
      expect(await attempt(() => w.rpc('chat_turn_begin', args(), w.ctx(who), 'rest'))).toHaveProperty('error');
      expect(await attempt(() => w.rpc('chat_cleanup', {}, w.ctx(who), 'rest'))).toHaveProperty('error');
    }
  });
});

describe('chat_cleanup', () => {
  it('deletes a conversation with its messages 180 days after it started, whatever was written later', async () => {
    const w = makeWorld();
    const { session_id } = await begin(w);
    w.tick(179 * 86_400_000);
    await w.insert('chat_messages', { session_id, turn: 1, role: 'user', content: 'x', language: 'en' });
    expect(await w.rpc('chat_cleanup')).toEqual({ sessions_deleted: 0, limits_deleted: 1, runs_closed: 1 });
    expect(w.db.rows('SELECT id FROM chat_messages')).toHaveLength(1);
    for (const [subject_type, subject_id] of [['chat', session_id], ['call', '30000000-0000-4000-8000-000000000009']]) await w.insert('lead_scores', { subject_type, subject_id, company_state: 'no_domain', weights: 'v1' });
    await w.rpc('chat_cleanup');
    expect(w.db.rows('SELECT subject_type FROM lead_scores')).toHaveLength(2);
    w.tick(2 * 86_400_000);
    expect(await w.rpc('chat_cleanup')).toEqual({ sessions_deleted: 1, limits_deleted: 0, runs_closed: 0 });
    expect(w.db.rows('SELECT id FROM chat_messages')).toEqual([]);
    expect(w.db.rows('SELECT subject_type FROM lead_scores')).toEqual([{ subject_type: 'call' }]);
    expect(w.db.rows('SELECT status, error, cost_cents FROM agent_runs')).toEqual([{ status: 'failed', error: 'interrupted', cost_cents: 1 }]);
  });
});
