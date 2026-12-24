// The monthly AI cost cap of an agent (roadmap WP 1.3): value.max_cost_cents_per_month of the agent's flag, else the
// default of the flag list (workers/shared/src/flags/registry.ts); US cents at AI list prices, calendar month in UTC.
//
// Rules
//   - Spent = sum of agent_runs.cost_cents of the agents the flag's entry names (cost.agents), runs started since the
//     first of the month (rpc/agent_costs_since). The cap is reached when spent >= cap, so a cap of 0 allows no paid
//     call at all. No cap (null) reads nothing: an agent without a cap cannot be stopped by this check or its errors.
//   - The check runs before a run's first model call, next to the daily cap (applyCaps). A run that has started is
//     finished, so the month can end above the cap by the cost of the runs that were in progress.
//   - The sum holds what prices.ts can price. A run whose model has no known price is stored with 0.0001 cents and
//     output.price_missing: the cap cannot see that money. The dashboard shows how many such runs there are.
//   - One Telegram notice per flag and month, through an agent_runs row (agent 'flags', key
//     'monthly-cap:<flag>:<YYYY-MM>'). A notice that could not be sent is tried again by the next stopped run. A notice
//     never fails the caller.
//   - The gateway spend limit (parked_reason 'budget') stays the outer limit over all agents.

import { CAP_FIELD, FLAG_REGISTRY, flagSpec, monthlyCapCents, type FlagKey, type FlagRegistry } from '../../../shared/src/flags/registry';
import { formatLogLine } from '../../../shared/src/http/log';
import type { Db } from '../db/postgrest';
import { patchRun } from '../db/repos/agent-runs';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { DEFAULT_TENANT_ID, type AgentFlag } from './flags';
import { applyDailyCap, closeRun, EMPTY_USAGE, openRun, type AgentKey } from './runs';

/** agent_runs.error and output.reason of a run the cap stopped. */
export const MONTHLY_CAP = 'monthly_cap' as const;
export { CAP_FIELD };

/** What the check needs of the ports (Ports fits; the dashboard functions build it from their own). */
export interface CapPorts {
  db: Db;
  clock: { now(): Date };
  telegram: { sendText(text: string): Promise<unknown> };
}

export interface MonthSpend {
  spent_cents: number;
  /** Runs that called a model without a known price (not in spent_cents). */
  unpriced_runs: number;
}

/** Start of the UTC month of `now`. */
export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** YYYY-MM (UTC). */
export function monthKey(now: Date): string {
  return now.toISOString().slice(0, 7);
}

/** Spend of this month per agent_runs.agent value (agents without a run are missing). */
export async function monthSpend(db: Db, agents: readonly string[], now: Date, tenant: string): Promise<Map<string, MonthSpend>> {
  const out = new Map<string, MonthSpend>();
  if (agents.length === 0) return out;
  const result = await db.rpc<unknown>('agent_costs_since', { p_agents: [...agents], p_since: monthStart(now).toISOString(), p_tenant_id: tenant });
  if (!Array.isArray(result)) throw new Error('agent_costs_since returned no rows');
  for (const row of result as Array<Record<string, unknown>>) {
    out.set(String(row.agent), { spent_cents: Number(row.cost_cents) || 0, unpriced_runs: Number(row.unpriced_runs) || 0 });
  }
  return out;
}

/** The spend of one flag: the sum over the agents its entry names. */
export function flagSpend(byAgent: ReadonlyMap<string, MonthSpend>, agents: readonly string[]): MonthSpend {
  let spent = 0;
  let unpriced = 0;
  for (const agent of agents) {
    const s = byAgent.get(agent);
    if (!s) continue;
    spent += s.spent_cents;
    unpriced += s.unpriced_runs;
  }
  return { spent_cents: Math.round(spent * 10_000) / 10_000, unpriced_runs: unpriced };
}

/** The flag list entry's cap check without the notice; cap null = never reached and nothing read. */
export async function checkMonthlyCap(
  db: Db,
  key: string,
  flag: Pick<AgentFlag, 'value'>,
  now: Date,
  tenant: string,
  registry: FlagRegistry = FLAG_REGISTRY,
): Promise<{ reached: boolean; cap_cents: number | null; spent_cents: number }> {
  const cost = flagSpec(key, registry)?.cost;
  const cap = monthlyCapCents(key, flag.value, registry);
  if (!cost || cap === null) return { reached: false, cap_cents: null, spent_cents: 0 };
  const { spent_cents } = flagSpend(await monthSpend(db, cost.agents, now, tenant), cost.agents);
  return { reached: spent_cents >= cap, cap_cents: cap, spent_cents };
}

/** '20.00 USD' */
export function usd(cents: number): string {
  return `${(cents / 100).toFixed(2)} USD`;
}

/** The one notice of a flag and month. */
export function capNotice(label: string, cap: number, month: string): string {
  return `AI cost cap reached: "${label}" may spend ${usd(cap)} a month and has used it for ${month}. It makes no more AI calls until the 1st of next month (UTC). You can change the cap in the dashboard: Approvals, Agent switches.`;
}

async function sendNotice(ports: CapPorts, key: string, cap: number, month: string, tenant: string): Promise<void> {
  try {
    const run = await openRun(ports.db, { agent: 'flags', trigger: 'workflow', idempotency_key: `monthly-cap:${key}:${month}`, tenant_id: tenant });
    if (!run.created) {
      if (run.status !== 'failed') return;
      await patchRun(ports.db, run.run_id, { status: 'running', finished_at: null, error: null });
    }
    const none = { ...EMPTY_USAGE, by_step: {} };
    const output = { flag: key, month, cap_cents: cap };
    try {
      await ports.telegram.sendText(capNotice(flagSpec(key)?.label ?? key, cap, month));
    } catch {
      console.error(formatLogLine(LOG_PREFIX, 'monthly cap notice failed', { flag: key }));
      await closeRun(ports.db, run.run_id, { status: 'failed', error: 'notice_failed', output }, none);
      return;
    }
    await closeRun(ports.db, run.run_id, { status: 'succeeded', output }, none);
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'monthly cap notice not recorded', { flag: key }));
  }
}

/** True when the agent of this flag must make no further model call this month; sends the month's notice. */
export async function monthlyCapReached(env: Pick<OpsEnv, 'AGENT_TENANT_ID'>, ports: CapPorts, key: FlagKey, flag: Pick<AgentFlag, 'value'>): Promise<boolean> {
  const now = ports.clock.now();
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  const c = await checkMonthlyCap(ports.db, key, flag, now, tenant);
  if (!c.reached || c.cap_cents === null) return false;
  console.log(formatLogLine(LOG_PREFIX, 'monthly cap reached', { flag: key, cap_cents: c.cap_cents }));
  await sendNotice(ports, key, c.cap_cents, monthKey(now), tenant);
  return true;
}

export type CapStop = 'daily_cap' | typeof MONTHLY_CAP;

/**
 * The caps of an agent run, checked before its first model call: the daily run cap, then the monthly cost cap. A
 * stopped run is closed 'skipped' with the cap's name as error. Returns the cap that stopped the run, or false.
 */
export async function applyCaps(env: OpsEnv, ports: Ports, r: { run_id: string; agent: AgentKey; key: FlagKey; flag: AgentFlag }): Promise<CapStop | false> {
  if (await applyDailyCap(env, ports, { run_id: r.run_id, agent: r.agent, flag: r.flag })) return 'daily_cap';
  if (!(await monthlyCapReached(env, ports, r.key, r.flag))) return false;
  await closeRun(ports.db, r.run_id, { status: 'skipped', error: MONTHLY_CAP, output: { reason: MONTHLY_CAP } }, { ...EMPTY_USAGE, by_step: {} });
  return MONTHLY_CAP;
}
