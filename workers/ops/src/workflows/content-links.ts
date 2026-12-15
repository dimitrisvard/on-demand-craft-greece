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
//   close-run       totals and per-language counts, samples of unmapped and hand-written external addresses
//
// Rules
//   - The pass is linkPass() of workers/shared: legacy anchors to references, addresses computed for the language,
//     spacing around inline elements. It is idempotent, so a repeated or retried step changes nothing more.
//   - A failed language step is retried; after the retries the run closes 'failed' with the step name.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { LANGUAGES } from '../../../../middleware/types';
import { readFlag } from '../agents/flags';
import { closeRun, EMPTY_USAGE, isFinal, openRun } from '../agents/runs';
import { CONTENT_FLAG, errorCode, isDay, snapshotFlag, tenantOf } from '../content/flag';
import { addReports, emptyReport, linkPassForLanguage, loadLinkData, type LinkPassReport } from '../content/link-pass-db';
import type { ContentLinksParams, OpsEnv } from '../env';
import { makePorts, type Ports } from '../ports/index';
import { DB } from './steps';

const AGENT = 'content_daily.links' as const;
export const LINKS_STEP: WorkflowStepConfig = { retries: { limit: 3, delay: '30 seconds', backoff: 'exponential' }, timeout: '10 minutes' };

export interface ContentLinksDeps {
  env: OpsEnv;
  ports: Ports;
  step: WorkflowStep;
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
  const acc = { ...EMPTY_USAGE, by_step: {} };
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
      return { enabled: snap.enabled, scan: f.value?.links_pass === 'scan' || snap.mode === 'shadow' };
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
    const output = { write, change_set: changeSet, ...total, by_lang: byLang };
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
