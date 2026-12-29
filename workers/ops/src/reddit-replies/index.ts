// Drafted replies for Reddit leads (roadmap WP 6.5): a lead scored medium or high gets a helpful answer as a hand-over
// card (channel reddit_reply) with "Open thread" and the text to copy. The owner posts it himself, or not.
//
//   queueRedditReplies()   job of the 10-minute dispatcher: finds such leads, sends agent-events 'reddit-reply'
//   handleRedditReply()    the consumer: one run per lead (agent 'growth.reddit_reply', key = lead id), at most two model calls
//
// Rules
//   - Behind value.alert_mail of agent.growth.reddit (seeded false; alertMailOn()) with a monthly and a daily cap. Every
//     Reddit lead counts, from an alert mail or from the collector. Off or mode 'shadow' = nothing is read.
//   - Nothing here talks to Reddit. The channel is hand_over_only, so no sender can exist for it.
//   - The post goes to the model only inside <untrusted_post>. The answer is checked (check.ts); one that fails is asked for
//     once more, with the reasons in fixed words. Failing again, a post that is no question and a suspected injection end
//     without a draft: the lead stays in the list, and one scored high is announced without a text when it came from an
//     alert mail (the collector has announced its own already).
//   - When the alert matched a comment, the model and the card are told that the text is not the post.
//   - The button address is built from the thread id (threadUrl), never from text of the post or the mail.
//   - The text is stored in leads.suggested_response and in the draft, never over a text that is there already. A retry
//     after that point uses the stored text and makes no further model call.
//   - A run that a switch or the monthly cap stopped is taken up again while the lead is new (as in src/rfq-suggest/).
//   - agent_runs and log lines carry ids and codes only.

import { UUID_RE } from '../../../shared/src/agent-api';
import { plainLead } from '../../../shared/src/business/post-text';
import { DEFAULT_TENANT_ID, readFlag } from '../agents/flags';
import { monthlyCapReached } from '../agents/monthly-cap';
import { loadPrompt, registerPromptSource, selectPrompt } from '../agents/prompts/registry';
import { addUsage, applyDailyCap, checkpointRun, closeRun, EMPTY_USAGE, isFinal, openRun, usageFromRow } from '../agents/runs';
import type { Db } from '../db/postgrest';
import { getRun, patchRun } from '../db/repos/agent-runs';
import { createDraft } from '../drafts/index';
import type { OpsEnv } from '../env';
import { alertMailOn, COMMENT_NOTE, REDDIT_ALERT_FLAG, threadOf, threadUrl } from '../intake-routes/reddit-alert';
import { neutralise } from '../mail-in/intake';
import { notifyVia } from '../notify/index';
import type { JsonSchemaObject, LlmContent, Ports } from '../ports/index';
import type { AgentEventV1 } from '../queues/messages';
import answerPrompt from '../agents/prompts/reddit_reply/answer.v1.md';
import answerSchema from '../agents/prompts/reddit_reply/answer.v1.schema.json';
import { cleanReply, REPLY_PROBLEMS, replyProblems, type ReplyProblem } from './check';

registerPromptSource('reddit_reply.answer@v1', answerPrompt, answerSchema as Record<string, unknown>);

export const REPLY_AGENT = 'growth.reddit_reply' as const;
/** Leads younger than this get a draft: an old thread is not worth an answer. */
export const WINDOW_MS = 48 * 60 * 60_000;
/** Messages per tick. */
export const BATCH = 2;
/** Leads looked at per tick. */
const SCAN = 200;
/** Attempts of one message (queues/agent-events.ts). */
const LAST_ATTEMPT = 4;
const POST_MAX = 4_000;
const PAUSED: ReadonlySet<string> = new Set(['flag_off', 'monthly_cap']);

interface LeadRow {
  id: string;
  source: string;
  external_id: string | null;
  source_url: string | null;
  subreddit: string | null;
  title: string;
  body: string | null;
  auto_score: string | null;
  manual_score: string | null;
  status: string;
  suggested_response: string | null;
  discovered_at: string | null;
}
const COLUMNS = 'id,source,external_id,source_url,subreddit,title,body,auto_score,manual_score,status,suggested_response,discovered_at';

interface ReplyAnswer {
  can_answer: boolean;
  language: string;
  reply: string;
  injection_suspected: boolean;
}

const scoreOf = (l: LeadRow): string => l.manual_score || l.auto_score || 'low';
const wanted = (l: LeadRow): boolean => l.source === 'reddit' && l.status === 'new' && ['medium', 'high'].includes(scoreOf(l));

function isPaused(run: { status: string; error: string | null }): boolean {
  return run.status === 'skipped' && PAUSED.has(run.error ?? '');
}

/** The dispatcher job; answers the number of messages sent (leads scored high first, then the newest). */
export async function queueRedditReplies(env: OpsEnv, ports: Ports, now: Date): Promise<number> {
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  const flag = await readFlag(env, REDDIT_ALERT_FLAG, tenant);
  if (!alertMailOn(flag)) return 0;
  const { db } = ports;
  // A score set by hand counts before the automatic one (wanted()), so either column may bring a lead in.
  const found = new Map<string, LeadRow>();
  for (const column of ['manual_score', 'auto_score'] as const) {
    const some = await db.select<LeadRow & Record<string, unknown>>('leads', {
      columns: COLUMNS,
      filters: [['source', 'eq', 'reddit'], ['status', 'eq', 'new'], ['suggested_response', 'is', null], [column, 'in', ['medium', 'high']], ['discovered_at', 'gte', new Date(now.getTime() - WINDOW_MS).toISOString()]],
      order: [{ column: 'discovered_at', ascending: false }],
      limit: SCAN,
    });
    for (const r of some) if (wanted(r) && found.size < SCAN) found.set(r.id, r);
  }
  const rows = [...found.values()].sort((a, b) => Date.parse(b.discovered_at ?? '') - Date.parse(a.discovered_at ?? ''));
  if (rows.length === 0) return 0;
  const runs = await db.select<{ idempotency_key: string; status: string; error: string | null }>('agent_runs', {
    columns: 'idempotency_key,status,error',
    filters: [['agent', 'eq', REPLY_AGENT], ['idempotency_key', 'in', rows.map((r) => r.id)]],
    limit: SCAN,
  });
  const done = new Set(runs.filter((r) => !isPaused(r)).map((r) => r.idempotency_key));
  const open = rows.filter((r) => !done.has(r.id)).sort((a, b) => Number(scoreOf(b) === 'high') - Number(scoreOf(a) === 'high'));
  if (open.length === 0 || (await monthlyCapReached(env, ports, REDDIT_ALERT_FLAG, flag))) return 0;
  if (!env.AGENT_EVENTS) throw new Error('AGENT_EVENTS binding missing');
  const batch = open.slice(0, BATCH);
  for (const lead of batch) await env.AGENT_EVENTS.send({ v: 1, type: 'reddit-reply', lead_id: lead.id, tenant_id: tenant }, { contentType: 'json' });
  return batch.length;
}

/** The alert mail matched a comment of the thread, not its post. */
const isComment = (l: Pick<LeadRow, 'body'>): boolean => String(l.body ?? '').startsWith(COMMENT_NOTE);
const textOf = (l: Pick<LeadRow, 'body'>): string => (isComment(l) ? String(l.body).slice(COMMENT_NOTE.length).trim() : String(l.body ?? ''));
/** Rows of an alert mail carry the address we build; the collector stores its own and has announced a high one itself. */
const fromAlertMail = (l: LeadRow): boolean => l.external_id !== null && l.source_url === threadUrl(l.external_id);

/** Pure: the user turn. `refused` = why the draft before was not used, in our own words. */
export function postContent(lead: Pick<LeadRow, 'subreddit' | 'title' | 'body'>, refused: readonly ReplyProblem[] = []): LlmContent[] {
  const oneLine = (v: string | null, max: number) => neutralise(String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max));
  const block = [
    '<untrusted_post>',
    `Subreddit: ${oneLine(lead.subreddit, 40) || 'unknown'}`,
    `Title: ${oneLine(lead.title, 300)}`,
    '',
    neutralise(textOf(lead).slice(0, POST_MAX)) || '(no text, only the title is known)',
    '</untrusted_post>',
  ].join('\n');
  const user: LlmContent[] = [{ type: 'text', text: block }];
  if (isComment(lead)) user.push({ type: 'text', text: 'The text in the block is a comment somebody wrote in the thread, not the post. The post itself is not known, only its title.' });
  if (refused.length > 0) user.push({ type: 'text', text: `An earlier draft was refused because ${refused.map((p) => REPLY_PROBLEMS[p]).join('; ')}. Write a new one.` });
  return user;
}

function addressOf(lead: LeadRow): string | null {
  const id = lead.external_id ? threadUrl(lead.external_id.toLowerCase()) : null;
  const other = id ? null : threadOf(lead.source_url ?? '');
  return id ?? (other ? threadUrl(other.id) : null);
}

async function loadLead(db: Db, id: string): Promise<LeadRow | null> {
  const lead = (await db.select<LeadRow & Record<string, unknown>>('leads', { columns: COLUMNS, filters: [['id', 'eq', id]], limit: 1 }))[0];
  return lead ? plainLead(lead) : null;
}

type ReplyMessage = Extract<AgentEventV1, { type: 'reddit-reply' }>;

/** One message of the queue; a thrown error is tried again. */
export async function handleRedditReply(env: OpsEnv, ports: Ports, m: ReplyMessage, attempts: number): Promise<string> {
  if (!UUID_RE.test(m.lead_id ?? '') || !UUID_RE.test(m.tenant_id ?? '')) return 'bad_input';
  const { db } = ports;
  const flag = await readFlag(env, REDDIT_ALERT_FLAG, m.tenant_id);
  const stop = async (reason: 'flag_off' | 'not_needed' | 'monthly_cap'): Promise<string> => {
    if (attempts > 1) await closeOpenRun(db, m.lead_id, { status: 'skipped', error: reason });
    return reason;
  };
  if (!alertMailOn(flag)) return stop('flag_off');
  const lead = await loadLead(db, m.lead_id);
  const url = lead && addressOf(lead);
  // A text that is there on the first attempt was written by somebody else.
  if (!lead || !url || !wanted(lead) || (lead.suggested_response && attempts === 1)) return stop('not_needed');
  if (!lead.suggested_response && (await monthlyCapReached(env, ports, REDDIT_ALERT_FLAG, flag))) return stop('monthly_cap');

  const prompt = selectPrompt('reddit_reply.answer', flag);
  const run = await openRun(db, { agent: REPLY_AGENT, trigger: 'queue', idempotency_key: lead.id, subject_type: 'lead', subject_id: lead.id, prompt_version: prompt, tenant_id: m.tenant_id });
  const row = run.created ? null : await getRun(db, run.run_id);
  const paused = row !== null && isPaused(row);
  if (isFinal(run.status) && !paused) return 'exists';
  if (!run.created && !paused && attempts === 1) return 'running';
  if (paused) {
    const spent = Number(row.llm_calls) > 0;
    await patchRun(db, run.run_id, { status: 'running', error: null, finished_at: null, prompt_version: prompt, ...(spent ? {} : { started_at: ports.clock.now().toISOString() }) });
  }
  if ((run.created || paused) && (await applyDailyCap(env, ports, { run_id: run.run_id, agent: REPLY_AGENT, flag }))) return 'daily_cap';
  let acc = row ? usageFromRow(row) : { ...EMPTY_USAGE, by_step: {} };

  const withoutDraft = async (error: string, problems?: readonly ReplyProblem[]): Promise<string> => {
    if (scoreOf(lead) === 'high' && fromAlertMail(lead)) {
      const text = `Reddit lead scored high, without a drafted reply\n\n${lead.subreddit ?? 'Reddit'}: ${lead.title.slice(0, 200)}\n${url}`;
      await notifyVia(env, ports, { type: 'hot_lead', content: { text, preview_off: true }, subject: { type: 'run', id: run.run_id } });
    }
    await closeRun(db, run.run_id, { status: 'skipped', error, output: { reason: error, ...(problems ? { problems: [...problems] } : {}) } }, acc);
    return error;
  };

  let text = lead.suggested_response;
  let language: string | undefined;
  if (!text) {
    const loaded = await loadPrompt(prompt);
    let refused: ReplyProblem[] = [];
    for (let k = 1; k <= 2 && !text; k++) {
      const step = k === 1 ? 'answer' : 'answer-2';
      const r = await ports.llm.call<ReplyAnswer>({
        prompt,
        route: loaded.entry.route,
        system: loaded.system,
        user: postContent(lead, refused),
        schema: loaded.schema as unknown as JsonSchemaObject,
        maxTokens: loaded.entry.max_tokens,
        meta: { agent: REPLY_AGENT, run_id: run.run_id, tenant_id: m.tenant_id, step },
      });
      if (!r.ok) {
        if (r.usage) acc = addUsage(acc, r.usage, step);
        if ((r.retryable || r.code === 'budget') && attempts < LAST_ATTEMPT) {
          await checkpointRun(db, run.run_id, acc);
          throw new Error(`llm_unavailable: ${r.code}`);
        }
        await closeRun(db, run.run_id, { status: 'failed', error: `llm_${r.code}` }, acc);
        return 'failed';
      }
      acc = addUsage(acc, r.usage, step);
      if (r.value.injection_suspected) return withoutDraft('injection_suspected');
      if (!r.value.can_answer) return withoutDraft('no_question');
      const reply = cleanReply(r.value.reply);
      refused = replyProblems(reply);
      if (refused.length > 0) continue;
      text = reply;
      language = /^[a-z]{2}$/.test(r.value.language) ? r.value.language : undefined;
    }
    if (!text) return withoutDraft('no_usable_reply', refused);
    await checkpointRun(db, run.run_id, acc);
    const stored = await db.update('leads', { suggested_response: text, updated_at: ports.clock.now().toISOString() }, { filters: [['id', 'eq', lead.id], ['suggested_response', 'is', null]], returning: 'id' });
    if (stored.length === 0) {
      await closeRun(db, run.run_id, { status: 'skipped', error: 'not_needed' }, acc);
      return 'not_needed';
    }
  }

  const draft = await createDraft(env, ports, {
    channel: 'reddit_reply',
    source: 'growth.reddit',
    dedupe_key: lead.id,
    title: lead.title.slice(0, 120),
    body: text,
    target: lead.subreddit ?? 'Reddit',
    target_url: url,
    language,
    details: [
      { label: 'Score', value: scoreOf(lead) },
      ...(isComment(lead) ? [{ label: 'Match', value: 'a comment in the thread; the post itself was not known' }] : []),
      { label: 'Before posting', value: 'read the whole thread and the rules of the subreddit; the draft may know only an excerpt' },
    ],
    subject_type: 'lead',
    subject_id: lead.id,
    parent_run_id: run.run_id,
    trigger: 'queue',
    tenant_id: m.tenant_id,
  });
  await closeRun(db, run.run_id, { status: 'succeeded', output: { draft_id: draft.draft_id } }, acc);
  return 'drafted';
}

/** Closes the run of a lead when it is still 'running'; its cost stays on the row. */
async function closeOpenRun(db: Db, leadId: string, outcome: { status: 'skipped' | 'failed'; error: string }): Promise<void> {
  const rows = await db.select<{ id: string; status: string }>('agent_runs', { columns: 'id,status', filters: [['agent', 'eq', REPLY_AGENT], ['idempotency_key', 'eq', leadId]], limit: 1 });
  if (rows[0]?.status !== 'running') return;
  const row = await getRun(db, rows[0].id);
  await closeRun(db, rows[0].id, outcome, row ? usageFromRow(row) : { ...EMPTY_USAGE, by_step: {} });
}

/** The last attempt threw: the run does not stay 'running'. */
export async function failRedditReply(ports: Ports, m: ReplyMessage): Promise<void> {
  await closeOpenRun(ports.db, m.lead_id, { status: 'failed', error: 'reply_failed' });
}
