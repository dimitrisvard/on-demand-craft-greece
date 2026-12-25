// fix-article-links, generate-daily-article, generate-sitemap and translate-article (PHASE7_SPEC.md §4.11 rows 7, 9,
// 11, 32) on the Phase 5 content modules (content/*.ts), with the requests and answers of the dashboard buttons.
//
//   fix-article-links       {translation_id} -> every article of that group (English included): open tables closed,
//                           then the link pass of content/link-pass-db.ts (legacy anchors to data-link references,
//                           addresses computed for the row's language, spacing around inline elements; the previous
//                           body saved to article_revisions); {fix_all: true} -> the same pass over every language
//                           -> {success, articles_updated, links_fixed (anchors converted), execution_time_ms}; neither -> 400 {error: "Provide translation_id or fix_all=true"}
//   save-article            {id, fields: {title, slug, content, …}, tables_edited?} -> the dashboard editor's save of an
//                           existing article: a body that would lose a <table>, <tr> or cell is refused unless
//                           tables_edited is true (409 {code: "tables_removed", removed}); the body goes through the link
//                           pass for the row's language and the outbound-link validator (422 {code: "outbound_links",
//                           problems}); the previous body is saved to article_revisions; a changed slug, status or
//                           language recompiles that language's articles -> {success, content (as stored), links_converted,
//                           links_unresolved, relinked}; unknown id -> 404; a slug taken in that language -> 409
//   generate-daily-article  {} or {title_id[, queue_job_id]} -> the English master article, synchronously: the given
//                           title, else the next article queue job (rpc get_next_queue_job), else the oldest
//                           unprocessed title of the rotation silo (count of today's English articles mod 5), of
//                           today's silo, of any silo; the frozen prompt content_daily.generate_en@v1 with the model
//                           of agent.content_daily, the live parser and 2,000-word guard; published with the
//                           generation log, the title processed and the queue job completed -> {success: true, title,
//                           article_id, …}; no title -> 200 {message: "No unprocessed titles found", scheduled_silo,
//                           rotation_silo}; a failed generation marks the queue job failed -> 502 {error}; so does an
//                           English slug that another article already has (checked before the model call and again by
//                           the insert's unique key): 502 {error: SLUG_CONFLICT_MESSAGE}, run failed 'slug_conflict',
//                           nothing published or logged, the title left unprocessed
//                           With value.topics or value.fact_check of agent.content_daily (roadmap WP 7.1) the article
//                           is stored as a draft with a row in article_reviews (status 'draft'); five waiting drafts
//                           -> 409 {code: "drafts_waiting"}
//   generate-sitemap        GET [?type=complete] -> sitemap-complete.xml (content/sitemap-xml.ts) written to R2
//                           STORAGE_FILES key sitemaps/sitemap-complete.xml, every article URL upserted into
//                           gsc_monitored_urls -> {success, stats: {type, urls, languages, articles,
//                           monitoredUrlsSynced}, storage: {uploaded: [{filename, success, publicUrl}], publicUrls},
//                           sitemap: <the XML>} (the XML also when the upload failed, as live)
//   A draft with an open review is not published by save-article nor translated: 409 {code: "review_open"}; it is
//   published through article-review only.
//   translate-article       {article_id, target_languages: [l, …]} -> those languages synchronously ->
//                           {success, details: {<l>: {success, error?, …}}, gemini_overloaded, …} (502 when none
//                           succeeded; error 'GEMINI_OVERLOADED' when every model was overloaded); {article_id} alone
//                           -> every language, the missing ones translated 3 at a time within a 240 s budget, the ones
//                           not done enqueued on the queue translations (origin 'manual') -> {success: true,
//                           translations, total_languages, queued, indexing: {indexnow}, details, …}
//                           In both modes IndexNow gets, as live, the English URL plus the URL of every asked-for
//                           language that exists after the call (present before or translated now); indexnow is true
//                           when that submission was accepted (false without INDEXNOW_KEY).
//
// Rules
//   - Staff only: 401 {"error":"Authentication required"}, 403 {"error":"Staff access required"}.
//   - Model calls are recorded on a run (generate: agent content_daily, translate: content_daily.translate; trigger
//     dashboard; idempotency key '<agent>:manual:<uuid>'), closed with its usage and cost, so every model call has a
//     priced run row. The translations enqueued here carry that run as parent_run_id.
//   - Error answers name counts, codes or the fixed messages above, never article text or a provider answer.
//   - A database that cannot answer throws to the router (503).

import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { readFlag } from '../../agents/flags';
import { addUsage, closeRun, EMPTY_USAGE, openRun, type UsageAcc } from '../../agents/runs';
import { CONTENT_FLAG, snapshotFlag, tenantOf } from '../../content/flag';
import { saveArticleFields, type StoredArticle } from '../../content/article-store';
import { linkPassForGroup, linkPassForLanguage, loadLinkData, type LinkData } from '../../content/link-pass-db';
import { LANGUAGES } from '../../../../../middleware/types';
import { callGemini, geminiFailureUsage, isGeminiOverloaded } from '../../content/gemini-chain';
import {
  ArticleRejectedError,
  formatSiloArticlesForPrompt,
  generateSlug,
  GENERATE_GATEWAY_TIMEOUT_MS,
  GENERATE_MAX_TOKENS,
  GENERATE_TIMEOUT_MS,
  parseMasterArticle,
  finishMasterContent,
  prepareGeneration,
  SILO_ROTATION,
  todaysSilo,
} from '../../content/generate-en';
import { submitIndexNow } from '../../content/indexnow';
import { blogSegment, LANGUAGE_NAMES, TARGET_LANGS } from '../../content/languages';
import { selectAll } from '../../content/paged';
import { listKey, purgeSeoKeys, translationsKey } from '../../content/seo-purge';
import { liveTools } from '../../content/live-tools';
import { draftsWaiting, storedEngineSettings } from '../../content/engine';
import { openReview, requestCheck, reviewOpen } from '../../article-review/check';
import { STUDY_WITHDRAWN_MESSAGE, studyWithdrawn } from '../../case-studies/articles';
import { buildSitemapXml, monitoredUrlRows, pageDatesFromRows, SITEMAP_ARTICLE_COLUMNS, SITEMAP_LANGUAGES, SITEMAP_PAGE_COLUMNS, sortLikeLive, type SitemapArticle, type SitemapPageRow } from '../../content/sitemap-xml';
import { TRANSLATE_META_PROMPT_ID, TRANSLATE_PROMPT_ID, TRANSLATE_TABLE_PROMPT_ID, translateToLanguage, TranslationRejectedError } from '../../content/translate';
import { DbError, type Db } from '../../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../../env';
import { makeP5Ports, type P5Ports } from '../../ports/p5';
import type { TargetLang, TranslationMessageV1 } from '../../queues/messages';
import { callDb, errorName, readJsonObject, roleGate, UUID_PATTERN } from './auth-gate';
import type { FnContext, FnHandler } from './registry';
import { CAP_REACHED_MESSAGE, CONTENT_BODIES, contentCapReached } from './social';

/** The R2 key of the served sitemap (bucket sitemaps, F7-27). */
export const SITEMAP_STORAGE_KEY = 'sitemaps/sitemap-complete.xml';
export const SITEMAP_FILENAME = 'sitemap-complete.xml';
/** gsc_monitored_urls rows per upsert. */
export const MONITORED_CHUNK = 500;
/** Missing languages translated at the same time, and the time after which no further language starts. */
export const TRANSLATE_CONCURRENCY = 3;
export const TRANSLATE_BUDGET_MS = 240_000;
/** Consecutive overloaded languages after which no further language starts (Gemini is overloaded). */
export const OVERLOAD_STOP = 3;
/** Queue sendBatch: at most 100 messages per call. */
export const SEND_BATCH_MAX = 100;

export interface ContentFnDeps {
  /** The Db port of a call (default: callDb). */
  db?: (fc: FnContext) => Db;
  /** Phase 5 ports (default: makeP5Ports). */
  p5?: (env: OpsEnv) => P5Ports;
  /** Waits between same-model attempts and table chunks (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function log(event: string, fields: Record<string, string | number | boolean | undefined>): void {
  console.log(formatLogLine(LOG_PREFIX, `data functions ${event}`, fields));
}

function noUsage(): UsageAcc {
  return { ...EMPTY_USAGE, by_step: {} };
}

/** Closes a run and never throws (a failed close is logged with the run id). */
async function closeQuietly(db: Db, runId: string, outcome: Parameters<typeof closeRun>[2], acc: UsageAcc): Promise<void> {
  try {
    await closeRun(db, runId, outcome, acc);
  } catch (e) {
    console.error(formatLogLine(LOG_PREFIX, 'data functions run close failed', { run_id: runId, error: errorName(e) }));
  }
}

// ----- fix-article-links -----

/** Closes every <table> that has no </table> (the deployed function's table preservation before and after fixing). */
export function closeOpenTables(content: string): string {
  const opened = (content.match(/<table[^>]*>/gi) || []).length;
  if (opened === 0) return content;
  const closed = (content.match(/<\/table>/gi) || []).length;
  let out = content;
  for (let i = 0; i < opened - closed; i++) out += '</tbody></table>';
  return out;
}

/** The change set of a manual pass: one saved previous body per row and day. */
function manualChangeSet(): string {
  return `links-manual-${new Date().toISOString().slice(0, 10)}`;
}

// SEO work order 2026-12-15: the link pass (content/link-pass-db.ts) replaces fix-links. Open tables are still closed
// first (the button's earlier contract); the pass itself never changes table structure.
async function fixGroup(db: Db, translationId: string): Promise<{ updated: number; links: number }> {
  const rows = await db.select<{ id: string; content: string | null }>('articles', { columns: 'id,content', filters: [['translation_id', 'eq', translationId]] });
  for (const article of rows) {
    const original = article.content ?? '';
    const closed = closeOpenTables(original);
    if (closed === original) continue;
    try {
      await db.update('articles', { content: closed }, { filters: [['id', 'eq', article.id]] });
    } catch (e) {
      if (!(e instanceof DbError) || e.status >= 500) throw e;
    }
  }
  const data = await loadLinkData(db);
  const r = await linkPassForGroup(db, translationId, data, { write: true, changeSet: manualChangeSet() });
  return { updated: r.written, links: r.converted };
}

async function fixAll(db: Db): Promise<{ updated: number; links: number }> {
  const data = await loadLinkData(db);
  let updated = 0;
  let links = 0;
  for (const lang of LANGUAGES) {
    const r = await linkPassForLanguage(db, lang, data, { write: true, changeSet: manualChangeSet() });
    updated += r.written;
    links += r.converted;
  }
  return { updated, links };
}

// ----- save-article -----

/** Answer to anything that would publish an article a person has not released yet (roadmap WP 7.1). */
const REVIEW_OPEN_MESSAGE = 'This draft still waits for your release. Read the marked places in the box "Fact check" and publish it there.';

/** Columns the editor may set through save-article (anything else in fields is ignored). */
export const EDITOR_COLUMNS = ['title', 'slug', 'content', 'excerpt', 'language', 'status', 'meta_title', 'meta_description', 'featured_image', 'featured_image_alt', 'translation_id', 'author_id'] as const;

// ----- generate-daily-article -----

interface TitleRow {
  id: string;
  title: string;
  silo_category: string | null;
  processed: boolean | null;
}

const TITLE_COLUMNS = 'id,title,silo_category,processed';

async function titleById(db: Db, id: string): Promise<TitleRow | null> {
  const rows = await db.select<TitleRow & Record<string, unknown>>('article_titles', { columns: TITLE_COLUMNS, filters: [['id', 'eq', id]], limit: 1 });
  return rows[0] ?? null;
}

async function oldestUnprocessed(db: Db, silo: string | null): Promise<TitleRow | null> {
  const rows = await db.select<TitleRow & Record<string, unknown>>('article_titles', {
    columns: TITLE_COLUMNS,
    filters: silo === null ? [['processed', 'eq', false]] : [['processed', 'eq', false], ['silo_category', 'eq', silo]],
    order: [{ column: 'created_at', ascending: true }],
    limit: 1,
  });
  return rows[0] ?? null;
}

/** The rotation silo of a manual generation: today's published English articles mod 5 (UTC day). */
async function rotationSilo(db: Db, date: string): Promise<string> {
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const rows = await selectAll(db, 'articles', {
    columns: 'id',
    filters: [['language', 'eq', 'en'], ['status', 'eq', 'published'], ['created_at', 'gte', `${date}T00:00:00Z`], ['created_at', 'lt', `${next}T00:00:00Z`]],
  });
  return SILO_ROTATION[rows.length % SILO_ROTATION.length];
}

/** The next queue job (claimed by the rpc), or null. */
async function claimQueueJob(db: Db): Promise<{ queueId: string; titleId: string } | null> {
  const result = await db.rpc<unknown>('get_next_queue_job', {});
  const row = (Array.isArray(result) ? result[0] : result) as Record<string, unknown> | undefined | null;
  if (!row || typeof row.queue_id !== 'string' || typeof row.title_id !== 'string') return null;
  return { queueId: row.queue_id, titleId: row.title_id };
}

/** The answer when the English slug of the chosen title belongs to another article (run error SLUG_CONFLICT). */
export const SLUG_CONFLICT_MESSAGE = 'An English article with this slug already exists (slug_conflict)';
const SLUG_CONFLICT = 'slug_conflict';

/** True when an English article already has this slug (the unique key articles (slug, language)). */
async function englishSlugTaken(db: Db, slug: string): Promise<boolean> {
  const rows = await db.select('articles', { columns: 'id', filters: [['slug', 'eq', slug], ['language', 'eq', 'en']], limit: 1 });
  return rows.length > 0;
}

/**
 * publish: insert the English article (a new translation_id). A 23505 on (slug, language) answers null: this
 * synchronous call never takes over the existing row (that recovery belongs to the replayed Workflow step only), so
 * the caller fails with SLUG_CONFLICT and the title stays unprocessed.
 */
async function publishEnglish(
  db: Db,
  newId: () => string,
  a: { title: string; slug: string; content: string; excerpt: string; meta_title: string; meta_description: string },
  status: 'published' | 'draft',
): Promise<{ article_id: string; translation_id: string; slug: string } | null> {
  const translationId = newId();
  let rows: Array<{ id: string; translation_id: string | null; slug: string }>;
  try {
    rows = await db.insert<{ id: string; translation_id: string | null; slug: string }>(
      'articles',
      { ...a, language: 'en', status, translation_id: translationId },
      { returning: 'id,translation_id,slug' },
    );
  } catch (e) {
    if (e instanceof DbError && e.code === '23505') return null;
    throw e;
  }
  const row = rows[0];
  if (!row) throw new Error('article insert returned no row');
  return { article_id: row.id, translation_id: row.translation_id ?? translationId, slug: row.slug ?? a.slug };
}

// ----- translate-article -----

interface MasterRow {
  id: string;
  title: string;
  slug: string;
  content: string | null;
  excerpt: string | null;
  meta_title: string | null;
  meta_description: string | null;
  translation_id: string | null;
  featured_image: string | null;
  featured_image_alt: string | null;
  status: string;
}

const MASTER_COLUMNS = 'id,title,slug,content,excerpt,meta_title,meta_description,translation_id,featured_image,featured_image_alt,status';

export interface LanguageDetail {
  success: boolean;
  article_id?: string;
  title?: string;
  skipped?: boolean;
  note?: string;
  error?: string;
  retry_later?: boolean;
  queued?: boolean;
}

/** A per-language error text the dashboard may show: a fixed code or a parser or chain message (no article text). */
function translationError(e: unknown): string {
  if (isGeminiOverloaded(e)) return 'GEMINI_OVERLOADED';
  if (e instanceof TranslationRejectedError || (e instanceof Error && e.name === 'GeminiCallError')) return e.message;
  if (e instanceof DbError) return `database error ${e.code ?? e.status}`;
  return errorName(e);
}

export function createContentFunctions(deps: ContentFnDeps = {}): {
  fixArticleLinks: FnHandler;
  saveArticle: FnHandler;
  generateDailyArticle: FnHandler;
  generateSitemap: FnHandler;
  translateArticle: FnHandler;
} {
  const dbOf = deps.db ?? callDb;
  const p5Of = deps.p5 ?? ((env: OpsEnv) => makeP5Ports(env));
  const sleep = deps.sleep ?? realSleep;

  const fixArticleLinks: FnHandler = async (request, _rest, fc) => {
    const denied = roleGate(fc, 'STAFF', CONTENT_BODIES);
    if (denied) return denied;
    const body = await readJsonObject(request);
    if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
    const { translation_id, fix_all } = body.value;
    const started = fc.now().getTime();
    const db = dbOf(fc);
    let result: { updated: number; links: number };
    if (fix_all === true) {
      result = await fixAll(db);
    } else if (translation_id) {
      if (typeof translation_id !== 'string' || !UUID_PATTERN.test(translation_id)) return jsonResponse(400, { error: 'translation_id must be a UUID' });
      result = await fixGroup(db, translation_id.toLowerCase());
    } else {
      return jsonResponse(400, { error: 'Provide translation_id or fix_all=true' });
    }
    log('fix-article-links', { mode: fix_all === true ? 'all' : 'group', updated: result.updated, links: result.links });
    return jsonResponse(200, { success: true, articles_updated: result.updated, links_fixed: result.links, execution_time_ms: fc.now().getTime() - started });
  };

  const saveArticle: FnHandler = async (request, _rest, fc) => {
    const denied = roleGate(fc, 'STAFF', CONTENT_BODIES);
    if (denied) return denied;
    const body = await readJsonObject(request);
    if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
    const { id, fields, tables_edited } = body.value;
    if (typeof id !== 'string' || !UUID_PATTERN.test(id)) return jsonResponse(400, { error: 'id must be a UUID' });
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return jsonResponse(400, { error: 'fields must be an object' });
    const patch: Record<string, unknown> = {};
    for (const col of EDITOR_COLUMNS) {
      const v = (fields as Record<string, unknown>)[col];
      if (v === undefined) continue;
      if (v !== null && typeof v !== 'string') return jsonResponse(400, { error: `${col} must be a string` });
      patch[col] = col === 'translation_id' || col === 'author_id' ? (v === '' ? null : v) : v;
    }
    if (Object.keys(patch).length === 0) return jsonResponse(400, { error: 'Nothing to save' });
    const db = dbOf(fc);
    const [row] = await db.select<StoredArticle & { translation_id: string | null }>('articles', { columns: 'id,language,slug,status,content,updated_at,translation_id', filters: [['id', 'eq', id.toLowerCase()]] });
    if (!row) return jsonResponse(404, { error: 'Article not found' });
    if (patch.status === 'published' && row.status !== 'published') patch.published_at = fc.now().toISOString();
    const underReview = row.status !== 'published' && (await reviewOpen(db, row.id));
    if (underReview && patch.status === 'published') return jsonResponse(409, { error: REVIEW_OPEN_MESSAGE, code: 'review_open' });
    if (patch.status === 'published' && row.status !== 'published' && (await studyWithdrawn(db, row.translation_id))) return jsonResponse(409, { error: STUDY_WITHDRAWN_MESSAGE, code: 'case_study_withdrawn' });
    const saved = await saveArticleFields(db, row, patch, { changeSet: `editor-${fc.now().toISOString()}`, relinkChangeSet: manualChangeSet, tablesEdited: tables_edited === true });
    if (!saved.ok) {
      if (saved.code === 'tables_removed') {
        const { removed } = saved;
        return jsonResponse(409, {
          error: `This save would remove ${removed.table} table(s), ${removed.tr} row(s) and ${removed.td} cell(s). Open the article in source view, or confirm that the tables were edited on purpose.`,
          code: 'tables_removed',
          removed,
        });
      }
      if (saved.code === 'outbound_links') {
        return jsonResponse(422, { error: 'The outbound links break the source rules (at most two pool sources, none hand-written, none in the first paragraph or a heading, one per paragraph).', code: 'outbound_links', problems: saved.problems });
      }
      return jsonResponse(409, { error: 'Another article in this language already has this slug', code: 'slug_conflict' });
    }
    log('save-article', { lang: saved.language, converted: saved.converted, unresolved: saved.unresolved, relinked: saved.relinked, tables_edited: tables_edited === true });
    // Changed paragraphs of a draft are compared again; without the check they wait for a person.
    if (underReview && (await storedEngineSettings(fc.env, db)).fact_check) await requestCheck(fc.env, db, row.id, null);
    return jsonResponse(200, { success: true, content: saved.content, links_converted: saved.converted, links_unresolved: saved.unresolved, relinked: saved.relinked });
  };

  const generateDailyArticle: FnHandler = async (request, _rest, fc) => {
    const denied = roleGate(fc, 'STAFF', CONTENT_BODIES);
    if (denied) return denied;
    const body = await readJsonObject(request);
    if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
    const env = fc.env;
    const db = dbOf(fc);
    const started = fc.now().getTime();
    const date = fc.now().toISOString().slice(0, 10);
    const scheduledSilo = todaysSilo(date);
    if (await contentCapReached(fc, db, p5Of(env))) return jsonResponse(409, { error: CAP_REACHED_MESSAGE, code: 'monthly_cap' });
    const engine = await storedEngineSettings(env, db);
    if (engine.review && (await draftsWaiting(db))) return jsonResponse(409, { error: 'Five generated drafts are waiting to be read. Publish or delete one of them first.', code: 'drafts_waiting' });

    // 1. the title
    let title: TitleRow | null = null;
    let queueId: string | null = null;
    const { title_id, queue_job_id } = body.value;
    if (title_id !== undefined && title_id !== null && title_id !== '') {
      if (typeof title_id !== 'string' || !UUID_PATTERN.test(title_id)) return jsonResponse(400, { error: 'title_id must be a UUID' });
      title = await titleById(db, title_id);
      if (!title) return jsonResponse(404, { error: 'Title not found' });
      if (title.processed) return jsonResponse(409, { error: 'Title already processed' });
      queueId = typeof queue_job_id === 'string' && UUID_PATTERN.test(queue_job_id) ? queue_job_id : null;
    } else {
      const job = await claimQueueJob(db);
      if (job) {
        title = await titleById(db, job.titleId);
        queueId = job.queueId;
        if (!title || title.processed) {
          await db.rpc('mark_queue_job_failed', { queue_job_id: job.queueId, error_msg: 'title missing or processed' });
          title = null;
          queueId = null;
        }
      }
      if (!title) {
        const rotation = await rotationSilo(db, date);
        title = (await oldestUnprocessed(db, rotation)) ?? (await oldestUnprocessed(db, scheduledSilo)) ?? (await oldestUnprocessed(db, null));
        if (!title) return jsonResponse(200, { message: 'No unprocessed titles found', scheduled_silo: scheduledSilo, rotation_silo: rotation });
      }
    }
    const chosen = title;
    /** A claimed queue job goes back to the queue as failed (best effort), so the daily run can pick it again. */
    const releaseQueueJob = async (message: string): Promise<void> => {
      if (!queueId) return;
      try {
        await db.rpc('mark_queue_job_failed', { queue_job_id: queueId, error_msg: message.slice(0, 500) });
      } catch (e) {
        console.error(formatLogLine(LOG_PREFIX, 'data functions generate queue mark failed', { error: errorName(e) }));
      }
    };

    // 2. the run of the model call
    const tenant = tenantOf(env);
    let run: Awaited<ReturnType<typeof openRun>>;
    try {
      run = await openRun(db, { agent: 'content_daily', trigger: 'dashboard', idempotency_key: `content_daily:manual:${fc.uuid()}`, subject_type: 'article', tenant_id: tenant });
    } catch (e) {
      await releaseQueueJob('run not opened');
      throw e;
    }
    let acc = noUsage();
    const fail = async (code: string, message: string): Promise<Response> => {
      await releaseQueueJob(message);
      await closeQuietly(db, run.run_id, { status: 'failed', error: code }, acc);
      log('generate-daily-article', { outcome: 'failed', code });
      return jsonResponse(502, { error: message });
    };

    // 3. generate (only when the English slug is free: an article that cannot be inserted is never paid for)
    const slug = generateSlug(chosen.title);
    let generated: { content: string; excerpt: string; metaTitle: string; metaDescription: string; words: number; model: string; neighbours: number };
    try {
      if (await englishSlugTaken(db, slug)) return await fail(SLUG_CONFLICT, SLUG_CONFLICT_MESSAGE);
      const flag = snapshotFlag(await readFlag(env, CONTENT_FLAG));
      const prep = await prepareGeneration(db, chosen.title, chosen.silo_category ?? null, { grounded: engine.fact_check });
      const prompt = prep.prompt;
      const result = await p5Of(env).textLlm.anthropic({
        model: flag.model,
        maxTokens: GENERATE_MAX_TOKENS,
        userText: prompt,
        timeoutMs: GENERATE_TIMEOUT_MS,
        gatewayTimeoutMs: GENERATE_GATEWAY_TIMEOUT_MS,
        meta: { agent: 'content_daily', run_id: run.run_id, tenant_id: tenant, step: 'generate-en', prompt: prep.prompt_id },
      });
      if (result.usage) acc = addUsage(acc, result.usage, 'generate-en');
      if (!result.ok) return await fail(`llm_${result.code}`, `Article generation failed (llm_${result.code})`);
      let article: ReturnType<typeof parseMasterArticle>;
      try {
        article = parseMasterArticle(result.text, chosen.title);
      } catch (e) {
        if (e instanceof ArticleRejectedError) return await fail('article_rejected', e.message);
        throw e;
      }
      generated = { ...article, content: finishMasterContent(article.content, prep.links).content, model: result.model, neighbours: prep.articles };
    } catch (e) {
      await releaseQueueJob(`generation failed: ${errorName(e)}`);
      await closeQuietly(db, run.run_id, { status: 'failed', error: `generate: ${errorName(e)}` }, acc);
      throw e;
    }

    // 4. publish (a slug taken since the check above fails the same way: no log, title unprocessed, job released)
    try {
      const published = await publishEnglish(db, () => fc.uuid(), {
        title: chosen.title,
        slug,
        content: generated.content,
        excerpt: generated.excerpt,
        meta_title: generated.metaTitle,
        meta_description: generated.metaDescription,
      }, engine.review ? 'draft' : 'published');
      if (!published) return await fail(SLUG_CONFLICT, SLUG_CONFLICT_MESSAGE);
      if (engine.review) {
        // Without its row the draft could be published unchecked, so a hiccup of the database is tried again.
        const state = engine.fact_check ? 'waiting' : 'off';
        await openReview(db, published.article_id, state).catch(() => openReview(db, published.article_id, state));
      }
      await db.insert('article_generation_logs', {
        summary_data: {
          title: chosen.title,
          silo_category: chosen.silo_category,
          scheduled_silo: scheduledSilo,
          matched_scheduled_silo: chosen.silo_category === scheduledSilo,
          master_article_id: published.article_id,
          status: engine.review ? 'draft' : 'published',
          translations_pending: true,
          silo_neighbors_used: generated.neighbours,
        },
      });
      await db.update('article_titles', { processed: true, processed_at: fc.now().toISOString() }, { filters: [['id', 'eq', chosen.id]] });
      if (queueId) await db.rpc('mark_queue_job_completed', { queue_job_id: queueId, article_id: published.article_id });
      if (engine.fact_check) await requestCheck(env, db, published.article_id, run.run_id);
      else if (!engine.review) await purgeSeoKeys(env.SEO_CACHE, [listKey('en')]);
      await closeQuietly(db, run.run_id, { status: 'succeeded', output: { article_id: published.article_id, slug: published.slug, words: generated.words } }, acc);
      log('generate-daily-article', { outcome: engine.review ? 'draft' : 'published', words: generated.words, queue_job: queueId !== null });
      return jsonResponse(200, {
        success: true,
        message: engine.review ? 'English article written as a draft. It goes online when you publish it.' : 'English article generated and published.',
        scheduled_silo: scheduledSilo,
        matched_scheduled_silo: chosen.silo_category === scheduledSilo,
        title: chosen.title,
        silo_category: chosen.silo_category,
        article_id: published.article_id,
        master_article_id: published.article_id,
        slug: published.slug,
        status: engine.review ? 'draft' : 'published',
        translation_id: published.translation_id,
        silo_neighbors_used: generated.neighbours,
        model: generated.model,
        execution_time_ms: fc.now().getTime() - started,
      });
    } catch (e) {
      await releaseQueueJob(`publish failed: ${errorName(e)}`);
      await closeQuietly(db, run.run_id, { status: 'failed', error: `publish: ${errorName(e)}` }, acc);
      throw e;
    }
  };

  const generateSitemap: FnHandler = async (_request, _rest, fc) => {
    const denied = roleGate(fc, 'STAFF', CONTENT_BODIES);
    if (denied) return denied;
    const env = fc.env;
    const db = dbOf(fc);
    const site = env.SITE_ORIGIN.replace(/\/+$/, '');
    const rows = await selectAll<SitemapArticle & { id: string }>(db, 'articles', { columns: SITEMAP_ARTICLE_COLUMNS, filters: [['status', 'eq', 'published']] });
    const articles = sortLikeLive(rows);
    // lastmod of the static pages from their own rows (rebuild Phase 2 item 4).
    const [contentRows, serviceRows] = await Promise.all([
      selectAll<SitemapPageRow & { id: string }>(db, 'content_pages', { columns: SITEMAP_PAGE_COLUMNS, filters: [['status', 'eq', 'published']] }),
      selectAll<SitemapPageRow & { id: string }>(db, 'service_pages', { columns: SITEMAP_PAGE_COLUMNS, filters: [['status', 'eq', 'published']] }),
    ]);
    const build = buildSitemapXml(articles, { siteUrl: site, today: fc.now().toISOString().slice(0, 10), pageDates: pageDatesFromRows(contentRows, serviceRows), tools: await liveTools(env, db) });
    const publicUrl = `${site}/storage/v1/object/public/${SITEMAP_STORAGE_KEY}`;

    let uploaded: { filename: string; success: boolean; publicUrl: string | null; error?: string };
    const store = env.STORAGE_FILES;
    if (!store) {
      uploaded = { filename: SITEMAP_FILENAME, success: false, publicUrl: null, error: 'Storage is not configured' };
    } else {
      try {
        await store.put(SITEMAP_STORAGE_KEY, build.xml, {
          httpMetadata: { contentType: 'application/xml', cacheControl: 'max-age=3600' },
          customMetadata: { owner: 'service' },
        });
        uploaded = { filename: SITEMAP_FILENAME, success: true, publicUrl };
      } catch (e) {
        console.error(formatLogLine(LOG_PREFIX, 'data functions sitemap upload failed', { error: errorName(e) }));
        uploaded = { filename: SITEMAP_FILENAME, success: false, publicUrl: null, error: 'Storage upload failed' };
      }
    }

    const monitored = monitoredUrlRows(articles, site);
    let synced = 0;
    for (let i = 0; i < monitored.length; i += MONITORED_CHUNK) {
      const chunk = monitored.slice(i, i + MONITORED_CHUNK);
      try {
        await db.insert('gsc_monitored_urls', chunk, { onConflict: ['url'], ignoreDuplicates: false });
        synced += chunk.length;
      } catch (e) {
        if (!(e instanceof DbError) || e.status >= 500) throw e;
        console.error(formatLogLine(LOG_PREFIX, 'data functions sitemap monitored urls refused', { code: e.code ?? String(e.status) }));
      }
    }
    log('generate-sitemap', { urls: build.urls, uploaded: uploaded.success, monitored: synced });
    return jsonResponse(200, {
      success: uploaded.success,
      message: uploaded.success ? 'Sitemap generated and saved successfully' : 'Sitemap generated but not saved',
      stats: { type: 'complete', urls: build.urls, languages: SITEMAP_LANGUAGES.length, articles: build.articles, monitoredUrlsSynced: synced },
      storage: { uploaded: [uploaded], publicUrls: { sitemap: publicUrl } },
      // the XML itself, as live: the dashboard's sitemap dialog downloads and copies it from the answer
      sitemap: build.xml,
      ...(uploaded.success ? {} : { error: uploaded.error }),
    });
  };

  const translateArticle: FnHandler = async (request, _rest, fc) => {
    const denied = roleGate(fc, 'STAFF', CONTENT_BODIES);
    if (denied) return denied;
    const body = await readJsonObject(request);
    if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
    const { article_id, target_languages } = body.value;
    if (!article_id) return jsonResponse(400, { error: 'article_id required' });
    if (typeof article_id !== 'string' || !UUID_PATTERN.test(article_id)) return jsonResponse(404, { error: 'English article not found' });
    const explicit = Array.isArray(target_languages) && target_languages.length > 0;
    const langs: TargetLang[] = explicit ? TARGET_LANGS.filter((l) => (target_languages as unknown[]).includes(l)) : [...TARGET_LANGS];
    if (explicit && langs.length === 0) return jsonResponse(400, { error: 'target_languages names no supported language' });

    const env = fc.env;
    const db = dbOf(fc);
    const p5 = p5Of(env);
    const started = fc.now().getTime();
    const masters = await db.select<MasterRow & Record<string, unknown>>('articles', { columns: MASTER_COLUMNS, filters: [['id', 'eq', article_id], ['language', 'eq', 'en']], limit: 1 });
    const master = masters[0];
    if (!master) return jsonResponse(404, { error: 'English article not found' });
    if (!master.translation_id) return jsonResponse(400, { error: 'English article has no translation group' });
    if (await reviewOpen(db, master.id)) return jsonResponse(409, { error: REVIEW_OPEN_MESSAGE, code: 'review_open' });
    if (await studyWithdrawn(db, master.translation_id)) return jsonResponse(409, { error: STUDY_WITHDRAWN_MESSAGE, code: 'case_study_withdrawn' });
    const group = master.translation_id;

    const present = await db.select<{ id: string; language: string; slug: string }>('articles', { columns: 'id,language,slug', filters: [['translation_id', 'eq', group]] });
    const existing = new Map(present.map((r) => [r.language, r]));
    const details: Partial<Record<TargetLang, LanguageDetail>> = {};
    /** The slug of every asked-for language that exists (present before or translated now), for IndexNow. */
    const slugs = new Map<TargetLang, string>();
    const todo: TargetLang[] = [];
    for (const lang of langs) {
      const row = existing.get(lang);
      if (row) {
        details[lang] = { success: true, article_id: row.id, skipped: true };
        if (row.slug) slugs.set(lang, row.slug);
      } else todo.push(lang);
    }

    if (todo.length > 0 && (await contentCapReached(fc, db, p5))) return jsonResponse(409, { error: CAP_REACHED_MESSAGE, code: 'monthly_cap' });

    const tenant = tenantOf(env);
    const run =
      todo.length > 0
        ? await openRun(db, {
            agent: 'content_daily.translate',
            trigger: 'dashboard',
            idempotency_key: `content_daily.translate:manual:${group}:${fc.uuid()}`,
            subject_type: 'article',
            subject_id: master.id,
            tenant_id: tenant,
          })
        : null;
    let acc = noUsage();
    const siteBase = env.SITE_ORIGIN.replace(/\/+$/, '');
    const languageUrl = (lang: TargetLang, slug: string): string => `${siteBase}/${lang}/${blogSegment(lang)}/${slug}`;
    const newUrls: string[] = [];
    const original = {
      title: master.title,
      content: master.content ?? '',
      excerpt: master.excerpt || '',
      metaTitle: master.meta_title || master.title,
      metaDescription: master.meta_description || '',
    };

    let linkDataCache: LinkData | null = null;
    const linkData = async (): Promise<LinkData> => (linkDataCache ??= await loadLinkData(db));
    const translateOne = async (lang: TargetLang, runId: string): Promise<LanguageDetail> => {
      const meta = (step: string, prompt: string) => ({ agent: 'content_daily.translate', run_id: runId, tenant_id: tenant, step, prompt });
      try {
        const translation = await translateToLanguage(original, LANGUAGE_NAMES[lang], lang, {
          call: async (prompt, kind) => {
            const usageStep = kind === 'main' ? 'translate' : kind === 'meta' ? 'translate-meta' : 'translate-table';
            try {
              const answer = await callGemini(p5.textLlm, prompt, {
                meta:
                  kind === 'main'
                    ? meta(`translate-${lang}`, TRANSLATE_PROMPT_ID)
                    : kind === 'meta'
                      ? meta(`translate-meta-${lang}`, TRANSLATE_META_PROMPT_ID)
                      : meta(`translate-table-${lang}`, TRANSLATE_TABLE_PROMPT_ID),
                sleep,
              });
              for (const u of answer.usage) acc = addUsage(acc, u, usageStep);
              return answer.text;
            } catch (e) {
              for (const u of geminiFailureUsage(e)) acc = addUsage(acc, u, usageStep);
              throw e;
            }
          },
          now: () => fc.now().getTime(),
          sleep,
          links: await linkData(),
        });
        try {
          const rows = await db.insert<{ id: string }>(
            'articles',
            {
              title: translation.title,
              slug: translation.slug,
              content: translation.content,
              excerpt: translation.excerpt,
              language: lang,
              status: 'published',
              meta_title: translation.metaTitle,
              meta_description: translation.metaDescription,
              translation_id: group,
              featured_image: master.featured_image,
              featured_image_alt: master.featured_image_alt,
            },
            { returning: 'id' },
          );
          newUrls.push(languageUrl(lang, translation.slug));
          slugs.set(lang, translation.slug);
          return { success: true, ...(rows[0]?.id ? { article_id: rows[0].id } : {}), title: translation.title };
        } catch (e) {
          if (!(e instanceof DbError && e.code === '23505')) throw e;
          const landed = await db.select<{ id: string; slug: string | null }>('articles', {
            columns: 'id,slug',
            filters: [['translation_id', 'eq', group], ['language', 'eq', lang]],
            limit: 1,
          });
          if (landed.length > 0) {
            if (landed[0].slug) slugs.set(lang, landed[0].slug);
            return { success: true, article_id: landed[0].id, skipped: true, note: 'duplicate' };
          }
          return { success: false, error: `The slug ${translation.slug} is already used by another ${lang} article` };
        }
      } catch (e) {
        const error = translationError(e);
        return error === 'GEMINI_OVERLOADED' ? { success: false, error, retry_later: true } : { success: false, error };
      }
    };

    // 3 at a time; no language starts after the budget or after OVERLOAD_STOP consecutive overloads.
    const notStarted: TargetLang[] = [];
    const stop: { reason: 'budget' | 'overloaded' | null } = { reason: null };
    if (run) {
      const runId = run.run_id;
      const queue = [...todo];
      let overloadStreak = 0;
      const worker = async (): Promise<void> => {
        for (let lang = queue.shift(); lang !== undefined; lang = queue.shift()) {
          if (overloadStreak >= OVERLOAD_STOP) stop.reason ??= 'overloaded';
          else if (fc.now().getTime() - started >= TRANSLATE_BUDGET_MS) stop.reason ??= 'budget';
          if (stop.reason) {
            notStarted.push(lang);
            continue;
          }
          const detail = await translateOne(lang, runId);
          details[lang] = detail;
          overloadStreak = detail.error === 'GEMINI_OVERLOADED' ? overloadStreak + 1 : 0;
        }
      };
      await Promise.all(Array.from({ length: Math.min(TRANSLATE_CONCURRENCY, queue.length) }, () => worker()));
    }
    for (const lang of notStarted) {
      details[lang] = { success: false, error: stop.reason === 'overloaded' ? 'GEMINI_OVERLOADED' : 'BUDGET_EXCEEDED', skipped: true, retry_later: true };
    }

    // All languages: the ones not done are queued, and the master is published (as the deployed function did).
    let queued = 0;
    if (!explicit) {
      const pending = langs.filter((l) => details[l]?.success !== true);
      if (pending.length > 0 && run) {
        if (env.TRANSLATIONS) {
          const forDate = fc.now().toISOString().slice(0, 10);
          const messages: TranslationMessageV1[] = pending.map((language) => ({
            v: 1,
            translation_id: group,
            en_article_id: master.id,
            language,
            origin: 'manual',
            for_date: forDate,
            parent_run_id: run.run_id,
          }));
          try {
            for (let i = 0; i < messages.length; i += SEND_BATCH_MAX) {
              const chunk = messages.slice(i, i + SEND_BATCH_MAX);
              await env.TRANSLATIONS.sendBatch(chunk.map((m) => ({ body: m })));
              queued += chunk.length;
              for (const m of chunk) details[m.language] = { ...(details[m.language] ?? { success: false }), queued: true };
            }
          } catch (e) {
            console.error(formatLogLine(LOG_PREFIX, 'data functions translate enqueue failed', { queued, error: errorName(e) }));
          }
        } else {
          console.error(formatLogLine(LOG_PREFIX, 'data functions translate queue not bound', { pending: pending.length }));
        }
      }
      try {
        await db.update('articles', { status: 'published', ...(master.status === 'published' ? {} : { published_at: fc.now().toISOString() }) }, { filters: [['id', 'eq', master.id]] });
      } catch (e) {
        if (!(e instanceof DbError) || e.status >= 500) throw e;
      }
    }

    const done = langs.filter((l) => details[l]?.success === true).length;
    const overloaded = langs.some((l) => details[l]?.error === 'GEMINI_OVERLOADED');
    // As live: the English URL plus every asked-for language that exists now, whether or not this call added one.
    const indexUrls = [`${siteBase}/en/blog/${master.slug}`];
    for (const lang of langs) {
      const slug = slugs.get(lang);
      if (details[lang]?.success === true && slug) indexUrls.push(languageUrl(lang, slug));
    }
    const indexnow = (await submitIndexNow(p5.sources, { key: env.INDEXNOW_KEY, siteOrigin: env.SITE_ORIGIN, urls: indexUrls })) === true;
    if (newUrls.length > 0) {
      const newLangs = langs.filter((l) => details[l]?.success === true && details[l]?.skipped !== true);
      await purgeSeoKeys(env.SEO_CACHE, [...newLangs.map(listKey), translationsKey(group)]);
    }
    if (run) {
      const translatedNow = todo.filter((l) => details[l]?.success === true).length;
      await closeQuietly(
        db,
        run.run_id,
        translatedNow > 0 || queued > 0
          ? { status: 'succeeded', output: { languages: langs.length, translated: translatedNow, new: newUrls.length, queued } }
          : { status: 'failed', error: overloaded ? 'gemini_overloaded' : 'translate_failed', output: { languages: langs.length } },
        acc,
      );
    }
    log('translate-article', { mode: explicit ? 'languages' : 'all', languages: langs.length, done, queued, overloaded });

    const answer: Record<string, unknown> = {
      success: explicit ? done > 0 : true,
      message: `Translated to ${done} language(s)`,
      translations: done,
      total_languages: langs.length,
      queued,
      execution_time_ms: fc.now().getTime() - started,
      indexing: { indexnow },
      details,
      gemini_overloaded: overloaded,
    };
    if (explicit && done === 0) {
      const first = langs.map((l) => details[l]?.error).find((e): e is string => typeof e === 'string');
      answer.error = first ?? 'Translation failed';
      return jsonResponse(502, answer);
    }
    return jsonResponse(200, answer);
  };

  return { fixArticleLinks, saveArticle, generateDailyArticle, generateSitemap, translateArticle };
}

const defaults = createContentFunctions();

/** /functions/v1/fix-article-links (STAFF). */
export const fixArticleLinks: FnHandler = defaults.fixArticleLinks;
/** /functions/v1/save-article (STAFF). */
export const saveArticle: FnHandler = defaults.saveArticle;
/** /functions/v1/generate-daily-article (STAFF). */
export const generateDailyArticle: FnHandler = defaults.generateDailyArticle;
/** /functions/v1/generate-sitemap (STAFF). */
export const generateSitemap: FnHandler = defaults.generateSitemap;
/** /functions/v1/translate-article (STAFF). */
export const translateArticle: FnHandler = defaults.translateArticle;
