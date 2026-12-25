// /functions/v1/article-review (roadmap WP 7.1): a person reads a generated draft, clears its marked places and puts it
// online. Staff only: 401 {"error":"Authentication required"}, 403 {"error":"Staff access required"}.
//
//   {op: 'list'}                              {drafts: ReviewListItem[]}, the oldest first
//   {op: 'get', article_id}                   ReviewAnswer; review null when the article needs no release
//   {op: 'confirm', article_id, ids: [...]}   the points a person has checked themselves -> ReviewAnswer
//   {op: 'confirm', article_id, read_all: true}   every paragraph that was NOT checked, only while no check runs; marked
//                                             statements are never confirmed in bulk
//   {op: 'check', article_id}                 compares again what has open points or no result -> ReviewAnswer
//   {op: 'publish', article_id}               PublishAnswer; 409 {code: 'points_open'} while a place is open, 409
//                                             {code: 'changed_meanwhile'} when the text changed after it was read
//
// Rules
//   - Works with the switches off as well, so that a draft can always be finished.
//   - This is the only way a draft with an open review becomes 'published' (hook of table articles); the release is
//     written with the user's id, and taken back when the article cannot be saved.
//   - published_at is the moment of the release: the drafts for social media count a new article from it.
//   - After publishing the 13 translations are queued as the daily run does, when agent.content_daily translates;
//     otherwise the next daily run finds the article.
//   - Logs hold ids and counts, never text.

import type { PublishAnswer, ReviewAnswer, ReviewListItem, ReviewView } from '../../../../shared/src/business/article-review';
import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { resolvePageType } from '../../../../../middleware/slugs';
import { closeRun, EMPTY_USAGE, openRun } from '../../agents/runs';
import { loadArticle, loadReview, requestCheck, type ReviewedArticle } from '../../article-review/check';
import { viewOf, type ReviewRow } from '../../article-review/evaluate';
import { saveArticleFields } from '../../content/article-store';
import { contentFlag, storedEngineSettings } from '../../content/engine';
import { snapshotFlag, tenantOf } from '../../content/flag';
import { TARGET_LANGS } from '../../content/languages';
import { listKey, pageCacheKeys, purgeSeoKeys, translationsKey } from '../../content/seo-purge';
import type { Db } from '../../db/postgrest';
import { LOG_PREFIX } from '../../env';
import type { TranslationMessageV1 } from '../../queues/messages';
import { callDb, errorName, readJsonObject, roleGate, UUID_PATTERN } from './auth-gate';
import type { FnContext, FnHandler } from './registry';
import { CONTENT_BODIES } from './social';

const TABLE = 'article_reviews';
/** After this long a check that never came back no longer holds up the person. */
const STUCK_MS = 30 * 60_000;
const LIST_MAX = 50;

const refuse = (status: number, code: string, error: string): Response => jsonResponse(status, { error, code });
const CHANGED = 'Somebody or the check changed this draft at the same moment. Nothing was saved: look at it again.';

const canReadAll = (r: ReviewRow, now: Date): boolean => r.state === 'failed' || r.state === 'off' || (r.state === 'waiting' && now.getTime() - Date.parse(r.updated_at) > STUCK_MS);

async function answer(db: Db, fc: FnContext, id: string): Promise<{ body: ReviewAnswer; article: ReviewedArticle | null; row: ReviewRow | null }> {
  const [article, row] = [await loadArticle(db, id), await loadReview(db, id)];
  const open = article && row && row.released_at === null && article.status !== 'published';
  const review = open ? await viewOf(article, row) : null;
  return { article, row, body: { review, can_check: review !== null && (await storedEngineSettings(fc.env, db)).fact_check, can_read_all: open ? canReadAll(row, fc.now()) : false } };
}

/** Confirms open points; false when the row changed between reading and writing. */
async function confirm(db: Db, fc: FnContext, row: ReviewRow, view: ReviewView, wanted: ReadonlySet<string> | 'unread', by: string): Promise<boolean> {
  const at = fc.now().toISOString();
  const ids = new Set(view.segments.flatMap((s) => s.points).filter((p) => !p.confirmed && (wanted === 'unread' ? p.kind === 'not_checked' : wanted.has(p.id))).map((p) => p.id));
  if (ids.size === 0) return true;
  const confirmed = [...(Array.isArray(row.confirmed) ? row.confirmed : []), ...[...ids].map((id) => ({ id, by, at }))];
  return (await db.update(TABLE, { confirmed, updated_at: new Date().toISOString() }, { filters: [['article_id', 'eq', row.article_id], ['updated_at', 'eq', row.updated_at], ['released_at', 'is', null]], returning: 'article_id' })).length === 1;
}

/** The 13 language versions, as the daily run queues them; 0 when that is off or fails (the next daily run does it). */
async function queueTranslations(db: Db, fc: FnContext, article: ReviewedArticle): Promise<number> {
  try {
    const flag = snapshotFlag(await contentFlag(fc.env));
    if (!flag.enabled || flag.mode === 'shadow' || !flag.steps.includes('translate') || !article.translation_id || !fc.env.TRANSLATIONS) return 0;
    const translation_id = article.translation_id;
    const run = await openRun(db, { agent: 'content_daily', trigger: 'dashboard', idempotency_key: `content_daily:release:${article.id}:${fc.uuid()}`, subject_type: 'article', subject_id: article.id, tenant_id: tenantOf(fc.env) });
    const for_date = fc.now().toISOString().slice(0, 10);
    await fc.env.TRANSLATIONS.sendBatch(TARGET_LANGS.map((language) => ({ body: { v: 1, translation_id, en_article_id: article.id, language, origin: 'manual', for_date, parent_run_id: run.run_id } satisfies TranslationMessageV1 })));
    await closeRun(db, run.run_id, { status: 'succeeded', output: { released: true, article_id: article.id, slug: article.slug, translations: TARGET_LANGS.length } }, { ...EMPTY_USAGE, by_step: {} });
    return TARGET_LANGS.length;
  } catch (e) {
    console.error(formatLogLine(LOG_PREFIX, 'data functions article-review translations not queued', { error: errorName(e) }));
    return 0;
  }
}

async function publish(db: Db, fc: FnContext, article: ReviewedArticle, row: ReviewRow, by: string): Promise<Response> {
  const release = { released_at: fc.now().toISOString(), released_by: by, updated_at: new Date().toISOString() };
  // Only the row that was read is released: a confirmation or a result that came in meanwhile is looked at first.
  if ((await db.update(TABLE, release, { filters: [['article_id', 'eq', article.id], ['updated_at', 'eq', row.updated_at], ['released_at', 'is', null]], returning: 'article_id' })).length !== 1) return refuse(409, 'changed_meanwhile', CHANGED);
  let saved: Awaited<ReturnType<typeof saveArticleFields>>;
  const undo = (): Promise<unknown> => db.update(TABLE, { released_at: null, released_by: null, updated_at: new Date().toISOString() }, { filters: [['article_id', 'eq', article.id]] });
  try {
    saved = await saveArticleFields(db, article, { status: 'published', published_at: release.released_at }, { changeSet: `release-${release.released_at}`, unchangedSince: true });
  } catch (e) {
    const now = await loadArticle(db, article.id).catch(() => null);
    // The links of other articles are made again every night; only an article that is not online is held back again.
    if (now?.status !== 'published') {
      await undo();
      throw e;
    }
    saved = { ok: true, content: null, language: article.language, converted: 0, unresolved: 0, relinked: 0 };
  }
  if (!saved.ok) {
    await undo();
    return refuse(409, 'changed_meanwhile', CHANGED);
  }
  const route = resolvePageType('en', ['blog', article.slug]);
  await purgeSeoKeys(fc.env.SEO_CACHE, [listKey(article.language), ...(article.translation_id ? [translationsKey(article.translation_id)] : []), ...(route ? pageCacheKeys(route, { translation_id: article.translation_id }) : [])]).catch(() => {});
  const translations = await queueTranslations(db, fc, article);
  console.log(formatLogLine(LOG_PREFIX, 'data functions article-review published', { article: article.id, translations }));
  return jsonResponse(200, { published: true, url: `/en/blog/${article.slug}`, translations } satisfies PublishAnswer);
}

export const articleReview: FnHandler = async (request, _rest, fc) => {
  const denied = roleGate(fc, 'STAFF', CONTENT_BODIES);
  if (denied) return denied;
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });
  const body = await readJsonObject(request);
  if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
  const { op, article_id, ids, read_all } = body.value;
  const db = callDb(fc);

  if (op === 'list') {
    const rows = await db.select<ReviewRow>(TABLE, { columns: 'article_id,state,checks,confirmed,error,request_id,released_at,created_at,updated_at', filters: [['released_at', 'is', null]], order: [{ column: 'created_at', ascending: true }], limit: LIST_MAX });
    const drafts: ReviewListItem[] = [];
    for (const row of rows) {
      const article = await loadArticle(db, row.article_id);
      if (article && article.status !== 'published') drafts.push({ article_id: article.id, title: article.title, state: row.state, open: (await viewOf(article, row)).open, created_at: row.created_at });
    }
    return jsonResponse(200, { drafts });
  }

  if (typeof article_id !== 'string' || !UUID_PATTERN.test(article_id)) return jsonResponse(400, { error: 'article_id must be a UUID' });
  const id = article_id.toLowerCase();
  const by = fc.principal.kind === 'user' ? fc.principal.uid : '';
  const now = await answer(db, fc, id);
  if (!now.article) return jsonResponse(404, { error: 'Article not found' });
  if (op === 'get') return jsonResponse(200, now.body);
  if (!now.body.review || !now.row) return refuse(409, 'no_open_review', 'This article needs no release.');

  switch (op) {
    case 'confirm': {
      if (read_all === true && !now.body.can_read_all) return refuse(409, 'check_running', 'The fact check has not finished. Wait for it, or confirm the places one by one.');
      if (read_all !== true && (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every((x) => typeof x === 'string'))) return jsonResponse(400, { error: 'ids must be a list' });
      if (!(await confirm(db, fc, now.row, now.body.review, read_all === true ? 'unread' : new Set(ids as string[]), by))) return refuse(409, 'changed_meanwhile', CHANGED);
      break;
    }
    case 'check': {
      if (!now.body.can_check) return refuse(409, 'check_off', 'The fact check is switched off. Switch it on under Approvals, Agent switches, Daily article.');
      // What was marked is compared again: a fact may have been confirmed since. Results without a mark stay.
      const confirmed = new Set((Array.isArray(now.row.confirmed) ? now.row.confirmed : []).map((c) => c.id));
      const checks = Object.fromEntries(Object.entries(now.row.checks ?? {}).filter(([, r]) => Array.isArray(r?.points) && r.points.every((p) => confirmed.has(p.id))));
      await requestCheck(fc.env, db, id, null, checks);
      break;
    }
    case 'publish':
      if (now.body.review.open > 0) return refuse(409, 'points_open', `${now.body.review.open} place(s) are still open. Change them or confirm them first.`);
      return publish(db, fc, now.article, now.row, by);
    default:
      return jsonResponse(400, { error: 'Unknown op' });
  }
  return jsonResponse(200, (await answer(db, fc, id)).body);
};
