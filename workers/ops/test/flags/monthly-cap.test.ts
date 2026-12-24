// The monthly AI cost cap (src/agents/monthly-cap.ts, roadmap WP 1.3): the boundary, the month, no cap, the one notice
// per month, and that recorded cost is never lowered. That each agent makes no model call once capped is tested in the
// suite of its Workflow or function.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentFlag } from '../../src/agents/flags';
import { CAP_FIELD, capNotice, checkMonthlyCap, monthKey, monthlyCapReached, monthStart, usd } from '../../src/agents/monthly-cap';
import { applyDailyCap, EMPTY_USAGE, MONTHLY_CAP, parkRun, resumeRun } from '../../src/agents/runs';
import { DEFAULT_TENANT_ID } from '../../src/agents/flags';
import { agentBindings, agentPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';

const NOW = '2026-12-24T12:00:00.000Z';
const flag = (value: Record<string, unknown> = {}): AgentFlag => ({ enabled: true, mode: 'assist', value });

function setup() {
  const ports = agentPorts();
  ports.clock.set(new Date(NOW));
  const env = opsEnv(agentBindings());
  let n = 0;
  const spend = (cents: number, o: { agent?: string; at?: string; llm_calls?: number } = {}) =>
    ports.db.seed('agent_runs', [{ agent: o.agent ?? 'quote', trigger: 'workflow', idempotency_key: `earlier-${++n}`, status: 'succeeded', started_at: o.at ?? '2026-12-02T08:00:00.000Z', finished_at: '2026-12-02T08:01:00.000Z', cost_cents: cents, llm_calls: o.llm_calls ?? 1 }]);
  const check = (value: Record<string, unknown>, key = 'agent.quote') => checkMonthlyCap(ports.db, key, flag(value), ports.clock.now(), DEFAULT_TENANT_ID);
  return { ports, env, spend, check };
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('the boundary', () => {
  it.each<[string, number, number, boolean]>([
    ['below', 499.99, 500, false],
    ['equal', 500, 500, true],
    ['above', 500.01, 500, true],
    ['nothing spent', 0, 500, false],
    ['a cap of 0 allows nothing', 0, 0, true],
  ])('%s: spent %d, cap %d', async (_, spent, cap, reached) => {
    const s = setup();
    if (spent > 0) {
      s.spend(spent - 1);
      s.spend(1);
    }
    expect(await s.check({ [CAP_FIELD]: cap })).toEqual({ reached, cap_cents: cap, spent_cents: spent });
  });

  it('no value: the default of the flag list; a broken value too', async () => {
    const s = setup();
    s.spend(2000);
    expect(await s.check({})).toMatchObject({ reached: true, cap_cents: 2000 });
    expect(await s.check({ [CAP_FIELD]: 'a lot' })).toMatchObject({ reached: true, cap_cents: 2000 });
  });

  it('no cap (null, or an agent without a default): never reached and nothing is read', async () => {
    const s = setup();
    s.spend(1e6);
    s.spend(1e6, { agent: 'content_daily' });
    expect(await s.check({ [CAP_FIELD]: null })).toEqual({ reached: false, cap_cents: null, spent_cents: 0 });
    expect((await s.check({}, 'agent.content_daily')).reached).toBe(false);
    expect((await s.check({}, 'agent.growth.hn')).reached).toBe(false);
    expect(s.ports.db.calls.filter((c) => c.method === 'rpc')).toEqual([]);
  });

  it('counts the calendar month in UTC, only the agents of the flag, and all of them', async () => {
    const s = setup();
    s.spend(400, { at: '2026-11-30T23:59:59.999Z' });
    s.spend(400, { agent: 'rfq_intake' });
    s.spend(10, { at: '2026-12-01T00:00:00.000Z' });
    expect(await s.check({ [CAP_FIELD]: 100 })).toMatchObject({ reached: false, spent_cents: 10 });
    s.spend(30, { agent: 'content_daily' });
    s.spend(70, { agent: 'content_daily.translate' });
    expect(await s.check({ [CAP_FIELD]: 100 }, 'agent.content_daily')).toMatchObject({ reached: true, spent_cents: 100 });
    s.ports.clock.set(new Date('2027-01-01T00:00:00.000Z'));
    expect(await s.check({ [CAP_FIELD]: 100 }, 'agent.content_daily')).toMatchObject({ reached: false, spent_cents: 0 });
  });

  it('month helpers', () => {
    expect(monthStart(new Date('2026-12-31T23:59:59.999Z')).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(monthKey(new Date('2027-01-01T00:00:00.000Z'))).toBe('2027-01');
    expect(usd(1250)).toBe('12.50 USD');
  });
});

describe('the notice', () => {
  it('one per flag and month, however often the cap stops a run', async () => {
    const s = setup();
    s.spend(100);
    const f = flag({ [CAP_FIELD]: 100 });
    for (let i = 0; i < 3; i++) expect(await monthlyCapReached(s.env, s.ports, 'agent.quote', f)).toBe(true);
    expect(s.ports.telegram.texts.map((t) => t.text)).toEqual([capNotice('agent.quote', 'Prepare quotes', 100, '2026-12')]);
    expect(s.ports.telegram.texts[0].text).toContain('New quotes wait and start by themselves');
    s.spend(100, { at: '2027-01-02T00:00:00.000Z' });
    s.ports.clock.set(new Date('2027-01-03T00:00:00.000Z'));
    expect(await monthlyCapReached(s.env, s.ports, 'agent.quote', f)).toBe(true);
    expect(s.ports.telegram.texts).toHaveLength(2);
  });

  it('a notice that could not be sent is sent by the next stopped run, and never fails the caller', async () => {
    const s = setup();
    s.spend(100);
    const f = flag({ [CAP_FIELD]: 100 });
    const send = s.ports.telegram.sendText.bind(s.ports.telegram);
    s.ports.telegram.sendText = async () => {
      throw new Error('telegram down');
    };
    expect(await monthlyCapReached(s.env, s.ports, 'agent.quote', f)).toBe(true);
    expect(s.ports.db.rows('agent_runs', ['agent', 'eq', 'flags'])).toMatchObject([{ status: 'failed', idempotency_key: 'monthly-cap:agent.quote:2026-12' }]);
    s.ports.telegram.sendText = send;
    expect(await monthlyCapReached(s.env, s.ports, 'agent.quote', f)).toBe(true);
    expect(await monthlyCapReached(s.env, s.ports, 'agent.quote', f)).toBe(true);
    expect(s.ports.telegram.texts).toHaveLength(1);
    expect(s.ports.db.rows('agent_runs', ['agent', 'eq', 'flags'])).toMatchObject([{ status: 'succeeded' }]);
  });

  it('below the cap: no notice', async () => {
    const s = setup();
    s.spend(99);
    expect(await monthlyCapReached(s.env, s.ports, 'agent.quote', flag({ [CAP_FIELD]: 100 }))).toBe(false);
    expect(s.ports.telegram.texts).toEqual([]);
  });
});

describe('recorded cost is never lowered', () => {
  const RUN = '5e6f7081-92a3-4b4c-8d5e-6f708192a3b4';
  const row = (s: ReturnType<typeof setup>) => s.ports.db.rows('agent_runs', ['id', 'eq', RUN])[0];

  it('the daily cap closes a run that starts over with the usage already on its row', async () => {
    const s = setup();
    s.spend(100, { at: '2026-12-24T01:00:00.000Z' });
    s.ports.db.seed('agent_runs', [{ id: RUN, agent: 'quote', trigger: 'workflow', idempotency_key: 'again', status: 'running', started_at: NOW, cost_cents: 60, llm_calls: 2, input_tokens: 900, output_tokens: 80 }]);
    expect(await applyDailyCap(s.env, s.ports, { run_id: RUN, agent: 'quote', flag: flag({ max_runs_per_day: 1 }) })).toBe(true);
    expect(row(s)).toMatchObject({ status: 'skipped', error: 'daily_cap', cost_cents: 60, llm_calls: 2, input_tokens: 900, output_tokens: 80 });
    expect((await s.check({})).spent_cents).toBe(160);
  });

  it('a parked run that has spent nothing counts in the month it goes on; one that has spent keeps its start', async () => {
    const s = setup();
    s.ports.db.seed('agent_runs', [{ id: RUN, agent: 'quote', trigger: 'workflow', idempotency_key: 'waits', status: 'running', started_at: '2026-11-20T08:00:00.000Z' }]);
    await parkRun(s.ports.db, RUN, MONTHLY_CAP);
    expect(row(s)).toMatchObject({ status: 'waiting_human', parked_reason: 'budget', error: 'monthly_cap' });
    await resumeRun(s.ports.db, RUN, { ...EMPTY_USAGE, by_step: {} }, new Date(NOW));
    expect(row(s)).toMatchObject({ status: 'running', parked_reason: null, error: null, started_at: NOW });
    await resumeRun(s.ports.db, RUN, { ...EMPTY_USAGE, by_step: {}, llm_calls: 1, cost_usd: 0.1 }, new Date('2027-01-05T00:00:00.000Z'));
    expect(row(s)).toMatchObject({ started_at: NOW, cost_cents: 10 });
  });
});
