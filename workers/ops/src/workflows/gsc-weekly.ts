// GscWeeklyWorkflow ('gsc-weekly', instance gsc-weekly-<YYYY>-W<ww>, binding GSC_WEEKLY): the weekly Search Console report
// (roadmap WP 7.2). Started by the schedule on Monday 05:30 UTC, an hour before the weekly digest.
//
//   open-run         agent_runs gsc_weekly, key gsc_weekly:<iso_week>; a final run exits
//   flag             agent.gsc_weekly off -> 'skipped' (flag_off)
//   figures          totals and searches of 28 days and the 28 days before; the rows go to gsc_query_stats
//   pages            pages of the period: which are close to page one, which to ask the index about
//   inspect-<n>      URL Inspection of INSPECT_CHUNK addresses; a refusal ends the asking, not the report
//   index            indexed, not indexed, not checked
//   plan             the articles that get a proposal (search-console/proposals.ts)
//   propose-<n>      re-reads the flag and the monthly cap; the wording and the card
//   report           gsc_weekly_reports, one row per week
//   notify, close-run
// Mode shadow: figures and report only; no model call, no card, no message.
//
// Rules
//   - A refusal of Google (no connection, connection not accepted, limit reached) is a result, not an error: nothing is
//     asked again, the report row says what it is and what to do, the run closes 'skipped' with output.state. The
//     owner is told once, when the state is new, not every week.
//   - Only a network failure or a 5xx is tried again, twice; then the state is 'unavailable'.
//   - Step results and agent_runs.output hold counts, states and codes; searches are in the two report tables only.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { reportStateText, type NearPage, type ReportState, type SearchSummary } from '../../../shared/src/business/search-report';
import { formatLogLine } from '../../../shared/src/http/log';
import { DEFAULT_TENANT_ID, readFlag, type AgentFlag } from '../agents/flags';
import { MONTHLY_CAP, monthlyCapReached } from '../agents/monthly-cap';
import { registerPromptSource } from '../agents/prompts/registry';
import { addUsage, closeRun, EMPTY_USAGE, isFinal, openRun, type UsageAcc } from '../agents/runs';
import { liveTools } from '../content/live-tools';
import { DbError } from '../db/postgrest';
import { isoWeekMonday } from '../digest/collect';
import { LOG_PREFIX, type GscWeeklyParams, type OpsEnv } from '../env';
import { notifyText } from '../notify/index';
import { makePorts, type Ports } from '../ports/index';
import { makeP5Ports, type P5Ports } from '../ports/p5';
import {
  readPageRows, readQueryRows, readTotals, refusal, reportPeriods, risingQueries, SearchUnavailable, storeQueryRows, type SearchPort,
} from '../search-console/figures';
import { indexSummary, INSPECT_CHUNK, inspectionPlan, inspectPages } from '../search-console/indexing';
import { nearPages, planProposals, PROPOSAL_PROMPT, proposeChange, type ProposalResult } from '../search-console/proposals';
import { DB, LLM_EXTRACT, NOTIFY } from './steps';
import proposePrompt from '../agents/prompts/gsc_weekly/propose.v1.md';
import proposeSchema from '../agents/prompts/gsc_weekly/propose.v1.schema.json';

registerPromptSource('gsc_weekly.propose@v1', proposePrompt, proposeSchema as Record<string, unknown>);

export const GSC_AGENT = 'gsc_weekly' as const;
export const GSC_FLAG = 'agent.gsc_weekly' as const;
/** Two more tries for a network failure or a 5xx; every refusal is a result and is never tried again. */
export const GOOGLE_STEP: WorkflowStepConfig = { retries: { limit: 2, delay: '2 minutes', backoff: 'exponential' }, timeout: '5 minutes' };
const INSPECT_STEP: WorkflowStepConfig = { retries: { limit: 1, delay: '1 minute', backoff: 'constant' }, timeout: '10 minutes' };

export interface GscWeeklyDeps {
  env: OpsEnv;
  ports: Ports;
  p5: P5Ports;
  gsc: () => Promise<SearchPort>;
  step: WorkflowStep;
}

export interface GscWeeklyResult {
  outcome: 'exists' | 'flag_off' | 'reported' | 'refused' | 'failed';
  run_id: string;
  state?: ReportState;
  failed_step?: string;
}

export class GscWeeklyWorkflow extends WorkflowEntrypoint<OpsEnv, GscWeeklyParams> {
  async run(event: Readonly<WorkflowEvent<GscWeeklyParams>>, step: WorkflowStep): Promise<unknown> {
    const gsc = async () => (await import('../../../../api/_lib/gsc-client.js')) as unknown as SearchPort;
    return runGscWeekly(event.payload, event.instanceId, { env: this.env, ports: makePorts(this.env), p5: makeP5Ports(this.env), gsc, step });
  }
}

interface Settings {
  enabled: boolean;
  shadow: boolean;
  min_impressions: number;
  max_proposals: number;
  inspections: number;
}

export function settingsOf(flag: AgentFlag): Settings {
  const n = (key: string, fallback: number, max: number) => {
    const v = flag.value[key];
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), max) : fallback;
  };
  return {
    enabled: flag.enabled,
    shadow: flag.mode === 'shadow',
    min_impressions: Math.max(1, n('min_impressions', 50, 100_000)),
    max_proposals: n('max_proposals', 5, 20),
    inspections: n('inspections', 300, 1_500),
  };
}

/** Fixed code of a failure (never the text of an answer). */
function errorCode(e: unknown): string {
  if (e instanceof DbError) return `db_error ${e.status}${e.code ? ` ${e.code}` : ''}`;
  return e instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(e.name) && e.name !== 'Error' ? e.name : 'error';
}

type Refused = { state: Exclude<ReportState, 'ok'> };
type Answer<T> = ({ state: 'ok' } & T) | Refused;

/** Refusals as results; an open failure is thrown without Google's text; database errors keep their own way. */
async function asked<T extends object>(fn: () => Promise<T>): Promise<Answer<T>> {
  try {
    return { state: 'ok', ...(await fn()) };
  } catch (e) {
    if (e instanceof DbError) throw e;
    const state = refusal(e);
    if (state) return { state };
    throw new SearchUnavailable();
  }
}

export async function runGscWeekly(p: GscWeeklyParams, instanceId: string, d: GscWeeklyDeps): Promise<GscWeeklyResult> {
  if (!p || typeof p.iso_week !== 'string' || !isoWeekMonday(p.iso_week)) throw new NonRetryableError('invalid_params');
  const { env, ports, p5, step } = d;
  const week = p.iso_week;
  const db = ports.db;
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  let acc: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  let current = 'open-run';
  const run = <T>(name: string, cfg: WorkflowStepConfig, fn: () => Promise<T>): Promise<T> => {
    current = name;
    return step.do(name, cfg, fn as () => Promise<Rpc.Serializable<T>>) as Promise<T>;
  };
  /** A step that asks Google: after its last try the answer is the state 'unavailable'. */
  const google = async <T extends object>(name: string, fn: () => Promise<T>): Promise<Answer<T>> => {
    try {
      return await run(name, GOOGLE_STEP, () => asked(fn));
    } catch (e) {
      if (e instanceof Error && (e.name === 'SearchUnavailable' || /google_unavailable|timed? ?out/i.test(e.message))) return { state: 'unavailable' };
      throw e;
    }
  };

  const opened = await run('open-run', DB, () =>
    openRun(db, { agent: GSC_AGENT, trigger: p.trigger === 'manual' ? 'manual' : 'cron', idempotency_key: `${GSC_AGENT}:${week}`, workflow_name: 'gsc-weekly', workflow_instance_id: instanceId, prompt_version: PROPOSAL_PROMPT, tenant_id: tenant }),
  );
  const runId = opened.run_id;
  if (!opened.created && isFinal(opened.status)) return { outcome: 'exists', run_id: runId };

  try {
    const flag = await run('flag', DB, async () => settingsOf(await readFlag(env, GSC_FLAG, tenant)));
    if (!flag.enabled) {
      await run('close-run', DB, () => closeRun(db, runId, { status: 'skipped', output: { reason: 'flag_off', iso_week: week } }, acc));
      return { outcome: 'flag_off', run_id: runId };
    }
    const periods = await run('periods', DB, async () => reportPeriods(ports.clock.now()));

    const save = (state: ReportState, summary: SearchSummary | Record<string, never>) => {
      const ok = state === 'ok';
      return db.insert('gsc_weekly_reports', {
        iso_week: week, state, period_start: ok ? periods.current.start : null, period_end: ok ? periods.current.end : null, summary, updated_at: ports.clock.now().toISOString(),
      }, { onConflict: ['iso_week'], ignoreDuplicates: false });
    };
    const refused = async (state: Refused['state']): Promise<GscWeeklyResult> => {
      const isNew = await run('report-refused', DB, async () => {
        const [last] = await db.select<{ state: string }>('gsc_weekly_reports', { columns: 'state', filters: [['iso_week', 'lt', week]], order: [{ column: 'iso_week', ascending: false }], limit: 1 });
        await save(state, {});
        return last?.state !== state;
      });
      if (isNew && !flag.shadow) {
        await run('notify-refused', NOTIFY, async () => (await notifyText(env, db, p5.telegramText, 'service_problem', `Search Console report ${week}: ${reportStateText(state)}`)).outcome);
      }
      await run('close-run', DB, () => closeRun(db, runId, { status: 'skipped', output: { reason: 'google', state, iso_week: week } }, acc));
      console.log(formatLogLine(LOG_PREFIX, 'gsc weekly refused', { week, state }));
      return { outcome: 'refused', run_id: runId, state };
    };

    // ----- figures -----
    const figures = await google('figures', async () => {
      const gsc = await d.gsc();
      // One after the other: when the first call is refused, no other one is made.
      const now = await readTotals(gsc, periods.current);
      const before = await readTotals(gsc, periods.before);
      const rows = await readQueryRows(gsc, periods.current, env.SITE_ORIGIN);
      const earlier = await readQueryRows(gsc, periods.before, env.SITE_ORIGIN);
      const stored = await storeQueryRows(db, periods.current, rows.rows);
      return { now, before, stored, queries: new Set(rows.rows.map((r) => r.query)).size, rising: risingQueries(rows.rows, earlier) };
    });
    if (figures.state !== 'ok') return await refused(figures.state);

    const pages = await google('pages', async () => {
      const rows = await readPageRows(await d.gsc(), periods.current, env.SITE_ORIGIN);
      return { near: nearPages(rows, flag.min_impressions), ask: await inspectionPlan(db, new Set(rows.map((r) => r.page)), env.SITE_ORIGIN, await liveTools(env, db), flag.inspections) };
    });
    if (pages.state !== 'ok') return await refused(pages.state);

    // ----- index -----
    let checkedNow = 0;
    for (let i = 0; i * INSPECT_CHUNK < pages.ask.length; i++) {
      const r = await run(`inspect-${i}`, INSPECT_STEP, async () => inspectPages(db, await d.gsc(), pages.ask.slice(i * INSPECT_CHUNK, (i + 1) * INSPECT_CHUNK)));
      checkedNow += r.checked;
      if (r.stopped) break;
    }
    const index = await google('index', async () => {
      const shown = new Set((await readPageRows(await d.gsc(), periods.current, env.SITE_ORIGIN)).map((r) => r.page));
      return { index: await indexSummary(db, shown, env.SITE_ORIGIN, await liveTools(env, db), checkedNow) };
    });
    if (index.state !== 'ok') return await refused(index.state);

    // ----- proposals -----
    const plan = await run('plan', DB, () => planProposals(db, pages.near, { max: flag.max_proposals, min_impressions: flag.min_impressions, now: ports.clock.now() }));
    const near: NearPage[] = plan.near;
    let proposed = 0;
    let stop: string | null = flag.shadow ? 'shadow' : null;
    for (let i = 0; i < plan.jobs.length; i++) {
      const job = plan.jobs[i];
      if (!stop) {
        let r: ProposalResult | { outcome: 'switched_off' | 'monthly_cap'; usage: [] };
        try {
          r = await run(`propose-${i}`, LLM_EXTRACT, async () => {
            const live = await readFlag(env, GSC_FLAG, tenant);
            if (!live.enabled || live.mode === 'shadow') return { outcome: 'switched_off' as const, usage: [] as [] };
            if (await monthlyCapReached(env, ports, GSC_FLAG, live)) return { outcome: MONTHLY_CAP, usage: [] as [] };
            return proposeChange(env, ports, job, { iso_week: week, run_id: runId, meta: { agent: GSC_AGENT, run_id: runId, tenant_id: tenant, step: `propose-${i}` } });
          });
        } catch (e) {
          if (!(e instanceof Error) || !/llm_unavailable/.test(e.message)) throw e;
          // Not there after the retries: the other proposals wait for the next week as well.
          r = { outcome: 'unavailable', usage: [] };
          stop = 'unavailable';
        }
        for (const u of r.usage) acc = addUsage(acc, u, 'propose');
        near[job.near].outcome = r.outcome;
        if (r.outcome === 'proposed') proposed++;
        if (r.outcome === 'switched_off' || r.outcome === MONTHLY_CAP) stop = r.outcome;
      } else near[job.near].outcome = stop;
    }

    // ----- report -----
    const summary: SearchSummary = {
      clicks: figures.now.clicks,
      impressions: figures.now.impressions,
      clicks_before: figures.before.clicks,
      impressions_before: figures.before.impressions,
      queries: figures.queries,
      index: index.index,
      rising: figures.rising,
      near,
    };
    await run('report', DB, async () => {
      await save('ok', summary);
      return true;
    });
    if (!flag.shadow) {
      const line = `Search Console report ${week}: ${summary.impressions} times shown, ${summary.clicks} clicks, ${index.index.not_indexed} pages not in Google, ${proposed} proposals.`;
      await run('notify', NOTIFY, async () => (await notifyText(env, db, p5.telegramText, 'weekly_report', line)).outcome);
    }
    await run('close-run', DB, () =>
      closeRun(db, runId, {
        status: 'succeeded',
        output: { state: 'ok', iso_week: week, ...(flag.shadow ? { shadow: true } : {}), stored: figures.stored, near: near.length, planned: plan.jobs.length, proposed, checked_now: checkedNow, not_indexed: index.index.not_indexed },
      }, acc),
    );
    console.log(formatLogLine(LOG_PREFIX, 'gsc weekly reported', { week, near: near.length, proposed }));
    return { outcome: 'reported', run_id: runId, state: 'ok' };
  } catch (e) {
    const failedStep = current;
    const code = errorCode(e);
    console.error(formatLogLine(LOG_PREFIX, 'gsc weekly failed', { week, step: failedStep, code }));
    await run('close-failed', DB, () => closeRun(db, runId, { status: 'failed', error: `${failedStep}: ${code}`, output: { iso_week: week } }, acc));
    await run('alert-failed', NOTIFY, async () => (await notifyText(env, db, p5.telegramText, 'run_failed', `Search Console report ${week}: run failed at step ${failedStep} (${code}).`, { subject: { type: 'run', id: runId } })).outcome);
    return { outcome: 'failed', run_id: runId, failed_step: failedStep };
  }
}
