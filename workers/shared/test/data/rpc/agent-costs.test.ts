// agent_costs_since (roadmap WP 1.3) on the migrated schema: sums per agent, the month's first instant, runs without a
// known price, other tenants and agents, and that only the server may call it.

import { describe, expect, it } from 'vitest';
import { addTenant, ANON, attempt, makeWorld, T2, user } from './harness';

const SINCE = '2026-12-01T00:00:00.000Z';

async function world() {
  const w = makeWorld();
  addTenant(w, T2, 'other');
  let n = 0;
  const run = (agent: string, started_at: string, cost_cents: number, more: Record<string, unknown> = {}) => ({ agent, trigger: 'manual', idempotency_key: `k${++n}`, status: 'succeeded', started_at, finished_at: started_at, cost_cents, llm_calls: 1, ...more });
  await w.insert('agent_runs', [
    run('quote', '2026-11-30T23:59:59.999Z', 100),
    run('quote', SINCE, 1.25),
    run('quote', '2026-12-05T10:00:00Z', 2.5),
    run('quote', '2026-12-05T11:00:00Z', 0.0001),
    run('quote', '2026-12-05T12:00:00Z', 0, { llm_calls: 0 }),
    run('rfq_intake', '2026-12-05T12:00:00Z', 9),
    run('quote', '2026-12-05T13:00:00Z', 50, { tenant_id: T2 }),
  ]);
  return w;
}

describe('agent_costs_since', () => {
  it('adds the runs since the given instant, per agent, of the default tenant', async () => {
    const w = await world();
    const rows = (await w.rpc('agent_costs_since', { p_agents: ['quote', 'rfq_intake', 'none'], p_since: SINCE })) as Array<Record<string, number | string>>;
    expect(rows.map((r) => [r.agent, Number(r.cost_cents).toFixed(4), r.unpriced_runs])).toEqual([['quote', '3.7501', 1], ['rfq_intake', '9.0000', 0]]);
    expect(await w.rpc('agent_costs_since', { p_agents: ['quote'], p_since: SINCE, p_tenant_id: T2 })).toEqual([{ agent: 'quote', cost_cents: 50, unpriced_runs: 0 }]);
    expect(await w.rpc('agent_costs_since', { p_agents: [], p_since: SINCE })).toEqual([]);
  });

  it('is not open to the browser', async () => {
    const w = await world();
    for (const who of [ANON, user('10000000-0000-4000-8000-000000000001')]) {
      expect(await attempt(() => w.rpc('agent_costs_since', { p_agents: ['quote'], p_since: SINCE }, w.ctx(who), 'rest'))).toHaveProperty('error');
    }
  });
});
