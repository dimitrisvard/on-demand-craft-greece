// The fact check of a draft (roadmap WP 7.1): a second model step that compares every paragraph with the sources. It runs
// from the queue "translations" (message kind 'fact_check'), so the daily workflow and the dashboard never wait for it.
//
//   openReview(db, id, state)        the row that holds an article back until a person publishes it
//   requestCheck(env, db, id, run)   state 'waiting' and one message; a check that cannot be queued is 'failed'
//   handleFactCheck(msg, …)          the check itself: only paragraphs without a result are sent
//
// Rules
//   - The model names statements and proofs, evaluate.ts decides. A paragraph the answer leaves out, or an answer that
//     does not fit it, is asked for once more and then stays 'not checked', which blocks publishing.
//   - A provider error is retried by the queue; the last delivery, the cost limit and a switched-off check set the state
//     to 'failed' or 'off'. Nothing here ever releases an article.
//   - Results are stored after every call, so a retry does not pay twice.
//   - The newest request of an article owns its row (request_id): a check that was overtaken by a save or by "check again"
//     stops without writing.
//   - The switch is read from the database: a KV copy that cannot be read is not a switched-off check.
//   - The draft and the sources go to the model as JSON and lines in data blocks. Runs and logs hold counts and codes.

import type { ReviewState } from '../../../shared/src/business/article-review';
import { formatLogLine } from '../../../shared/src/http/log';
import { loadPrompt, registerPromptSource, selectPrompt } from '../agents/prompts/registry';
import promptText from '../agents/prompts/content_daily/fact_check.v1.md';
import promptSchema from '../agents/prompts/content_daily/fact_check.v1.schema.json';
import { MONTHLY_CAP } from '../agents/monthly-cap';
import { addUsage, checkpointRun, closeRun, EMPTY_USAGE, isFinal, openRun, usageFromRow, type UsageAcc } from '../agents/runs';
import { engineCapReached, engineSettings, FACT_CHECK_AGENT, storedContentFlag } from '../content/engine';
import { errorCode, tenantOf } from '../content/flag';
import type { Db } from '../db/postgrest';
import { getRun } from '../db/repos/agent-runs';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { notifyText } from '../notify/index';
import type { Ports } from '../ports/index';
import type { P5Ports } from '../ports/p5';
import type { FactCheckMessageV1 } from '../queues/messages';
import { readAnswer, resultOf, viewOf, type ReviewRow, type SegmentResult, type Statement } from './evaluate';
import { segmentsOf, type ArticleTexts, type Segment } from './segments';
import { sourcesFor, sourceText, type Source } from './sources';

registerPromptSource('content_daily.fact_check@v1', promptText, promptSchema as Record<string, unknown>);

const TABLE = 'article_reviews';
/** Paragraphs of one call: the answer repeats their statements, so it must fit the output limit. */
const BATCH_SEGMENTS = 16;
const BATCH_CHARS = 4_000;
/** Calls of one check; a normal article needs about eight. */
const CALLS_MAX = 40;
/** The last delivery of the queue (max_retries 5). */
const LAST_ATTEMPT = 6;
const RETRY_S = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isFactCheckMessage = (b: unknown): b is FactCheckMessageV1 => {
  const x = b as Record<string, unknown> | null;
  return typeof x === 'object' && x !== null && x.v === 1 && x.kind === 'fact_check' && typeof x.article_id === 'string' && UUID.test(x.article_id) && typeof x.request_id === 'string' && UUID.test(x.request_id)
    && (x.parent_run_id === null || (typeof x.parent_run_id === 'string' && UUID.test(x.parent_run_id)));
};

export type ReviewedArticle = Record<string, unknown> & ArticleTexts & { id: string; language: string; slug: string; status: string | null; translation_id: string | null; updated_at: string | null };

export async function loadReview(db: Db, articleId: string): Promise<ReviewRow | null> {
  return (await db.select<ReviewRow>(TABLE, { columns: 'article_id,state,checks,confirmed,error,request_id,released_at,created_at,updated_at', filters: [['article_id', 'eq', articleId]], limit: 1 }))[0] ?? null;
}

export async function loadArticle(db: Db, id: string): Promise<ReviewedArticle | null> {
  return (await db.select<ReviewedArticle>('articles', { columns: 'id,language,slug,status,title,content,excerpt,meta_title,meta_description,translation_id,updated_at', filters: [['id', 'eq', id]], limit: 1 }))[0] ?? null;
}

/** An open review: the article cannot become 'published' (hook of table articles). */
export const reviewOpen = async (db: Db, articleId: string): Promise<boolean> => {
  const r = await loadReview(db, articleId);
  return r !== null && r.released_at === null;
};

export async function openReview(db: Db, articleId: string, state: ReviewState): Promise<void> {
  await db.insert(TABLE, { article_id: articleId, state }, { onConflict: ['article_id'], ignoreDuplicates: true });
}

const setState = (db: Db, id: string, state: ReviewState, error: string | null, more: Record<string, unknown> = {}): Promise<unknown> =>
  db.update(TABLE, { state, error, updated_at: new Date().toISOString(), ...more }, { filters: [['article_id', 'eq', id], ['released_at', 'is', null]] });

/** A write of the check `requestId`; false when the row is released or belongs to a newer request. */
async function writeAs(db: Db, articleId: string, requestId: string, values: Record<string, unknown>): Promise<boolean> {
  const row = await loadReview(db, articleId);
  if (!row || !owns(row, requestId)) return false;
  const rows = await db.update(TABLE, { ...values, updated_at: new Date().toISOString() }, { filters: [['article_id', 'eq', articleId], ['released_at', 'is', null], row.request_id === null ? ['request_id', 'is', null] : ['request_id', 'eq', requestId]], returning: 'article_id' });
  return rows.length === 1;
}

const owns = (r: ReviewRow, requestId: string): boolean => r.released_at === null && (r.request_id === null || r.request_id === requestId);

/** Asks for a check; false when it could not be queued (the state then says so). `checks`: the results it starts from. */
export async function requestCheck(env: OpsEnv, db: Db, articleId: string, parentRunId: string | null, checks?: ReviewRow['checks']): Promise<boolean> {
  const request_id = crypto.randomUUID();
  await setState(db, articleId, 'waiting', null, { request_id, ...(checks ? { checks } : {}) });
  try {
    if (!env.TRANSLATIONS) throw new Error('config_missing: TRANSLATIONS');
    await env.TRANSLATIONS.send({ v: 1, kind: 'fact_check', article_id: articleId, request_id, parent_run_id: parentRunId } satisfies FactCheckMessageV1);
    return true;
  } catch (e) {
    console.error(formatLogLine(LOG_PREFIX, 'fact check not queued', { article: articleId, code: errorCode(e) }));
    await setState(db, articleId, 'failed', 'not_queued');
    return false;
  }
}

class Done {
  constructor(readonly status: 'succeeded' | 'skipped' | 'failed', readonly output: Record<string, unknown>, readonly error?: string) {}
}

export async function handleFactCheck(msg: Message<FactCheckMessageV1>, env: OpsEnv, ports: Ports, p5: P5Ports): Promise<void> {
  const m = msg.body;
  const { db } = ports;
  const log = (event: string, fields: Record<string, string | number | boolean>): void => console.log(formatLogLine(LOG_PREFIX, event, { article: m.article_id, attempt: msg.attempts, ...fields }));
  let runId: string;
  let acc: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  try {
    const opened = await openRun(db, { agent: FACT_CHECK_AGENT, trigger: 'queue', idempotency_key: `${FACT_CHECK_AGENT}:${m.article_id}:${m.request_id}`, parent_run_id: m.parent_run_id ?? undefined, subject_type: 'article', subject_id: m.article_id, tenant_id: tenantOf(env) });
    runId = opened.run_id;
    if (!opened.created) {
      if (isFinal(opened.status)) return msg.ack();
      const row = await getRun(db, runId);
      if (row) acc = usageFromRow(row);
    }
  } catch (e) {
    log('fact check run open failed', { code: errorCode(e) });
    return msg.retry();
  }
  let done: Done;
  try {
    done = await check(m, runId, env, ports, async (usage) => {
      acc = addUsage(acc, usage, 'fact-check');
      await checkpointRun(db, runId, acc).catch(() => {});
    });
  } catch (e) {
    const code = errorCode(e);
    log('fact check failed', { code });
    if (msg.attempts < LAST_ATTEMPT && !(e instanceof FinalError)) {
      await checkpointRun(db, runId, acc).catch(() => {});
      return msg.retry({ delaySeconds: RETRY_S * msg.attempts });
    }
    done = new Done('failed', { attempts: msg.attempts }, code);
    try {
      await writeAs(db, m.article_id, m.request_id, { state: 'failed', error: code });
    } catch {
      // Still 'waiting': the article stays blocked, and the page offers to check again.
    }
  }
  try {
    await closeRun(db, runId, { status: done.status, output: done.output, ...(done.error ? { error: done.error } : {}) }, acc);
  } catch (e) {
    log('fact check run close failed', { code: errorCode(e) });
    return msg.attempts < LAST_ATTEMPT ? msg.retry() : msg.ack();
  }
  msg.ack();
  // Only the check that came with a new draft tells; one that a person asked for is seen on the page.
  if (m.parent_run_id !== null && (done.status !== 'skipped' || done.error === MONTHLY_CAP || done.output.reason === 'flag_off')) await tell(env, db, p5, m.article_id).catch((e) => log('fact check notice failed', { code: errorCode(e) }));
}

/** An answer that a retry would not change. */
class FinalError extends Error {}

/** One notice when the draft can be read. */
async function tell(env: OpsEnv, db: Db, p5: P5Ports, id: string): Promise<void> {
  const [article, review] = [await loadArticle(db, id), await loadReview(db, id)];
  if (!article || !review || review.released_at !== null) return;
  await notifyText(env, db, p5.telegramText, 'content_notice', draftNotice(env.SITE_ORIGIN, article, (await viewOf(article, review)).open, review.state), { subject: { type: 'article', id } });
}

export function draftNotice(origin: string, article: { id: string; title: string }, open: number, state: ReviewState): string {
  const how = state === 'checked'
    ? open === 0 ? 'The fact check found a source for every number, standard and claim.' : `The fact check marked ${open} place(s) without a source.`
    : state === 'off' ? 'It was written without a fact check.' : 'The fact check did not finish: the text needs your eyes, or check it again.';
  return `Article draft ready to read: "${article.title}". ${how} It goes online only when you publish it: ${new URL(`/dashboard/blog/edit/${article.id}`, origin).href}`;
}

async function check(m: FactCheckMessageV1, runId: string, env: OpsEnv, ports: Ports, bill: (usage: Parameters<typeof addUsage>[1]) => Promise<void>): Promise<Done> {
  const { db } = ports;
  const review = await loadReview(db, m.article_id);
  const article = await loadArticle(db, m.article_id);
  if (!review || !article || review.released_at !== null) return new Done('skipped', { reason: 'no_open_review' });
  const mine = (values: Record<string, unknown>): Promise<boolean> => writeAs(db, m.article_id, m.request_id, values);
  const overtaken = new Done('skipped', { reason: 'newer_request' });
  if (!owns(review, m.request_id)) return overtaken;
  const flag = await storedContentFlag(env, db);
  if (!engineSettings(flag).fact_check) {
    if (!(await mine({ state: 'off', error: 'switched_off' }))) return overtaken;
    return new Done('skipped', { reason: 'flag_off' });
  }
  const segments = new Map((await segmentsOf(article)).map((s) => [s.key, s]));
  const missing = (r: ReviewRow): Segment[] => [...segments.values()].filter((s) => resultOf(r, s.key) === undefined);
  const sources = await sourcesFor(db, article.title, article.content ?? '');
  const prompt = await loadPrompt(selectPrompt('content_daily.fact_check', flag));
  let calls = 0;

  /** Results of one batch; a batch whose answer is too long is cut in two. */
  const ask = async (batch: Segment[]): Promise<Record<string, SegmentResult>> => {
    if (++calls > CALLS_MAX) throw new FinalError('llm_too_many');
    const res = await ports.llm.call<{ paragraphs: Array<{ n: number; statements: Statement[] }> }>({
      prompt: prompt.id,
      route: prompt.entry.route,
      system: prompt.system,
      user: [{ type: 'text', text: userText(batch, sources) }],
      schema: prompt.schema as never,
      maxTokens: prompt.entry.max_tokens,
      meta: { agent: FACT_CHECK_AGENT, run_id: runId, tenant_id: tenantOf(env), step: 'fact-check' },
    });
    if (res.usage) await bill(res.usage);
    if (!res.ok) {
      if (res.code === 'max_tokens' && batch.length > 1) {
        const half = Math.ceil(batch.length / 2);
        return { ...(await ask(batch.slice(0, half))), ...(await ask(batch.slice(half))) };
      }
      throw res.retryable || res.code === 'budget' ? new Error(`llm_${res.code}`) : new FinalError(`llm_${res.code}`);
    }
    const out: Record<string, SegmentResult> = {};
    const answers = Array.isArray(res.value.paragraphs) ? res.value.paragraphs : [];
    for (const [i, s] of batch.entries()) {
      const mine = answers.filter((a) => a.n === i + 1);
      // Named twice or not at all: nobody knows what was compared.
      const result = mine.length === 1 && Array.isArray(mine[0].statements) ? await readAnswer(s, mine[0].statements, sources) : null;
      if (result) out[s.key] = result;
    }
    return out;
  };

  let row = review;
  for (let pass = 0; pass < 2; pass++) {
    for (const batch of batches(missing(row))) {
      // The limit is asked before each call: one long article must not run past it.
      if (await engineCapReached(env, ports, flag)) {
        if (!(await mine({ state: 'failed', error: MONTHLY_CAP }))) return overtaken;
        return new Done('skipped', { reason: MONTHLY_CAP }, MONTHLY_CAP);
      }
      const found = await ask(batch);
      const fresh = await loadReview(db, m.article_id);
      if (!fresh || fresh.released_at !== null) return new Done('skipped', { reason: 'no_open_review' });
      const checks = Object.fromEntries(Object.entries({ ...fresh.checks, ...found }).filter(([key]) => segments.has(key)));
      if (!(await mine({ checks }))) return overtaken;
      row = { ...fresh, checks };
    }
  }
  if (!(await mine({ state: 'checked', error: null, checked_at: ports.clock.now().toISOString() }))) return overtaken;
  const results = Object.values(row.checks);
  return new Done('succeeded', { paragraphs: segments.size, not_checked: missing(row).length, points: results.reduce((n, r) => n + r.points.length, 0), proven: results.reduce((n, r) => n + r.proven.length, 0), sources: sources.length, calls });
}

function batches(list: readonly Segment[]): Segment[][] {
  const out: Segment[][] = [];
  let size = 0;
  for (const s of list) {
    if (out.length === 0 || out[out.length - 1].length >= BATCH_SEGMENTS || size + s.text.length > BATCH_CHARS) {
      out.push([]);
      size = 0;
    }
    out[out.length - 1].push(s);
    size += s.text.length;
  }
  return out;
}

/** The user turn. `<` cannot close a block from inside. */
export function userText(batch: ReadonlyArray<Pick<Segment, 'text' | 'context'>>, sources: readonly Source[]): string {
  const draft = JSON.stringify(batch.map((s, i) => ({ n: i + 1, ...(s.context ? { context: s.context } : {}), text: s.text })), null, 1).replace(/</g, '\\u003c');
  return `<sources>\n${sourceText(sources).replace(/</g, '‹')}\n</sources>\n\n<draft>\n${draft}\n</draft>`;
}
