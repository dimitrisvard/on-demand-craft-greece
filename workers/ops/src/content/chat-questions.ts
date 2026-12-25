// Suggested questions for the website assistant (roadmap WP 3.3): up to three per article, written once in English and
// translated through the queue "translations". Flag agent.chat_questions (off: nothing is written, what is stored stays).
//
//   enqueueQuestions(env, date, {run_id, ports})   daily job: the newest English articles without a row (value.per_day),
//                                                  and language versions whose English questions exist
//   handleQuestions(msg, env, ports, p5, deps)     one article per message (src/queues/translations.ts hands it over)
//   questionProblem(text, article)                 why a question is not shown, or null
//   suggestionsFor(db, path)                       the stored questions of the page, for GET /api/chat
//
// Rules
//   - A row of article_questions = done: it is never written again, so an article is paid for once. An answer without
//     a usable question is stored as []. A provider error stores nothing; the job of the next day asks again.
//   - Every question passes the output filter of the assistant (claims, prices, delivery, certificates, statements
//     about the company, links), and every number in it stands in the article of the same language. It never asks for a
//     price, a date or a certificate: those questions are answered with a pointer to a quote.
//   - The article goes to the model as plain text in a data block, cut to ARTICLE_CHARS.
//   - The monthly cap of the flag is checked before each call.
//   - Runs: agent chat_questions, key chat_questions:<article id>:<date>. Logs hold ids and codes, never text.

import { resolvePageType } from '../../../../middleware/slugs';
import { LANGUAGES, type Lang } from '../../../../middleware/types';
import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import { LLM_ROUTES } from '../agents/gateway';
import { MONTHLY_CAP, monthlyCapReached } from '../agents/monthly-cap';
import { addUsage, checkpointRun, closeRun, EMPTY_USAGE, isFinal, openRun, usageFromRow, type UsageAcc } from '../agents/runs';
import { checkSentence, numbersOf, topicsOf } from '../chat/output-filter';
import { asData } from '../chat/prompt';
import { getRun } from '../db/repos/agent-runs';
import type { Db, Row } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import type { P5Ports } from '../ports/p5';
import type { QuestionsMessageV1 } from '../queues/messages';
import { sectionsOf } from '../site-index/sections';
import { errorCode, tenantOf } from './flag';
import { callGemini, geminiFailureUsage, isGeminiOverloaded } from './gemini-chain';
import { isTargetLang, LANGUAGE_NAMES } from './languages';
import { selectAll } from './paged';
import { renderTemplate } from './template';
import generateTemplate from './prompts/chat_questions.v1.md';
import translateTemplate from './prompts/chat_questions_translate.v1.md';

export const QUESTIONS_FLAG = 'agent.chat_questions' as const;
export const QUESTIONS_AGENT = 'chat_questions' as const;
export const QUESTIONS_PROMPT_ID = 'chat_questions.generate@v1';
export const QUESTIONS_TRANSLATE_PROMPT_ID = 'chat_questions.translate@v1';
/** Questions shown under an article. */
export const QUESTIONS_PER_ARTICLE = 3;
export const DEFAULT_PER_DAY = 10;
/** Language versions queued by one daily run. */
export const TRANSLATIONS_PER_DAY = 200;
/** Text of an article that goes to the model. */
export const ARTICLE_CHARS = 14_000;
const MAX_TOKENS = 500;
const TIMEOUT_MS = 60_000;
const QUESTION_CHARS: readonly [number, number] = [12, 140];
/** The last delivery of the queue (max_retries 5). */
const LAST_ATTEMPT = 6;
const OVERLOAD_DELAY_S = 120;
const SEND_BATCH = 100;
const TABLE = 'article_questions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isQuestionsMessage(b: unknown): b is QuestionsMessageV1 {
  const x = b as Record<string, unknown> | null;
  return typeof x === 'object' && x !== null && x.v === 1 && x.kind === 'questions'
    && typeof x.article_id === 'string' && UUID.test(x.article_id)
    && typeof x.parent_run_id === 'string' && UUID.test(x.parent_run_id)
    && typeof x.for_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.for_date);
}

export const questionsRunKey = (articleId: string, date: string): string => `${QUESTIONS_AGENT}:${articleId}:${date}`;

/** The text a reader sees, without markup. */
export const articleText = (html: string): string => sectionsOf(html).map((s) => (s.heading ? `${s.heading}\n${s.text}` : s.text)).join('\n\n');

/** The lines of an answer without list marks and quotation marks. */
export const linesOf = (text: string): string[] =>
  text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•–]|\d{1,2}[.)])\s+/u, '').replace(/^["'“”„«»]+|["'“”„«»]+$/gu, '').trim()).filter(Boolean);

/** Why a question is not shown, or null. `article`: everything the reader has on the page. */
export function questionProblem(q: string, article: string): string | null {
  const length = [...q].length;
  if (length < QUESTION_CHARS[0] || length > QUESTION_CHARS[1]) return 'length';
  if (!/^[^?]*\?$/u.test(q) || /[<>[\]{}|`*_#]/.test(q)) return 'form';
  const topics = topicsOf(q);
  if (topics.has('price') || topics.has('certificate')) return 'topic';
  // The filter wants a cited page; the article is the only one.
  return checkSentence(`${q} [1]`, { pages: [{ n: 1, text: article }] });
}

/** The first usable questions, each once. */
export function pickQuestions(candidates: readonly string[], article: string): string[] {
  const out: string[] = [];
  for (const q of candidates) {
    if (out.length === QUESTIONS_PER_ARTICLE) break;
    if (questionProblem(q, article) === null && !out.some((x) => x.toLowerCase() === q.toLowerCase())) out.push(q);
  }
  return out;
}

const asQuestions = (v: unknown): string[] => (Array.isArray(v) ? v.filter((q): q is string => typeof q === 'string' && q !== '').slice(0, QUESTIONS_PER_ARTICLE) : []);

// ----- the daily job -----

type ArticleRef = Row & { id: string; language: string; translation_id: string | null; created_at: string };

export async function enqueueQuestions(env: OpsEnv, date: string, o: { run_id: string; ports: Ports }): Promise<Record<string, number>> {
  const { db } = o.ports;
  const flag = await readFlag(env, QUESTIONS_FLAG);
  if (!env.TRANSLATIONS) throw new Error('config_missing: TRANSLATIONS');
  if (await monthlyCapReached(env, o.ports, QUESTIONS_FLAG, flag)) return { capped: 1, english: 0, translations: 0 };
  const perDay = typeof flag.value.per_day === 'number' && flag.value.per_day >= 1 ? Math.min(100, Math.floor(flag.value.per_day)) : DEFAULT_PER_DAY;

  const articles = await selectAll<ArticleRef>(db, 'articles', { columns: 'language,translation_id,created_at', filters: [['status', 'eq', 'published']] });
  const done = new Map<string, boolean>();
  // The key is article_id, so the rows are read in one go: at most one small row per article.
  for (const r of await readRows(db)) done.set(r.article_id, asQuestions(r.questions).length > 0);

  const open = articles.filter((a) => a.language === 'en' && a.translation_id && !done.has(a.id)).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const groups = new Set(articles.filter((a) => a.language === 'en' && done.get(a.id)).map((a) => a.translation_id));
  const missing = articles.filter((a) => isTargetLang(a.language) && a.translation_id && groups.has(a.translation_id) && !done.has(a.id));
  const chosen = [...open.slice(0, perDay), ...missing.slice(0, TRANSLATIONS_PER_DAY)];
  await send(env, chosen.map((a) => a.id), date, o.run_id);
  return { english: Math.min(perDay, open.length), translations: Math.min(TRANSLATIONS_PER_DAY, missing.length), english_left: Math.max(0, open.length - perDay) };
}

async function readRows(db: Db): Promise<Array<Row & { article_id: string; questions: unknown }>> {
  const out: Array<Row & { article_id: string; questions: unknown }> = [];
  const size = 1000;
  let last: string | null = null;
  for (;;) {
    const page: Array<Row & { article_id: string; questions: unknown }> = await db.select(TABLE, { columns: 'article_id,questions', ...(last ? { filters: [['article_id', 'gte', last]] } : {}), order: [{ column: 'article_id', ascending: true }], limit: size });
    const fresh = last !== null && page[0]?.article_id === last ? page.slice(1) : page;
    out.push(...fresh);
    if (page.length < size || fresh.length === 0) return out;
    last = page[page.length - 1].article_id;
  }
}

async function send(env: OpsEnv, ids: readonly string[], date: string, parent: string): Promise<void> {
  for (let i = 0; i < ids.length; i += SEND_BATCH) {
    await env.TRANSLATIONS!.sendBatch(ids.slice(i, i + SEND_BATCH).map((article_id) => ({ body: { v: 1, kind: 'questions', article_id, for_date: date, parent_run_id: parent } satisfies QuestionsMessageV1 })));
  }
}

// ----- one article -----

class Done {
  constructor(readonly status: 'succeeded' | 'skipped' | 'failed', readonly output: Record<string, unknown>, readonly error?: string) {}
}

export interface QuestionsDeps {
  sleep?: (ms: number) => Promise<void>;
}

export async function handleQuestions(msg: Message<QuestionsMessageV1>, env: OpsEnv, ports: Ports, p5: P5Ports, deps: QuestionsDeps): Promise<void> {
  const m = msg.body;
  const { db } = ports;
  const log = (event: string, fields: Record<string, string | number | boolean>): void => console.log(formatLogLine(LOG_PREFIX, event, { article: m.article_id, attempt: msg.attempts, ...fields }));
  let runId: string;
  let acc: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  try {
    const opened = await openRun(db, { agent: QUESTIONS_AGENT, trigger: 'queue', idempotency_key: questionsRunKey(m.article_id, m.for_date), parent_run_id: m.parent_run_id, subject_type: 'article', subject_id: m.article_id, tenant_id: tenantOf(env) });
    runId = opened.run_id;
    if (!opened.created) {
      if (isFinal(opened.status)) return msg.ack();
      const row = await getRun(db, runId);
      if (row) acc = usageFromRow(row);
    }
  } catch (e) {
    log('questions run open failed', { code: errorCode(e) });
    return msg.retry();
  }
  try {
    throw await write(m, runId, msg.attempts >= LAST_ATTEMPT, env, ports, p5, deps, (step, usage) => { for (const u of usage) acc = addUsage(acc, u, step); });
  } catch (e) {
    if (e instanceof Done) {
      try {
        await closeRun(db, runId, { status: e.status, output: e.output, ...(e.error ? { error: e.error } : {}) }, acc);
      } catch (closeError) {
        log('questions run close failed', { code: errorCode(closeError) });
        return msg.retry();
      }
      log('questions done', { status: e.status });
      return msg.ack();
    }
    const code = errorCode(e);
    log('questions failed', { code });
    if (msg.attempts >= LAST_ATTEMPT) {
      // The job of the next day asks again; a message in the dead letter queue would add nothing.
      await closeRun(db, runId, { status: 'failed', error: code, output: { attempts: msg.attempts } }, acc).catch(() => {});
      return msg.ack();
    }
    await checkpointRun(db, runId, acc).catch(() => {});
    msg.retry({ delaySeconds: isGeminiOverloaded(e) || code.startsWith('llm_') ? OVERLOAD_DELAY_S * msg.attempts : 60 });
  }
}

type Bill = (step: string, usage: Parameters<typeof addUsage>[1][]) => void;

async function write(m: QuestionsMessageV1, runId: string, last: boolean, env: OpsEnv, ports: Ports, p5: P5Ports, deps: QuestionsDeps, bill: Bill): Promise<Done> {
  const { db } = ports;
  const flag = await readFlag(env, QUESTIONS_FLAG);
  if (!flag.enabled) return new Done('skipped', { reason: 'flag_off' });
  if ((await db.select(TABLE, { columns: 'article_id', filters: [['article_id', 'eq', m.article_id]], limit: 1 })).length > 0) return new Done('skipped', { reason: 'exists' });
  const article = (await db.select<Row & { id: string; title: string; content: string | null; language: string; translation_id: string | null }>('articles', {
    columns: 'id,title,content,language,translation_id', filters: [['id', 'eq', m.article_id], ['status', 'eq', 'published']], limit: 1,
  }))[0];
  if (!article || (article.language !== 'en' && !isTargetLang(article.language))) return new Done('skipped', { reason: 'no_article' });
  if (await monthlyCapReached(env, ports, QUESTIONS_FLAG, flag)) return new Done('skipped', { reason: MONTHLY_CAP }, MONTHLY_CAP);

  const page = `${article.title}\n${articleText(article.content ?? '')}`;
  const meta = (step: string, prompt: string) => ({ agent: QUESTIONS_AGENT, run_id: runId, tenant_id: tenantOf(env), step, prompt });
  const store = (questions: string[]): Promise<unknown> => db.insert(TABLE, { article_id: article.id, language: article.language, questions }, { onConflict: ['article_id'], ignoreDuplicates: true });

  if (article.language === 'en') {
    const answer = await p5.textLlm.anthropic({
      model: LLM_ROUTES.chat.model,
      maxTokens: MAX_TOKENS,
      userText: renderTemplate(generateTemplate, { title: asData(article.title).replace(/"/g, "'"), text: asData(page.slice(0, ARTICLE_CHARS)) }),
      timeoutMs: TIMEOUT_MS,
      meta: meta('questions', QUESTIONS_PROMPT_ID),
    });
    if (answer.usage) bill('questions', [answer.usage]);
    if (!answer.ok) throw new Error(`llm_${answer.code}`);
    const candidates = linesOf(answer.text);
    const questions = pickQuestions(candidates, page);
    await store(questions);
    if (questions.length > 0 && article.translation_id && env.TRANSLATIONS) {
      const versions = await db.select<Row & { id: string; language: string }>('articles', { columns: 'id,language', filters: [['translation_id', 'eq', article.translation_id], ['status', 'eq', 'published']], limit: 50 });
      // A message that is lost here is sent by the job of the next day.
      await send(env, versions.filter((v) => isTargetLang(v.language)).map((v) => v.id), m.for_date, runId).catch(() => {});
    }
    return new Done('succeeded', { language: 'en', offered: candidates.length, stored: questions.length });
  }

  const lang = article.language as keyof typeof LANGUAGE_NAMES;
  const master = article.translation_id
    ? (await db.select<Row & { id: string }>('articles', { columns: 'id', filters: [['translation_id', 'eq', article.translation_id], ['language', 'eq', 'en'], ['status', 'eq', 'published']], limit: 1 }))[0]
    : undefined;
  const english = master ? asQuestions((await db.select<Row & { questions: unknown }>(TABLE, { columns: 'questions', filters: [['article_id', 'eq', master.id]], limit: 1 }))[0]?.questions) : [];
  if (english.length === 0) return new Done('skipped', { language: lang, reason: 'no_english' });
  let text: string;
  try {
    const answer = await callGemini(p5.textLlm, renderTemplate(translateTemplate, { count: String(english.length), langName: LANGUAGE_NAMES[lang], title: asData(article.title), questions: asData(english.join('\n')) }), {
      meta: meta(`questions-${lang}`, QUESTIONS_TRANSLATE_PROMPT_ID), sleep: deps.sleep,
    });
    bill('questions-translate', answer.usage);
    text = answer.text;
  } catch (e) {
    bill('questions-translate', geminiFailureUsage(e));
    throw e;
  }
  const lines = linesOf(text);
  // Without a line for each question nobody knows which belongs to which.
  if (lines.length !== english.length && !last) throw Object.assign(new Error('line count'), { name: 'QuestionsLineCount' });
  const sameNumbers = (a: string, b: string): boolean => [...numbersOf(a)].sort().join() === [...numbersOf(b)].sort().join();
  const questions = lines.length === english.length ? pickQuestions(lines.filter((q, i) => sameNumbers(q, english[i])), page) : [];
  await store(questions);
  return new Done('succeeded', { language: lang, offered: lines.length, stored: questions.length });
}

// ----- for the page -----

/** Language and slug of an article address ('/de/blog/...'), or null. */
export function articleAt(path: string): { lang: Lang; slug: string } | null {
  let segs: string[];
  try {
    segs = path.split(/[?#]/)[0].split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  const lang = segs[0] as Lang;
  if (!(LANGUAGES as readonly string[]).includes(lang)) return null;
  const route = resolvePageType(lang, segs.slice(1));
  return route?.type === 'blog-article' && route.blogSlug ? { lang, slug: route.blogSlug } : null;
}

/** The stored questions of a page; [] for a page without any (also when it is no article). */
export async function suggestionsFor(db: Db, path: string): Promise<string[]> {
  const at = articleAt(path);
  if (!at) return [];
  const article = (await db.select<Row & { id: string }>('articles', { columns: 'id', filters: [['language', 'eq', at.lang], ['slug', 'eq', at.slug], ['status', 'eq', 'published']], limit: 1 }))[0];
  if (!article) return [];
  return asQuestions((await db.select<Row & { questions: unknown }>(TABLE, { columns: 'questions', filters: [['article_id', 'eq', article.id]], limit: 1 }))[0]?.questions);
}
