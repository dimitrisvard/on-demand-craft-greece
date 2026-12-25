// The two switches of roadmap WP 7.1 in the flag agent.content_daily, and their own monthly cost limit.
//
//   value.topics       weekly topic proposals and the monthly merge list (src/topics/)
//   value.fact_check   the check of a draft before a person publishes it (src/article-review/)
//   value.engine_cost_cents_per_month   US cents for both together, default 1000
//
// Rules
//   - Only `true` switches one on. With both off (or the flag off) nothing here runs and the daily article is written and
//     published as before.
//   - With either on, a generated article is a draft with a row in article_reviews until a person publishes it.
//   - The flag itself has no cost limit unless somebody enters one; an entered one stops these two as well.

import { DRAFTS_WAITING_MAX } from '../../../shared/src/business/article-review';
import { parseFlagRecord, readFlag, type AgentFlag } from '../agents/flags';
import { flagSpend, monthKey, monthlyCapReached, monthSpend, sendCapNotice, usd, type CapPorts } from '../agents/monthly-cap';
import type { Db } from '../db/postgrest';
import type { OpsEnv } from '../env';
import { CONTENT_FLAG, tenantOf } from './flag';

export const TOPICS_AGENT = 'content_daily.topics' as const;
export const MERGE_AGENT = 'content_daily.merge' as const;
export const FACT_CHECK_AGENT = 'content_daily.fact_check' as const;
export const ENGINE_COST_FIELD = 'engine_cost_cents_per_month';
export const DEFAULT_ENGINE_CENTS = 1000;

export interface EngineSettings {
  topics: boolean;
  fact_check: boolean;
  /** Generated articles wait for a person. */
  review: boolean;
}

export function engineSettings(flag: Pick<AgentFlag, 'enabled' | 'value'>): EngineSettings {
  const topics = flag.enabled && flag.value.topics === true;
  const fact_check = flag.enabled && flag.value.fact_check === true;
  return { topics, fact_check, review: topics || fact_check };
}

export function engineCapCents(value: Readonly<Record<string, unknown>>): number {
  const v = value[ENGINE_COST_FIELD];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : DEFAULT_ENGINE_CENTS;
}

/** True when topics and fact check must make no further model call this month; tells the owner once a month. */
export async function engineCapReached(env: OpsEnv, ports: CapPorts, flag: AgentFlag): Promise<boolean> {
  if (await monthlyCapReached(env, ports, CONTENT_FLAG, flag)) return true;
  const now = ports.clock.now();
  const agents = [TOPICS_AGENT, FACT_CHECK_AGENT];
  const cap = engineCapCents(flag.value);
  const { spent_cents } = flagSpend(await monthSpend(ports.db, agents, now, tenantOf(env)), agents);
  if (spent_cents < cap) return false;
  const month = monthKey(now);
  await sendCapNotice(env, ports, {
    flag: CONTENT_FLAG,
    runKey: `monthly-cap:${CONTENT_FLAG}.engine:${month}`,
    text: `AI cost limit reached: topics and fact check of the articles may spend ${usd(cap)} a month and have used it for ${month}. Until the 1st of next month (UTC) no topics are proposed, and new articles stay drafts until you have read them yourself. You can change the limit in the dashboard: Approvals, Agent switches, Daily article.`,
    output: { flag: CONTENT_FLAG, month, cap_cents: cap },
  });
  return true;
}

/** Whether so many drafts wait that no new one is written. */
export async function draftsWaiting(db: Db): Promise<boolean> {
  const rows = await db.select('article_reviews', { columns: 'article_id', filters: [['released_at', 'is', null]], limit: DRAFTS_WAITING_MAX });
  return rows.length >= DRAFTS_WAITING_MAX;
}

export const contentFlag = (env: OpsEnv): Promise<AgentFlag> => readFlag(env, CONTENT_FLAG);

/**
 * The flag as the database has it: the KV copy reads as "off" when it cannot be read, and here "off" would put an article
 * online that a person wants to read first, or leave a draft without its check.
 */
export async function storedContentFlag(env: OpsEnv, db: Db): Promise<AgentFlag> {
  const [row] = await db.select<{ enabled: unknown; value: unknown }>('feature_flags', { columns: 'enabled,value', filters: [['key', 'eq', CONTENT_FLAG], ['tenant_id', 'eq', tenantOf(env)]], limit: 1 });
  return (row && parseFlagRecord({ enabled: row.enabled === true, value: row.value })) ?? contentFlag(env);
}

export const storedEngineSettings = async (env: OpsEnv, db: Db): Promise<EngineSettings> => engineSettings(await storedContentFlag(env, db));
