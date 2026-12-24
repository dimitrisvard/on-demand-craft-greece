// ContentLinksWorkflow ('content-links', instance content-links-<YYYY-MM-DD>): the nightly link pass over every
// stored article (SEO work order 2026-12-15, Phases 2.1 and 2.3). Started by the schedule (job 'content-links').
//
//   open-run        agent_runs content_daily.links, key content_daily.links:<date>; a final run exits
//   flag            agent.content_daily off -> 'skipped' (flag_off). The pass runs while generation is paused
//                   (value.steps ["sitemap"]) as well: it only repairs stored rows. value.links_pass "scan" or mode
//                   shadow makes it a dry run (counts, no writes).
//   links-<lang>    one step per language (14, English first): the context (all articles, the pool) is read, then
//                   pages of 100 rows; a changed row saves its previous content to article_revisions (change set
//                   links-<date>) and is updated, guarded by its updated_at (content/link-pass-db.ts)
//   pool-iso,       Mondays (UTC) only: the weekly check of the outbound link pool (content/pool-check.ts). ISO
//   pool-web-<n>    catalogue pages against ISO Open Data in one step, the other entries by request in chunks of 40;
//                   statuses and last-check columns updated (not in a dry run). A failing pool step is recorded in the
//                   run output (pool_error) and does not fail the link pass.
//   meta-plan,      the meta repair (content/meta-repair.ts, Phase 4): ids of published rows whose meta title, meta
//   meta-<n>        description or excerpt break the rules, English first; then chunks of 20 rows, at most 900 a night:
//                   rule fixes first, the model (content_daily.meta_repair@v1) only for what still fails; previous
//                   values to article_revisions (change set meta-<date>). value.meta_repair "off" skips it. A failing
//                   meta step is recorded in the run output (meta_error) and does not fail the run. Above the monthly
//                   AI cost cap only the rule fixes run (output.meta_model 'monthly_cap').
//   close-run       totals and per-language counts, samples of unmapped and hand-written external addresses, and on
//                   Mondays the pool report (blocked, dead, withdrawn ISO entries and the articles citing them)
//
// Rules
//   - The pass is linkPass() of workers/shared: legacy anchors to references, addresses computed for the language,
//     spacing around inline elements. It is idempotent, so a repeated or retried step changes nothing more.
//   - A failed language step is retried; after the retries the run closes 'failed' with the step name.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { LANGUAGES } from '../../../../middleware/types';
import { readFlag } from '../agents/flags';
import { MONTHLY_CAP, monthlyCapReached } from '../agents/monthly-cap';
import { addUsage, closeRun, EMPTY_USAGE, isFinal, openRun, type UsageAcc } from '../agents/runs';
import { callGemini, geminiFailureUsage } from '../content/gemini-chain';
import { addMetaReports, emptyMetaReport, META_REPAIR_CHUNK, META_REPAIR_MAX_PER_RUN, META_REPAIR_PROMPT_ID, metaRepairCandidates, repairMetaRows, type MetaRepairReport } from '../content/meta-repair';
import type { LlmUsage } from '../ports/index';
import { makeP5Ports, type P5Ports } from '../ports/p5';
import { CONTENT_FLAG, errorCode, isDay, snapshotFlag, tenantOf } from '../content/flag';
import { addReports, emptyReport, linkPassForLanguage, loadLinkData, type LinkPassReport } from '../content/link-pass-db';
import { addPoolReports, checkIsoEntries, checkWebEntries, emptyPoolReport, POOL_CHECK_CHUNK, poolCheckTargets, type PoolCheckReport } from '../content/pool-check';
import type { ContentLinksParams, OpsEnv } from '../env';
import { makePorts, type Ports } from '../ports/index';
import { DB } from './steps';

const AGENT = 'content_daily.links' as const;
export const LINKS_STEP: WorkflowStepConfig = { retries: { limit: 3, delay: '30 seconds', backoff: 'exponential' }, timeout: '10 minutes' };

export interface ContentLinksDeps {
  env: OpsEnv;
  ports: Ports;
  step: WorkflowStep;
  /** fetch for the pool check (the global fetch when absent). */
  fetch?: typeof fetch;
  /** Model ports of the meta repair (makeP5Ports(env) when absent). */
  p5?: P5Ports;
  /** Waits between same-model attempts of the Gemini chain (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
}

export const META_STEP: WorkflowStepConfig = { retries: { limit: 1, delay: '1 minute', backoff: 'constant' }, timeout: '15 minutes' };

export const POOL_STEP: WorkflowStepConfig = { retries: { limit: 2, delay: '1 minute', backoff: 'exponential' }, timeout: '10 minutes' };

/** True on the day the weekly pool check runs (Monday, UTC). */
export function isPoolCheckDay(date: string): boolean {
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 1;
}

export interface ContentLinksResult {
  outcome: 'exists' | 'flag_off' | 'succeeded' | 'failed';
  run_id: string;
  failed_step?: string;
}

export class ContentLinksWorkflow extends WorkflowEntrypoint<OpsEnv, ContentLinksParams> {
  async run(event: Readonly<WorkflowEvent<ContentLinksParams>>, step: WorkflowStep): Promise<unknown> {
    return runContentLinks(event.payload, event.instanceId, { env: this.env, ports: makePorts(this.env), step });
  }
}

export async function runContentLinks(p: ContentLinksParams, instanceId: string, d: ContentLinksDeps): Promise<ContentLinksResult> {
  if (!p || !isDay(p.date)) throw new NonRetryableError('invalid_params');
  const { env, ports, step } = d;
  const db = ports.db;
  const date = p.date;
  let acc: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  let current = 'open-run';
  const run = <T>(name: string, cfg: WorkflowStepConfig, fn: () => Promise<T>): Promise<T> => {
    current = name;
    return step.do(name, cfg, fn as () => Promise<Rpc.Serializable<T>>) as Promise<T>;
  };

  const opened = await run('open-run', DB, () =>
    openRun(db, {
      agent: AGENT,
      trigger: 'cron',
      idempotency_key: `${AGENT}:${date}`,
      workflow_name: 'content-links',
      workflow_instance_id: instanceId,
      tenant_id: tenantOf(env),
    }),
  );
  const runId = opened.run_id;
  if (!opened.created && isFinal(opened.status)) return { outcome: 'exists', run_id: runId };

  try {
    const flag = await run('flag', DB, async () => {
      const f = await readFlag(env, CONTENT_FLAG);
      const snap = snapshotFlag(f);
      const meta = f.value?.meta_repair !== 'off';
      const capped = snap.enabled && meta && (await monthlyCapReached(env, ports, CONTENT_FLAG, f));
      return { enabled: snap.enabled, scan: f.value?.links_pass === 'scan' || snap.mode === 'shadow', meta, capped };
    });
    if (!flag.enabled) {
      await run('close-run', DB, () => closeRun(db, runId, { status: 'skipped', output: { reason: 'flag_off' } }, acc));
      return { outcome: 'flag_off', run_id: runId };
    }
    const write = !flag.scan;
    const changeSet = `links-${date}`;
    let total: LinkPassReport = emptyReport();
    const byLang: Record<string, { scanned: number; changed: number; written: number; skipped: number }> = {};
    for (const lang of LANGUAGES) {
      const r = await run(`links-${lang}`, LINKS_STEP, async () => {
        const data = await loadLinkData(db);
        return linkPassForLanguage(db, lang, data, { write, changeSet });
      });
      byLang[lang] = { scanned: r.scanned, changed: r.changed, written: r.written, skipped: r.skipped };
      total = addReports(total, r);
    }
    let pool: PoolCheckReport | undefined;
    let poolError: string | undefined;
    if (isPoolCheckDay(date)) {
      const fetchImpl = d.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
      const o = { fetch: fetchImpl, now: `${date}T03:20:00.000+00:00`, write };
      try {
        const targets = await run('pool-targets', DB, () => poolCheckTargets(db));
        pool = await run('pool-iso', POOL_STEP, () => checkIsoEntries(db, targets.iso, o));
        for (let i = 0; i < targets.web.length; i += POOL_CHECK_CHUNK) {
          const chunk = targets.web.slice(i, i + POOL_CHECK_CHUNK);
          const r = await run(`pool-web-${i / POOL_CHECK_CHUNK + 1}`, POOL_STEP, () => checkWebEntries(db, chunk, o));
          pool = addPoolReports(pool ?? emptyPoolReport(), r);
        }
      } catch (e) {
        poolError = `${current}: ${errorCode(e)}`;
      }
    }
    let meta: (MetaRepairReport & { candidates: number; by_rule_only: number; needs_model: number }) | undefined;
    let metaError: string | undefined;
    if (flag.meta) {
      try {
        const plan = await run('meta-plan', DB, () => metaRepairCandidates(db));
        const ids = plan.ids.slice(0, META_REPAIR_MAX_PER_RUN);
        let report = emptyMetaReport();
        const p5 = d.p5 ?? makeP5Ports(env);
        for (let i = 0; i < ids.length; i += META_REPAIR_CHUNK) {
          const chunk = ids.slice(i, i + META_REPAIR_CHUNK);
          const r = await run(`meta-${i / META_REPAIR_CHUNK + 1}`, META_STEP, async () => {
            const usage: LlmUsage[] = [];
            const rep = await repairMetaRows(db, chunk, {
              write,
              changeSet: `meta-${date}`,
              rulesOnly: flag.capped,
              call: async (prompt) => {
                try {
                  const answer = await callGemini(p5.textLlm, prompt, {
                    meta: { agent: AGENT, run_id: runId, tenant_id: tenantOf(env), step: 'meta-repair', prompt: META_REPAIR_PROMPT_ID },
                    ...(d.sleep ? { sleep: d.sleep } : {}),
                  });
                  usage.push(...answer.usage);
                  return answer.text;
                } catch (e) {
                  usage.push(...geminiFailureUsage(e));
                  throw e;
                }
              },
            });
            return { report: rep, usage };
          });
          report = addMetaReports(report, r.report);
          for (const u of r.usage) acc = addUsage(acc, u, 'meta-repair');
        }
        meta = { ...report, candidates: plan.ids.length, by_rule_only: plan.byRule, needs_model: plan.byModel };
      } catch (e) {
        metaError = `${current}: ${errorCode(e)}`;
      }
    }
    const output = {
      write,
      change_set: changeSet,
      ...total,
      by_lang: byLang,
      ...(pool ? { pool } : {}),
      ...(poolError ? { pool_error: poolError } : {}),
      ...(meta ? { meta } : {}),
      ...(metaError ? { meta_error: metaError } : {}),
      ...(flag.capped ? { meta_model: MONTHLY_CAP } : {}),
    };
    await run('close-run', DB, () => closeRun(db, runId, { status: 'succeeded', output }, acc));
    return { outcome: 'succeeded', run_id: runId };
  } catch (e) {
    const failedStep = current;
    try {
      await run('close-run-failed', DB, () => closeRun(db, runId, { status: 'failed', error: `${failedStep}: ${errorCode(e)}` }, acc));
    } catch {
      /* the run row stays 'running'; the next day's instance is independent */
    }
    return { outcome: 'failed', run_id: runId, failed_step: failedStep };
  }
}
