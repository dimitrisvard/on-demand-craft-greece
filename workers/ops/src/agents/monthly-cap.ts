// The monthly AI cost cap of an agent (roadmap WP 1.3): value.max_cost_cents_per_month of the agent's flag, else the
// default of the flag list (workers/shared/src/flags/registry.ts); US cents at AI list prices, calendar month in UTC.
//
// Rules
//   - Spent = sum of agent_runs.cost_cents of the agents the flag's entry names (cost.agents), runs started since the
//     first of the month (rpc/agent_costs_since). The cap is reached when spent >= cap, so a cap of 0 allows no paid
//     call at all. No cap (null) reads nothing: an agent without a cap cannot be stopped by this check or its errors.
//   - The check runs before a run's first model call. A run that has started is finished, so the month can end above the
//     cap by the cost of the runs that were in progress.
//   - Check it only with a flag that reads as on: a failed flag read has no value, so the owner's cap would be unknown.
//     In a Workflow the check is part of the step that reads the flag (flag-start), after a flag_off park too.
//   - What a capped run does: quote and post-order wait (parkRun 'monthly_cap'), because nobody else would pick up the
//     request or order; the dispatcher resumes them, oldest first, when the cap is raised or the month changes. A mail
//     goes to 'needs_review' and its run closes 'skipped' (a person can start it again). Every other caller leaves the
//     AI part out.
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
import { notifyVia } from '../notify/index';
import { DEFAULT_TENANT_ID, type AgentFlag } from './flags';
import { closeRun, EMPTY_USAGE, MONTHLY_CAP, openRun } from './runs';

export { CAP_FIELD, MONTHLY_CAP };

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

/** What happens to the work that arrives while the cap is reached (the notice says it, so that nothing looks lost). */
const MEANWHILE: Partial<Record<string, string>> = {
  'agent.quote': ' New quotes wait and start by themselves as soon as the cap allows it.',
  'agent.post_order': ' New orders wait and are prepared by themselves as soon as the cap allows it.',
  'agent.rfq_suggest': ' New website requests arrive as always, without a suggestion.',
  'agent.growth.reddit': ' New Reddit leads are listed as always, without a drafted reply.',
  'agent.case_studies': ' Case studies a customer has agreed to wait and are drafted by themselves as soon as the cap allows it.',
  'agent.chat': ' The website assistant tells visitors that it is not available.',
  'agent.voice': ' The telephone assistant answers no questions; it still takes quote requests.',
  'site.drawing_check': ' The page tells visitors that the check is not available and offers the quote form.',
  'agent.social_drafts': ' Until then no new social posts are drafted; waiting drafts stay as they are.',
  'agent.rfq_intake': ' New request mails are marked "needs review" and are not read by the AI.',
};

/** The one notice of a flag and month. */
export function capNotice(key: string, label: string, cap: number, month: string): string {
  return `AI cost cap reached: "${label}" may spend ${usd(cap)} a month and has used it for ${month}. It makes no more AI calls until the 1st of next month (UTC).${MEANWHILE[key] ?? ''} You can change the cap in the dashboard: Approvals, Agent switches.`;
}

/** Sends a notice about a reached cap once per `runKey` (a run row of agent 'flags'); it never throws. */
export async function sendCapNotice(env: Pick<OpsEnv, 'AGENT_TENANT_ID' | 'FLAGS'>, ports: CapPorts, n: { flag: string; runKey: string; text: string; output: Record<string, unknown> }): Promise<void> {
  try {
    const run = await openRun(ports.db, { agent: 'flags', trigger: 'workflow', idempotency_key: n.runKey, tenant_id: env.AGENT_TENANT_ID || DEFAULT_TENANT_ID });
    if (!run.created) {
      if (run.status !== 'failed') return;
      await patchRun(ports.db, run.run_id, { status: 'running', finished_at: null, error: null });
    }
    const none = { ...EMPTY_USAGE, by_step: {} };
    const sent = await notifyVia(env, ports, { type: 'ai_limit', content: { text: n.text }, subject: { type: 'run', id: run.run_id } });
    if (sent.outcome === 'failed') {
      console.error(formatLogLine(LOG_PREFIX, 'monthly cap notice failed', { flag: n.flag }));
      await closeRun(ports.db, run.run_id, { status: 'failed', error: 'notice_failed', output: n.output }, none);
      return;
    }
    await closeRun(ports.db, run.run_id, { status: 'succeeded', output: n.output }, none);
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'monthly cap notice not recorded', { flag: n.flag }));
  }
}

/** The notice of a monthly cap, once per flag and month. */
export function sendMonthlyCapNotice(env: Pick<OpsEnv, 'AGENT_TENANT_ID' | 'FLAGS'>, ports: CapPorts, key: string, cap: number, month: string): Promise<void> {
  return sendCapNotice(env, ports, {
    flag: key,
    runKey: `monthly-cap:${key}:${month}`,
    text: capNotice(key, flagSpec(key)?.label ?? key, cap, month),
    output: { flag: key, month, cap_cents: cap },
  });
}

/** True when the agent of this flag must make no further model call this month; sends the month's notice. */
export async function monthlyCapReached(env: Pick<OpsEnv, 'AGENT_TENANT_ID' | 'FLAGS'>, ports: CapPorts, key: FlagKey, flag: Pick<AgentFlag, 'value'>): Promise<boolean> {
  const now = ports.clock.now();
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  const c = await checkMonthlyCap(ports.db, key, flag, now, tenant);
  if (!c.reached || c.cap_cents === null) return false;
  console.log(formatLogLine(LOG_PREFIX, 'monthly cap reached', { flag: key, cap_cents: c.cap_cents }));
  await sendMonthlyCapNotice(env, ports, key, c.cap_cents, monthKey(now));
  return true;
}
