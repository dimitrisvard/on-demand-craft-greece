// OutreachWorkflow ('outreach', instance outreach-<date>, binding OUTREACH): the daily shortlist of companies that could
// need our parts, as drafts in the owner's own mailbox (roadmap WP 6.2). Started by the schedule on weekday mornings.
//
//   open-run        agent_runs outreach, key outreach:<date>; a final run exits
//   settings        agent.outreach off -> 'skipped' (flag_off); what is missing -> refused
//   mailbox         connection and permission; a refusal ends the run
//   due, follow-<n> companies whose mail is seven days old: closed, or one follow-up draft (outreach/write.ts)
//   candidates      what the radar picked, when agent.lead_radar is on (radar/store.ts), then stored companies in the
//                   allowed countries (outreach/candidates.ts)
//   check           look-ups of company data, capped
//   draft-<n>       re-reads the flag and the monthly cap; research, wording, draft, card
//   close-run
// Mode shadow: candidates are counted; no look-up, no page, no model call, no draft.
//
// Rules
//   - Nothing on this channel is sent, by anybody but the owner (PLAN section 2, rules 5 and 6; outreach/mailbox.ts).
//   - A refusal is a result, not an error: no step is repeated for it, the run closes 'skipped' with output.state, and the
//     owner is told once, when the state is new. 'google_unavailable' passes by itself and is not reported.
//   - Step results and agent_runs.output hold ids, codes and counts: no company, domain, address, name or text, the owner's own
//     included (PLAN rule 12). Each step reads the companies again by their ids, and the sender from the switch. A run that
//     an older version began may hold results with more fields; they are not read, and its `sender` and `mailbox` count as set.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { outreachStateText, type OutreachState } from '../../../shared/src/business/outreach';
import { formatLogLine } from '../../../shared/src/http/log';
import { DEFAULT_TENANT_ID, readFlag, type AgentFlag } from '../agents/flags';
import { MONTHLY_CAP, monthlyCapReached } from '../agents/monthly-cap';
import { registerPromptSource } from '../agents/prompts/registry';
import { addUsage, closeRun, EMPTY_USAGE, isFinal, openRun, type UsageAcc } from '../agents/runs';
import { DbError } from '../db/postgrest';
import { lookupCompany } from '../enrichment/companies';
import { LOG_PREFIX, type OpsEnv, type OutreachParams } from '../env';
import { notifyText } from '../notify/index';
import { checkCandidates, readCandidates, refsOf, storedCandidates, type CandidateRef, type Checked } from '../outreach/candidates';
import { allowedCountries } from '../outreach/countries';
import { DAILY_HARD_LIMIT, dailyLimit, firstDraftsToday } from '../outreach/limit';
import { openMailbox, type MailboxState } from '../outreach/mailbox';
import { OPENING_PROMPT, type Sender } from '../outreach/text';
import { closeLeftovers, draftFirstMail, dueProspects, followUp, type FirstResult, type FollowOutcome } from '../outreach/write';
import { RADAR_FLAG, radarSources } from '../radar/settings';
import { radarCandidates, radarDomains } from '../radar/store';
import { makePorts, type Ports } from '../ports/index';
import { makeP5Ports, type P5Ports } from '../ports/p5';
import { scraperDeps, type ScraperDeps } from '../scrapers/context';
import { DB, NOTIFY } from './steps';
import openingPrompt from '../agents/prompts/outreach/opening.v1.md';
import openingSchema from '../agents/prompts/outreach/opening.v1.schema.json';

registerPromptSource('outreach.opening@v1', openingPrompt, openingSchema as Record<string, unknown>);

export const OUTREACH_AGENT = 'outreach' as const;
export const OUTREACH_FLAG = 'agent.outreach' as const;
const WORK: WorkflowStepConfig = { retries: { limit: 2, delay: '30 seconds', backoff: 'exponential' }, timeout: '5 minutes' };
/** Companies tried for each draft that is wanted: some have no page, no general address or nothing to quote. */
const TRIES_PER_DRAFT = 3;
const LOOKUPS_DEFAULT = 10;
const LOOKUPS_MAX = 20;
const EMPLOYEES_MIN = 10;
const EMPLOYEES_MAX = 1_000;

export interface OutreachDeps {
  env: OpsEnv;
  ports: Ports;
  /** Only the text messages to the owner: the mail port of the same bundle is no part of this job. */
  p5: Pick<P5Ports, 'telegramText'>;
  step: WorkflowStep;
  scraper?: ScraperDeps;
  fetch?: typeof fetch;
}

export interface OutreachResult {
  outcome: 'exists' | 'flag_off' | 'refused' | 'done' | 'failed';
  run_id: string;
  state?: OutreachState;
  failed_step?: string;
}

export class OutreachWorkflow extends WorkflowEntrypoint<OpsEnv, OutreachParams> {
  async run(event: Readonly<WorkflowEvent<OutreachParams>>, step: WorkflowStep): Promise<unknown> {
    const { telegramText } = makeP5Ports(this.env);
    return runOutreach(event.payload, event.instanceId, { env: this.env, ports: makePorts(this.env), p5: { telegramText }, step });
  }
}

interface Settings {
  enabled: boolean;
  shadow: boolean;
  countries: string[];
  excluded: string[];
  sender: string;
  mailbox: string;
  privacy_published: boolean;
  max_per_day: number;
  max_lookups: number;
  employees_min: number;
  employees_max: number;
}

export function outreachSettings(flag: AgentFlag): Settings {
  const v = flag.value;
  const n = (key: string, fallback: number, max: number) => (typeof v[key] === 'number' && Number.isFinite(v[key]) && (v[key] as number) >= 0 ? Math.min(Math.floor(v[key] as number), max) : fallback);
  const s = (key: string) => (typeof v[key] === 'string' ? (v[key] as string).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80) : '');
  const { allowed, excluded } = allowedCountries(v.countries);
  return {
    enabled: flag.enabled, shadow: flag.mode === 'shadow', countries: allowed, excluded, sender: s('sender_name'), mailbox: s('mailbox'), privacy_published: v.privacy_published === true,
    max_per_day: dailyLimit(v.max_per_day), max_lookups: n('max_lookups_per_day', LOOKUPS_DEFAULT, LOOKUPS_MAX),
    employees_min: n('employees_min', EMPLOYEES_MIN, 1_000_000), employees_max: n('employees_max', EMPLOYEES_MAX, 1_000_000),
  };
}

function errorCode(e: unknown): string {
  if (e instanceof DbError) return `db_error ${e.status}${e.code ? ` ${e.code}` : ''}`;
  return e instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(e.name) && e.name !== 'Error' ? e.name : 'error';
}

const isMailboxState = (s: string): s is MailboxState => ['no_mailbox', 'permission_missing', 'reconnect_needed', 'google_unavailable'].includes(s);

export async function runOutreach(p: OutreachParams, instanceId: string, d: OutreachDeps): Promise<OutreachResult> {
  if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(String(p.date))) throw new NonRetryableError('invalid_params');
  const { env, ports, p5, step } = d;
  const db = ports.db;
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  let acc: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  let current = 'open-run';
  const run = <T>(name: string, cfg: WorkflowStepConfig, fn: () => Promise<T>): Promise<T> => {
    current = name;
    return step.do(name, cfg, fn as () => Promise<Rpc.Serializable<T>>) as Promise<T>;
  };

  const opened = await run('open-run', DB, () =>
    openRun(db, { agent: OUTREACH_AGENT, trigger: p.trigger === 'manual' ? 'manual' : 'cron', idempotency_key: `${OUTREACH_AGENT}:${p.date}`, workflow_name: 'outreach', workflow_instance_id: instanceId, prompt_version: OPENING_PROMPT, tenant_id: tenant }),
  );
  const runId = opened.run_id;
  if (!opened.created && isFinal(opened.status)) return { outcome: 'exists', run_id: runId };

  const follow: Record<string, number> = {};
  const first: Record<string, number> = {};
  const count = (into: Record<string, number>, key: string) => { into[key] = (into[key] ?? 0) + 1; };

  const refused = async (s: Pick<Settings, 'shadow' | 'excluded'>, state: OutreachState): Promise<OutreachResult> => {
    const isNew = await run('last-state', DB, async () => {
      const [last] = await db.select<{ output: { state?: unknown } | null }>('agent_runs', {
        columns: 'output', filters: [['agent', 'eq', OUTREACH_AGENT], ['status', 'in', ['succeeded', 'skipped']]], order: [{ column: 'started_at', ascending: false }], limit: 1,
      });
      return last?.output?.state !== state;
    });
    // Closed before the message: a message that fails cannot lead to a second one the next day.
    await run('close-run', DB, () => closeRun(db, runId, { status: 'skipped', output: { reason: 'refused', state, date: p.date, excluded: s.excluded.length, follow } }, acc));
    if (isNew && !s.shadow && state !== 'google_unavailable') {
      await run('notify-refused', NOTIFY, async () => (await notifyText(env, db, p5.telegramText, 'service_problem', `New companies: ${outreachStateText(state)}`)).outcome);
    }
    console.log(formatLogLine(LOG_PREFIX, 'outreach refused', { date: p.date, state }));
    return { outcome: 'refused', run_id: runId, state };
  };

  try {
    const s = await run('settings', DB, async () => {
      const v = outreachSettings(await readFlag(env, OUTREACH_FLAG, tenant));
      return { ...v, sender: v.sender !== '', mailbox: v.mailbox !== '' };
    });
    if (!s.enabled) {
      await run('close-run', DB, () => closeRun(db, runId, { status: 'skipped', output: { reason: 'flag_off', date: p.date } }, acc));
      return { outcome: 'flag_off', run_id: runId };
    }
    const limits = { countries: s.countries, employees_min: s.employees_min, employees_max: s.employees_max };
    if (s.shadow) {
      const seen = await run('candidates', DB, async () => {
        const r = await storedCandidates(db, limits, ports.clock.now());
        return { candidates: r.list.length, in_countries: r.in_countries };
      });
      await run('close-run', DB, () => closeRun(db, runId, { status: 'succeeded', output: { state: s.countries.length ? 'ok' : 'no_countries', date: p.date, shadow: true, ...seen } }, acc));
      return { outcome: 'done', run_id: runId };
    }
    if (!s.sender) return await refused(s, 'no_sender');
    if (!s.privacy_published) return await refused(s, 'no_privacy_note');
    if (!s.mailbox) return await refused(s, 'no_mailbox');
    const connected = await run('mailbox', DB, async () => {
      const m = await openMailbox(env, ports, { address: outreachSettings(await readFlag(env, OUTREACH_FLAG, tenant)).mailbox }, d.fetch);
      return typeof m === 'string' ? { state: m, id: '' } : { state: 'ok' as const, id: m.account_id };
    });
    if (connected.state !== 'ok') return await refused(s, connected.state);

    const live = async (): Promise<{ on: 'on' | 'switched_off' | typeof MONTHLY_CAP; sender: Sender }> => {
      const flag = await readFlag(env, OUTREACH_FLAG, tenant);
      const sender = { name: outreachSettings(flag).sender, site_origin: env.SITE_ORIGIN };
      if (!flag.enabled || flag.mode === 'shadow' || !sender.name) return { on: 'switched_off', sender };
      return { on: (await monthlyCapReached(env, ports, OUTREACH_FLAG, flag)) ? MONTHLY_CAP : 'on', sender };
    };

    // ----- seven days later -----
    const due = await run('due', DB, async () => {
      const now = ports.clock.now();
      await closeLeftovers(db, runId, now);
      return dueProspects(db, now, DAILY_HARD_LIMIT);
    });
    let stop: string | null = null;
    for (let i = 0; i < due.length && !stop; i++) {
      const r: FollowOutcome | 'switched_off' = await run(`follow-${i}`, WORK, async () => {
        // No model writes here, so the monthly cap does not count.
        const { on, sender } = await live();
        if (on === 'switched_off') return 'switched_off' as const;
        return followUp({ env, ports, sender, run_id: runId }, due[i], { countries: s.countries, mailbox_id: connected.id, open: (id) => openMailbox(env, ports, { id }, d.fetch) });
      });
      count(follow, r);
      if (r === 'switched_off') stop = r;
      // Only about the mailbox in the switch: rows of an older one are closed or put off (outreach/write.ts).
      else if (isMailboxState(r)) return await refused(s, r);
    }
    if (!stop && s.countries.length === 0) return await refused(s, 'no_countries');

    // ----- new companies -----
    const room = stop ? 0 : await run('room', DB, async () => Math.max(0, s.max_per_day - (await firstDraftsToday(db, ports.clock.now()))));
    let checked: Omit<Checked, 'list'> & { list: CandidateRef[] } = { list: [], lookups: 0, provider: 'not_needed' };
    let inCountries = 0;
    let fromRadar = 0;
    if (room > 0) {
      const stored = await run('candidates', DB, async () => {
        const now = ports.clock.now();
        const s1 = await storedCandidates(db, limits, now);
        const radar = await radarCandidates(db, { sources: radarSources(await readFlag(env, RADAR_FLAG, tenant)), limits, now });
        const picked = new Set(radar.flatMap((c) => [c.domain, c.lead_id]));
        return { list: refsOf([...radar, ...s1.list.filter((c) => !picked.has(c.domain) && !picked.has(c.lead_id))]), in_countries: s1.in_countries, radar: radar.length };
      });
      fromRadar = stored.radar;
      inCountries = stored.in_countries;
      checked = await run('check', WORK, async () => {
        const r = await checkCandidates(await readCandidates(db, stored.list, await radarDomains(db, stored.list)), limits, {
          wanted: room * TRIES_PER_DRAFT, max_lookups: s.max_lookups, lookup: (domain) => lookupCompany(env, { db, fetch: d.fetch, now: () => ports.clock.now() }, { domain, purpose: 'prospecting' }),
        });
        return { ...r, list: refsOf(r.list) };
      });
    }
    for (let i = 0; i < checked.list.length && !stop && (first.drafted ?? 0) < room; i++) {
      let r: FirstResult | { outcome: 'switched_off' | typeof MONTHLY_CAP; usage: [] };
      try {
        r = await run(`draft-${i}`, WORK, async () => {
          const { on, sender } = await live();
          if (on !== 'on') return { outcome: on, usage: [] as [] };
          const mailbox = await openMailbox(env, ports, { id: connected.id }, d.fetch);
          if (typeof mailbox === 'string') return { outcome: mailbox, usage: [] };
          return draftFirstMail(
            { env, ports, mailbox, sender, run_id: runId, max_per_day: s.max_per_day, scraper: d.scraper ?? scraperDeps(env, { db, browser: null }) },
            checked.list[i], { agent: OUTREACH_AGENT, run_id: runId, tenant_id: tenant, step: `draft-${i}` },
          );
        });
      } catch (e) {
        if (!(e instanceof Error) || !/llm_unavailable/.test(e.message)) throw e;
        r = { outcome: 'unavailable', usage: [] };
      }
      for (const u of r.usage) acc = addUsage(acc, u, 'opening');
      count(first, r.outcome);
      if (isMailboxState(r.outcome)) return await refused(s, r.outcome);
      if (['switched_off', MONTHLY_CAP, 'unavailable', 'limit'].includes(r.outcome)) stop = r.outcome;
    }

    await run('close-run', DB, () => closeRun(db, runId, {
      status: 'succeeded',
      output: { state: 'ok', date: p.date, countries: s.countries, excluded: s.excluded.length, in_countries: inCountries, ...(fromRadar ? { radar: fromRadar } : {}), fitting: checked.list.length, lookups: checked.lookups, provider: checked.provider, first, follow, ...(stop ? { stopped: stop } : {}) },
    }, acc));
    console.log(formatLogLine(LOG_PREFIX, 'outreach done', { date: p.date, drafted: first.drafted ?? 0, follow_ups: follow.drafted ?? 0, provider: checked.provider }));
    return { outcome: 'done', run_id: runId, state: 'ok' };
  } catch (e) {
    const failedStep = current;
    const code = errorCode(e);
    console.error(formatLogLine(LOG_PREFIX, 'outreach failed', { date: p.date, step: failedStep, code }));
    await run('close-failed', DB, () => closeRun(db, runId, { status: 'failed', error: `${failedStep}: ${code}`, output: { date: p.date, first, follow } }, acc));
    await run('alert-failed', NOTIFY, async () => (await notifyText(env, db, p5.telegramText, 'run_failed', `New companies ${p.date}: run failed at step ${failedStep} (${code}).`, { subject: { type: 'run', id: runId } })).outcome);
    return { outcome: 'failed', run_id: runId, failed_step: failedStep };
  }
}
