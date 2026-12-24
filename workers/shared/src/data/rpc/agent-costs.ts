// agent_costs_since (roadmap WP 1.3; service only; read-only): the AI cost of agents since a point in time, for the
// monthly cost cap and the dashboard. One row per agent that has runs; uses agent_runs_agent_started_idx.

import { DEFAULT_TENANT_ID } from '../constants';
import type { RpcSpec } from './registry';
import { runOne, timestampArg, uuidArg } from './util';

/** cost_cents that microns-ops writes for a run that called a model without a known price (runs.ts MIN_COST_CENTS). */
export const UNPRICED_COST_CENTS = 0.0001;

/**
 * agent_costs_since(p_agents, p_since, p_tenant_id): per agent the sum of cost_cents of the runs started at or after
 * p_since (US cents), and the number of runs that called a model but carry no known price.
 */
export const agentCostsSince: RpcSpec = {
  name: 'agent_costs_since',
  args: {
    p_agents: { kind: 'text_array', required: true },
    p_since: { kind: 'timestamptz', required: true },
    p_tenant_id: { kind: 'uuid', required: false },
  },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const agents = Array.isArray(args.p_agents) ? args.p_agents.filter((a): a is string => typeof a === 'string').slice(0, 50) : [];
    const since = timestampArg(args.p_since);
    const tenant = args.p_tenant_id === undefined ? DEFAULT_TENANT_ID : uuidArg(args.p_tenant_id);
    if (agents.length === 0 || since === null) return [];
    const r = await runOne(rc.driver, {
      sql: 'SELECT "agent", coalesce(sum("cost_cents"), 0) AS "cost_cents", '
        + `sum(CASE WHEN "llm_calls" > 0 AND "cost_cents" <= ${UNPRICED_COST_CENTS} THEN 1 ELSE 0 END) AS "unpriced_runs" `
        + `FROM "agent_runs" WHERE "agent" IN (${agents.map(() => '?').join(', ')}) AND "started_at" >= ? AND "tenant_id" = ? `
        + 'GROUP BY "agent" ORDER BY "agent"',
      params: [...agents, since, tenant],
    });
    return r.rows.map((row) => ({ agent: row.agent, cost_cents: Number(row.cost_cents), unpriced_runs: Number(row.unpriced_runs) }));
  },
};
