// LeadRadarWorkflow ('lead-radar', instance lead-radar-<iso week>, binding LEAD_RADAR): companies with a public reason to
// write to them now (roadmap WP 10.2 and 10.3). Started by the schedule on Monday, before the shortlist of outreach.
//
//   open-run        agent_runs lead_radar, key lead_radar:<iso week>; a final run exits
//   settings        agent.lead_radar off -> 'skipped' (flag_off); sources, and the countries and sizes of agent.outreach
//   read-<source>   only a source with a first part of its own: a large file (radar/cordis.ts) or a paid search
//                   (radar/design-offices.ts), which a failed import must not repeat; what it found waits in radar_staging
//   find-<source>   the source, and its companies into radar_companies
//   clear-<source>  only with read-<source>: what waited is deleted, whether the import worked or not
//   pick            look-ups of company data (capped), the best five of the week
//   close-run
//
// Rules
//   - It lists. It has no port for mail, no mailbox and no model, and makes no draft (test/radar/no-send.test.ts). The
//     drafts are made by outreach, if that is switched on, within its daily limit.
//   - One source that fails does not stop the others. All failed: the run fails and says so.
//   - A run looks back to the last one that worked (at least 8 days, at most 28; 28 when a source failed in it), so a week without a run
//     loses nothing.
//   - agent_runs.output and the step results hold codes and counts; no name, website or address of anybody. What one step
//     hands to the next goes through our own table (radar/staging.ts).
//   - A source that comes as a whole file is read again only when the file or the countries changed: the run stores which one it
//     read (`file`), and the next one passes it on. A source that failed, or was only tried (shadow), keeps the one before.
//   - Mode shadow: the sources are read and counted, nothing is stored but, until the next step has counted it, what a read-
//     step found.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import type { RadarSourceKey } from '../../../shared/src/business/radar';
import { formatLogLine } from '../../../shared/src/http/log';
import { DEFAULT_TENANT_ID, readFlag } from '../agents/flags';
import { closeRun, EMPTY_USAGE, isFinal, openRun } from '../agents/runs';
import { DbError } from '../db/postgrest';
import { lookupCompany } from '../enrichment/companies';
import { searchCompanies, type SearchCompanies } from '../enrichment/search';
import { LOG_PREFIX, type LeadRadarParams, type OpsEnv } from '../env';
import { notifyText } from '../notify/index';
import { makePorts, type Ports } from '../ports/index';
import { makeP5Ports, type P5Ports } from '../ports/p5';
import { RADAR_FLAG, radarSources } from '../radar/settings';
import { SOURCES } from '../radar/sources';
import { clearAside, NOT_KEPT, putAside, takeAside } from '../radar/staging';
import { importFinds, pickOfWeek, waitingOf } from '../radar/store';
import { OUTREACH_FLAG, outreachSettings } from './outreach';
import { DB, NOTIFY } from './steps';

export const RADAR_AGENT = 'lead_radar' as const;
const WORK: WorkflowStepConfig = { retries: { limit: 3, delay: '1 minute', backoff: 'exponential' }, timeout: '5 minutes' };
const DAY_MS = 86_400_000;
const BACK_MIN = 8;
const BACK_MAX = 28;
/** Look-ups of company data a run; they also count on the caps of agent.enrichment. */
const LOOKUPS = 15;

export interface LeadRadarDeps {
  env: OpsEnv;
  ports: Pick<Ports, 'db' | 'clock'>;
  p5: Pick<P5Ports, 'telegramText'>;
  step: WorkflowStep;
  fetch?: typeof fetch;
}

export interface LeadRadarResult {
  outcome: 'exists' | 'flag_off' | 'no_countries' | 'no_sources' | 'done' | 'failed';
  run_id: string;
}

export class LeadRadarWorkflow extends WorkflowEntrypoint<OpsEnv, LeadRadarParams> {
  async run(event: Readonly<WorkflowEvent<LeadRadarParams>>, step: WorkflowStep): Promise<unknown> {
    const { telegramText } = makeP5Ports(this.env);
    const { db, clock } = makePorts(this.env);
    return runLeadRadar(event.payload, event.instanceId, { env: this.env, ports: { db, clock }, p5: { telegramText }, step });
  }
}

const fileOf = (file: string | undefined): { file?: string } => (file ? { file } : {});

function errorCode(e: unknown): string {
  if (e instanceof DbError) return `db_error ${e.status}${e.code ? ` ${e.code}` : ''}`;
  if (e instanceof Error && /^(?:(?:ted|cordis)_[a-z0-9_]{1,30}|radar_not_kept)$/.test(e.message)) return e.message;
  return e instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(e.name) && e.name !== 'Error' ? e.name : 'error';
}

export async function runLeadRadar(p: LeadRadarParams, instanceId: string, d: LeadRadarDeps): Promise<LeadRadarResult> {
  if (!p || !/^\d{4}-W\d{2}$/.test(String(p.iso_week))) throw new NonRetryableError('invalid_params');
  const { env, p5, step } = d;
  const { db, clock } = d.ports;
  const fetchImpl = d.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  const run = <T>(name: string, cfg: WorkflowStepConfig, fn: () => Promise<T>): Promise<T> => step.do(name, cfg, fn as () => Promise<Rpc.Serializable<T>>) as Promise<T>;

  const opened = await run('open-run', DB, () =>
    openRun(db, { agent: RADAR_AGENT, trigger: p.trigger === 'manual' ? 'manual' : 'cron', idempotency_key: `${RADAR_AGENT}:${p.iso_week}`, workflow_name: 'lead-radar', workflow_instance_id: instanceId, tenant_id: tenant }),
  );
  const runId = opened.run_id;
  if (!opened.created && isFinal(opened.status)) return { outcome: 'exists', run_id: runId };
  const close = (status: 'succeeded' | 'skipped' | 'failed', output: Record<string, unknown>, error?: string) =>
    run('close-run', DB, () => closeRun(db, runId, { status, ...(error ? { error } : {}), output: { week: p.iso_week, ...output } }, { ...EMPTY_USAGE, by_step: {} }));

  const found: Record<string, Record<string, number | boolean | string>> = {};
  try {
    const s = await run('settings', DB, async () => {
      const flag = await readFlag(env, RADAR_FLAG, tenant);
      const { countries, employees_min, employees_max } = outreachSettings(await readFlag(env, OUTREACH_FLAG, tenant));
      const [last] = await db.select<{ started_at: string; output: { sources?: Record<string, { error?: string; file?: string }> } | null }>('agent_runs', { columns: 'started_at,output', filters: [['agent', 'eq', RADAR_AGENT], ['status', 'eq', 'succeeded']], order: [{ column: 'started_at', ascending: false }], limit: 1 });
      const now = clock.now().getTime();
      const gap = Object.values(last?.output?.sources ?? {}).some((x) => x.error);
      const back = gap ? BACK_MAX : last ? Math.ceil((now - Date.parse(last.started_at)) / DAY_MS) + 1 : BACK_MIN;
      return {
        enabled: flag.enabled, shadow: flag.mode === 'shadow', sources: radarSources(flag), limits: { countries, employees_min, employees_max },
        seen: Object.fromEntries(Object.entries(last?.output?.sources ?? {}).flatMap(([k, x]) => (typeof x.file === 'string' ? [[k, x.file]] : []))) as Record<string, string>,
        from: new Date(now - Math.min(Math.max(back, BACK_MIN), BACK_MAX) * DAY_MS).toISOString().slice(0, 10),
      };
    });
    if (!s.enabled) {
      await close('skipped', { reason: 'flag_off' });
      return { outcome: 'flag_off', run_id: runId };
    }
    const missing = s.sources.length === 0 ? 'no_sources' : s.limits.countries.length === 0 ? 'no_countries' : null;
    if (missing) {
      await close('skipped', { reason: 'refused', state: missing });
      return { outcome: missing, run_id: runId };
    }

    const failed: string[] = [];
    const waited = async (key: RadarSourceKey): Promise<unknown> => {
      const prepared = await takeAside(db, runId, key);
      if (prepared === null) throw new Error(NOT_KEPT);
      return prepared;
    };
    // The shadow mode pays for nothing: no search, as no look-up below.
    const search: SearchCompanies = async (q) => s.shadow ? { state: 'shadow', companies: [] } : searchCompanies(env, { db, fetch: d.fetch, now: () => clock.now() }, q);
    for (const key of s.sources) {
      try {
        const { prepare, paid, find } = SOURCES[key];
        const input = () => ({ countries: s.limits.countries, from: s.from, now: clock.now(), seen: s.seen[key] ?? null, employees: { min: s.limits.employees_min, max: s.limits.employees_max }, search, waiting: () => waitingOf(db, key, s.limits.countries) });
        if (prepare) {
          await run(`read-${key}`, WORK, () => putAside(db, runId, key, () => prepare(fetchImpl, input()), () => clock.now()).catch((e: unknown) => {
            throw paid && e instanceof Error && e.message === NOT_KEPT ? new NonRetryableError(NOT_KEPT) : e;
          }));
        }
        found[key] = await run(`find-${key}`, WORK, async () => {
          const b = await find(fetchImpl, { ...input(), ...(prepare ? { prepared: await waited(key) } : {}) });
          const { added, filtered } = s.shadow ? { added: 0, filtered: 0 } : await importFinds(db, key, b.finds, clock.now());
          return { entries: b.entries, without_company: b.without_company, persons: b.persons, companies: b.finds.length, more: b.more, added, filtered, ...(b.unchanged ? { unchanged: true } : {}), ...(b.state ? { state: b.state } : {}), ...fileOf(s.shadow ? s.seen[key] : b.file) };
        });
      } catch (e) {
        failed.push(`${key}: ${errorCode(e)}`);
        // What was found is not stored: the next run looks from the same place again.
        found[key] = { error: errorCode(e), ...fileOf(s.seen[key]) };
      }
      // Not worth a failed run: what stays behind is deleted after two days.
      if (SOURCES[key].prepare) await run(`clear-${key}`, DB, () => clearAside(db, runId, key)).catch(() => undefined);
    }
    if (failed.length === s.sources.length) throw new Error('all_sources');
    const picked = s.shadow ? { shortlisted: 0, left_out: 0, lookups: 0, size_open: 0, provider: 'not_needed' as const } : await run('pick', WORK, () =>
      pickOfWeek(db, { sources: s.sources, limits: s.limits, now: clock.now(), max_lookups: LOOKUPS, lookup: (domain) => lookupCompany(env, { db, fetch: d.fetch, now: () => clock.now() }, { domain, purpose: 'prospecting' }) }));
    await close('succeeded', { state: 'ok', from: s.from, countries: s.limits.countries, sources: found, ...picked, ...(s.shadow ? { shadow: true } : {}) });
    console.log(formatLogLine(LOG_PREFIX, 'lead radar done', { week: p.iso_week, shortlisted: picked.shortlisted, failed: failed.length }));
    return { outcome: 'done', run_id: runId };
  } catch (e) {
    const code = Object.values(found).map((f) => f.error).filter(Boolean).join(', ') || errorCode(e);
    console.error(formatLogLine(LOG_PREFIX, 'lead radar failed', { week: p.iso_week, code }));
    await run('close-failed', DB, () => closeRun(db, runId, { status: 'failed', error: code, output: { week: p.iso_week, sources: found } }, { ...EMPTY_USAGE, by_step: {} }));
    await run('alert-failed', NOTIFY, async () => (await notifyText(env, db, p5.telegramText, 'run_failed', `Radar ${p.iso_week}: run failed (${code}).`, { subject: { type: 'run', id: runId } })).outcome);
    return { outcome: 'failed', run_id: runId };
  }
}
