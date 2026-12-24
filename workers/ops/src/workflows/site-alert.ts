// SiteAlertWorkflow ('site-alert', binding SITE_ALERT): the Telegram message of a deploy whose site check failed (roadmap
// WP 1.6). Started by .github/workflows/seo-audit.yml (job alert) with `wrangler workflows trigger site-alert`, because
// the bot token is a secret of this Worker and not of the repository.
//
//   params   {run_id: '<GitHub run id>', checks: ['<check name>', ...]}; an empty list = the audit did not finish
//
// Rules
//   - The red run is the signal; this message only points at it. Nothing waits for it, and a refused message is a row in
//     notice_log like any other.
//   - The parameters choose, they do not write: the run id must be digits, a check counts only when it is in SITE_CHECKS,
//     and the text comes from here.
//   - One message per run: the instance id holds the run id and its attempt.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import type { OpsEnv } from '../env';
import { isTransient, notifyVia } from '../notify/index';
import { makePorts, type Ports } from '../ports/index';
import { SITE_CHECKS, siteCheck } from '../site-findings/checks';
import { NOTIFY } from './steps';

const ACTIONS = 'https://github.com/dimitrisvard/on-demand-craft-greece/actions';
/** The page of OWNER-TASKS.md A1: "Run workflow", action deploy, an earlier version id. */
export const ROLLBACK_URL = `${ACTIONS}/workflows/cf-site-production.yml`;

export interface SiteAlertDeps {
  env: OpsEnv;
  ports: Pick<Ports, 'db' | 'telegram' | 'clock'>;
  step: WorkflowStep;
}

export function siteAlertText(raw: unknown): { run_id: string; text: string } | null {
  const p = (typeof raw === 'object' && raw !== null ? raw : {}) as { run_id?: unknown; checks?: unknown };
  const run_id = String(p.run_id ?? '');
  if (!/^\d{1,20}$/.test(run_id)) return null;
  const names = Array.isArray(p.checks) ? [...new Set(p.checks.filter((c): c is string => typeof c === 'string' && Object.prototype.hasOwnProperty.call(SITE_CHECKS, c)))] : [];
  const what = names.length > 0 ? `The website check after the last deploy found something worse than before: ${names.map((c) => siteCheck(c).label).join(', ')}.` : 'The website check after the last deploy did not finish.';
  return { run_id, text: `${what}\nDetails: ${ACTIONS}/runs/${run_id}\nGo back to the version before: ${ROLLBACK_URL} (Run workflow, action deploy, the version ID of an earlier run)` };
}

export class SiteAlertWorkflow extends WorkflowEntrypoint<OpsEnv, unknown> {
  async run(event: Readonly<WorkflowEvent<unknown>>, step: WorkflowStep): Promise<unknown> {
    return runSiteAlert(event.payload, { env: this.env, ports: makePorts(this.env), step });
  }
}

export async function runSiteAlert(params: unknown, d: SiteAlertDeps): Promise<{ outcome: string; error?: string }> {
  const alert = siteAlertText(params);
  if (!alert) throw new NonRetryableError('invalid_params');
  const send = (retried: boolean) => notifyVia(d.env, d.ports, { type: 'service_problem', content: { text: alert.text, preview_off: true }, subject: { type: 'deploy', id: alert.run_id }, retried });
  const once = async (retried: boolean) => {
    const r = await send(retried);
    return { outcome: r.outcome as string, ...(r.error ? { error: r.error } : {}) };
  };
  const first = await d.step.do('notify', NOTIFY, () => once(true));
  if (first.outcome !== 'failed' || !isTransient(first.error)) return first;
  await d.step.sleep('wait', '1 minute');
  return d.step.do('notify-again', NOTIFY, () => once(false));
}
