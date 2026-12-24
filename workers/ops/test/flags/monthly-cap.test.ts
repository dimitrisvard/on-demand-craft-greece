// The monthly AI cost cap (src/agents/monthly-cap.ts, roadmap WP 1.3): the boundary, the month, no cap, the one notice
// per month, and applyCaps next to the daily cap. That each agent makes no model call once capped is tested in the
// suite of its Workflow or function.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentFlag } from '../../src/agents/flags';
import { applyCaps, CAP_FIELD, capNotice, checkMonthlyCap, monthKey, monthlyCapReached, monthStart, usd } from '../../src/agents/monthly-cap';
import { openRun } from '../../src/agents/runs';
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
    expect(s.ports.telegram.texts.map((t) => t.text)).toEqual([capNotice('Prepare quotes', 100, '2026-12')]);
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

describe('applyCaps', () => {
  const start = (s: ReturnType<typeof setup>) => openRun(s.ports.db, { agent: 'quote', trigger: 'workflow', idempotency_key: 'this-run', tenant_id: DEFAULT_TENANT_ID });

  it('closes the run skipped with the name of the cap; the daily cap is checked first', async () => {
    const s = setup();
    s.spend(100);
    const run = await start(s);
    expect(await applyCaps(s.env, s.ports, { run_id: run.run_id, agent: 'quote', key: 'agent.quote', flag: flag({ [CAP_FIELD]: 100 }) })).toBe('monthly_cap');
    expect(s.ports.db.rows('agent_runs', ['id', 'eq', run.run_id])[0]).toMatchObject({ status: 'skipped', error: 'monthly_cap', llm_calls: 0, output: { reason: 'monthly_cap' } });

    const d = setup();
    d.spend(100, { at: '2026-12-24T01:00:00.000Z' });
    const other = await start(d);
    expect(await applyCaps(d.env, d.ports, { run_id: other.run_id, agent: 'quote', key: 'agent.quote', flag: flag({ [CAP_FIELD]: 100, max_runs_per_day: 1 }) })).toBe('daily_cap');
  });

  it('leaves the run open below both caps', async () => {
    const s = setup();
    s.spend(99);
    const run = await start(s);
    expect(await applyCaps(s.env, s.ports, { run_id: run.run_id, agent: 'quote', key: 'agent.quote', flag: flag({ [CAP_FIELD]: 100 }) })).toBe(false);
    expect(s.ports.db.rows('agent_runs', ['id', 'eq', run.run_id])[0]).toMatchObject({ status: 'running' });
  });
});
