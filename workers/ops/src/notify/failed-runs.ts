// Failed runs nobody announced (roadmap WP 1.4): many jobs only close their run 'failed' (a reply mail, a scan, the
// mail poller, a stuck CAD job). announceFailedRuns() runs on every dispatcher tick (10 minutes) while the flag
// agent.daily_digest is on and names them in one message; with the flag off nothing is read or sent, as before.
//
// Rules
//   - Named: every run closed 'failed' in the last WINDOW_MS (older ones are only counted in the digest), once.
//   - Not named here:
//       a run with its own message: a row 'run_failed' or 'service_problem' of that run in notice_log, unless that
//         message was lost to a passing error; or a failure card (output.card_kind), whoever closed the run since
//       a trial run (output.shadow): it is silent on purpose
//       a tool call of an assistant and a text made on a dashboard page: whoever asked sees the error at once
//   - Work that starts again by itself (every cron run, the articles, their suggested questions, the collectors), and
//     the website assistant, the drawing check and the phone assistant, whose visitors or callers notice the error
//     themselves (a call that failed has its own message as well), is named once a day per
//     agent, its own message included, so a job that fails every 10 minutes is not 144 messages. The digest has the
//     full number. Everything else (a customer's mail, a CAD file, a campaign) is named every time.
//   - The message holds agent names and numbers only. A failure breaks the quiet hours (rules.ts).
//   - One row per named run (key 'run:<id>'). After a passing error no row is written and the next tick tries again; a
//     refusal is final and the digest counts it.

import { readFlag } from '../agents/flags';
import type { Row } from '../db/postgrest';
import { readAll } from '../digest/collect';
import type { OpsEnv } from '../env';
import { DEFAULT_ORIGIN, inWords, NAMED_AGENTS, SETTLE_MS, tally, type DigestPorts } from './digest';
import { DIGEST_FLAG, isTransient, NOTICE_TABLE, notify, telegramChannel } from './index';
import { ruleFor } from './rules';

export const WINDOW_MS = 60 * 60_000;
/** A job that starts again by itself is named once in this time. */
export const REPEAT_MS = 24 * 60 * 60_000;
/** Ids per query. */
const CHUNK = 50;

function startsAgain(run: Row): boolean {
  return run.trigger === 'cron' || /^(content_daily|growth)(\.|$)|^(chat(_questions)?|phone|drawing_check)$/.test(String(run.agent));
}

function answeredAtOnce(run: Row): boolean {
  return run.trigger === 'mcp' || (run.trigger === 'dashboard' && /^content_daily(\.|$)/.test(String(run.agent)));
}

/** The number of runs that were named (or whose message was refused). */
export async function announceFailedRuns(env: OpsEnv, ports: DigestPorts, now: Date): Promise<number> {
  if (!(await readFlag(env, DIGEST_FLAG)).enabled) return 0;
  const { db } = ports;
  const at = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const runs = await readAll<Row>(db, 'agent_runs', 'id,agent,trigger,finished_at', [['status', 'eq', 'failed'], ['finished_at', 'gte', at(REPEAT_MS)], ['finished_at', 'lt', at(SETTLE_MS)]]);
  const recent = runs.filter((r) => Date.parse(String(r.finished_at)) >= now.getTime() - WINDOW_MS && !answeredAtOnce(r));
  if (recent.length === 0) return 0;

  // A job may send its message before it closes the run: look a little further back than the runs go.
  const rows = await readAll<Row>(db, NOTICE_TABLE, 'id,outcome,error,subject_id', [['notice_type', 'in', ['run_failed', 'service_problem']], ['subject_type', 'eq', 'run'], ['created_at', 'gte', at(REPEAT_MS + WINDOW_MS)]]);
  const told = new Set(rows.filter((r) => r.outcome !== 'failed' || !isTransient(String(r.error))).map((r) => String(r.subject_id)));
  const toldAgents = new Set(runs.filter((r) => told.has(String(r.id)) && startsAgain(r)).map((r) => String(r.agent)));
  const open = recent.filter((r) => !told.has(String(r.id)) && !(startsAgain(r) && toldAgents.has(String(r.agent))));

  const silent = new Set<string>();
  for (let i = 0; i < open.length; i += CHUNK) {
    const outputs = await db.select<Row>('agent_runs', { columns: 'id,output', filters: [['id', 'in', open.slice(i, i + CHUNK).map((r) => String(r.id))]] });
    for (const r of outputs) {
      const o = r.output as { card_kind?: unknown; shadow?: unknown } | null;
      if (o?.card_kind === 'failure' || o?.shadow === true) silent.add(String(r.id));
    }
  }
  const named = open.filter((r) => !silent.has(String(r.id)));
  if (named.length === 0) return 0;

  const origin = (env.SITE_ORIGIN || DEFAULT_ORIGIN).replace(/\/+$/, '');
  const text = `Failed runs: ${named.length} (${inWords(tally(named, 'agent'), (a) => a, NAMED_AGENTS)})\n${origin}${ruleFor('run_failed').path}`;
  // db null: the rows below, one per run, take the place of the message's own row.
  const sent = await notify({ env, db: null, channel: telegramChannel(ports.telegram), now: () => now }, { type: 'run_failed', content: { text } });
  if (sent.outcome === 'failed' && isTransient(sent.error)) return 0;
  await db.insert(NOTICE_TABLE, named.map((r) => ({
    id: crypto.randomUUID(), notice_type: 'run_failed', channel: 'telegram', outcome: sent.outcome, error: sent.error ?? null,
    subject_type: 'run', subject_id: r.id, notice_key: `run:${String(r.id)}`, created_at: now.toISOString(),
  })), { onConflict: ['notice_key'], ignoreDuplicates: true });
  return named.length;
}
