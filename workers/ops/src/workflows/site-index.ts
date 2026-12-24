// SiteIndexWorkflow ('site-index', roadmap WP 3.1): keeps the Vectorize index site-v1 in line with the published pages.
//
// Started by
//   the schedule (job 'site-index', nightly)       instance site-index-<date>, run key site_index:<date>
//   content-daily, as its last step                refresh 'content': today's article and its translations
//   cf-ops.yml after a deploy with new migrations  refresh 'gh-<run id>': rows changed by a data migration
//   by hand                                        npx wrangler workflows trigger site-index
//                                                  '{"date":"<today>","refresh":"manual-1"}' (rebuild: true = everything)
//
//   open-run    agent_runs site_index; a final run exits
//   flag        agent.site_index off -> 'skipped' (flag_off), nothing read; no binding or gateway -> 'failed'
//               (config_missing); monthly AI cost cap reached -> 'skipped' (monthly_cap)
//   sync-<n>    parts of the work (site-index/sync.ts), each from where the last one stopped; the flag is read again
//               before each part. The first run fills the index in one go (about 60 parts)
//   sweep       vectors of pages that are no longer published
//   close-run   counts, estimated tokens and cost, vectors in the index; no page text
//
// Rules
//   - An index that is empty although the table has pages was deleted and made again: the run embeds everything.
//   - Every start runs the same full comparison. It reads each page once and embeds only what changed, so an extra
//     start costs next to nothing.
//   - Two runs at the same time are harmless: ids are content hashes, and the next night puts right what one of them
//     read a moment too early.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { need } from '../agents/config';
import { readFlag } from '../agents/flags';
import { MONTHLY_CAP, monthlyCapReached } from '../agents/monthly-cap';
import { closeRun, EMPTY_USAGE, isFinal, openRun, type UsageAcc } from '../agents/runs';
import { errorCode, isDay, tenantOf } from '../content/flag';
import type { OpsEnv, SiteIndexParams } from '../env';
import { makePorts, type Ports } from '../ports/index';
import { PAGE_SOURCES } from '../site-index/pages';
import { addCounts, EMBED_BATCH, NO_COUNTS, sweep, syncBatch, TABLE, type Cursor, type SyncCounts, type SyncDeps } from '../site-index/sync';
import { makeSiteVectors, type SiteVectors } from '../site-index/vectors';
import { DB } from './steps';

const AGENT = 'site_index' as const;
export const SITE_INDEX_FLAG = 'agent.site_index' as const;
export const SYNC_STEP: WorkflowStepConfig = { retries: { limit: 3, delay: '30 seconds', backoff: 'exponential' }, timeout: '10 minutes' };
/** Budget of one part. Pages are read 50 at a time, so a part of the first fill embeds about 1,000 sections in 20 calls. */
export const PART = { maxEmbed: 600, maxPages: 400 };
/** More parts than any plausible size of the site needs (120,000 sections). */
export const MAX_PARTS = 200;

export interface SiteIndexDeps {
  env: OpsEnv;
  ports: Ports;
  vectors: SiteVectors;
  step: WorkflowStep;
}

export interface SiteIndexResult {
  outcome: 'exists' | 'flag_off' | typeof MONTHLY_CAP | 'succeeded' | 'failed';
  run_id: string;
  failed_step?: string;
}

export class SiteIndexWorkflow extends WorkflowEntrypoint<OpsEnv, SiteIndexParams> {
  async run(event: Readonly<WorkflowEvent<SiteIndexParams>>, step: WorkflowStep): Promise<unknown> {
    return runSiteIndex(event.payload, event.instanceId, { env: this.env, ports: makePorts(this.env), vectors: makeSiteVectors(this.env), step });
  }
}

export async function runSiteIndex(p: SiteIndexParams, instanceId: string, d: SiteIndexDeps): Promise<SiteIndexResult> {
  if (!p || !isDay(p.date) || (p.refresh !== undefined && !/^[a-z0-9-]{1,40}$/.test(p.refresh))) throw new NonRetryableError('invalid_params');
  const { env, ports, vectors, step } = d;
  const { db } = ports;
  let current = 'open-run';
  const run = <T>(name: string, cfg: WorkflowStepConfig, fn: () => Promise<T>): Promise<T> => {
    current = name;
    return step.do(name, cfg, fn as () => Promise<Rpc.Serializable<T>>) as Promise<T>;
  };

  const opened = await run('open-run', DB, () =>
    openRun(db, {
      agent: AGENT,
      trigger: p.refresh === undefined ? 'cron' : p.refresh === 'content' ? 'workflow' : 'manual',
      idempotency_key: p.refresh === undefined ? `${AGENT}:${p.date}` : `${AGENT}:${p.date}:${p.refresh}`,
      workflow_name: 'site-index',
      workflow_instance_id: instanceId,
      tenant_id: tenantOf(env),
    }),
  );
  const runId = opened.run_id;
  if (!opened.created && isFinal(opened.status)) return { outcome: 'exists', run_id: runId };

  let counts: SyncCounts = { ...NO_COUNTS };
  let parts = 0;
  const usage = (): UsageAcc => ({ ...EMPTY_USAGE, embed_calls: Math.ceil(counts.embedded / EMBED_BATCH), embed_input_tokens: counts.tokens, cost_usd: counts.cost_usd, by_step: { sync: counts.cost_usd } });
  const output = () => ({ ...counts, cost_usd: Math.round(counts.cost_usd * 1e6) / 1e6, parts });
  const deps: SyncDeps = { db, embed: ports.embed, vectors, now: () => ports.clock.now(), meta: { agent: AGENT, run_id: runId, tenant_id: tenantOf(env) } };

  try {
    const start = await run('flag', DB, async () => {
      const flag = await readFlag(env, SITE_INDEX_FLAG);
      if (!flag.enabled) return { enabled: false, capped: false, rebuild: false };
      if (!env.AGENT_STUBS) need(env, 'AI', 'AI_GATEWAY_ID', 'SITE_INDEX');
      const capped = await monthlyCapReached(env, ports, SITE_INDEX_FLAG, flag);
      const empty = !capped && (await vectors.count()) === 0;
      return { enabled: true, capped, rebuild: p.rebuild === true || (empty && (await db.select(TABLE, { columns: 'id', limit: 1 })).length > 0) };
    });
    if (!start.enabled || start.capped) {
      const reason = start.enabled ? MONTHLY_CAP : 'flag_off';
      await run('close-run', DB, () => closeRun(db, runId, { status: 'skipped', output: { reason } }, usage()));
      return { outcome: reason, run_id: runId };
    }

    let at: Cursor | null = { source: PAGE_SOURCES[0], after: null };
    while (at) {
      if (parts === MAX_PARTS) throw new Error('too many parts');
      const from: Cursor = at;
      const r: { counts: SyncCounts; next: Cursor | null } | null = await run(`sync-${parts + 1}`, SYNC_STEP, async () =>
        (await readFlag(env, SITE_INDEX_FLAG)).enabled ? syncBatch(deps, from, { ...PART, rebuild: start.rebuild }) : null,
      );
      if (!r) {
        await run('close-run', DB, () => closeRun(db, runId, { status: 'skipped', output: { reason: 'flag_off', ...output() } }, usage()));
        return { outcome: 'flag_off', run_id: runId };
      }
      parts++;
      counts = addCounts(counts, r.counts);
      at = r.next;
    }
    const swept = await run('sweep', SYNC_STEP, () => sweep(deps));
    await run('close-run', DB, async () =>
      closeRun(db, runId, { status: 'succeeded', output: { ...output(), removed: counts.removed + swept.removed, gone_pages: swept.gone_pages, rebuild: start.rebuild, vectors: await vectors.count().catch(() => null) } }, usage()),
    );
    return { outcome: 'succeeded', run_id: runId };
  } catch (e) {
    const failedStep = current;
    await run('close-failed', DB, () => closeRun(db, runId, { status: 'failed', error: `${failedStep}: ${errorCode(e)}`, output: output() }, usage()));
    return { outcome: 'failed', run_id: runId, failed_step: failedStep };
  }
}
