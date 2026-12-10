// WP7-8a: the content, collector and social handlers on the real data engine (node:sqlite with the ops migrations), as
// a staff caller. The handlers' Db port is the one thing that changes between the two suites below:
//   - "reference Db": EngineDb, a small Db over the engine defined here. It states what the handlers need from the
//     port: rpc through engine.rpc(name, args, service, 'server') (agent_run_begin, get_next_queue_job,
//     mark_queue_job_*), insert on_conflict with ignore-duplicates returning only the rows it inserted, a merge upsert
//     of 500 rows in one call, and DataError mapped to DbError(status, code).
//   - "D1Db": the Db of the registered handlers (callDb(fc) = new D1Db(fc.engine), WP7-7), with hn-collector driven
//     through handleFunctions. This suite is skipped while D1Db is the wave-0 stub and runs once it is implemented.
// Paths: generate (queue job claimed and completed, run closed with usage; a taken English slug, before the model call
// and through the insert's unique key, fails with the job released), translate (one language synchronously),
// sitemap (fake R2 and the gsc_monitored_urls merge, 501 URLs), hn-collector (agent_run_begin), reddit-collector
// (ignore-duplicates: only new rows count), post-to-social-media (the hashtag run). Synthetic data only.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngine, type DataEngine } from '../../../../shared/src/data/engine';
import { DataError, type AuthContext, type Condition, type SelectItem, type WriteOptions } from '../../../../shared/src/data/types';
import { createSqliteDriver, type SqliteD1 } from '../../../../shared/test/helpers/sqlite-driver';
import { GENERATE_PROMPT_ID } from '../../../src/content/generate-en';
import { TRANSLATE_PROMPT_ID } from '../../../src/content/translate';
import { createCollectorFunctions } from '../../../src/data-plane/functions/collectors';
import { createContentFunctions, SITEMAP_STORAGE_KEY, SLUG_CONFLICT_MESSAGE } from '../../../src/data-plane/functions/content';
import type { FnContext, FnHandler } from '../../../src/data-plane/functions/registry';
import { handleFunctions } from '../../../src/data-plane/functions/router';
import { createSocialFunction } from '../../../src/data-plane/functions/social';
import { D1Db } from '../../../src/db/d1';
import { DbError, type Db, type Filter, type InsertOptions, type Row, type SelectOptions, type UpdateOptions } from '../../../src/db/postgrest';
import { okText, type TestP5Ports } from '../../../src/ports/p5-stub/index';
import type { P5ScrapeMessage } from '../../../src/queues/messages';
import { FakeR2Bucket } from '../../helpers/agent-env';
import { recordingQueue, type RecordingQueue } from '../../helpers/ops';
import { articleHtml, delimiterAnswer, modelJson } from '../../p5/content/fixtures';
import { contentHarness } from '../../p5/content/helpers';
import { answer, fnContext, fnRequest } from './harness-8a';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const NOW = Date.UTC(2026, 11, 6, 10, 7, 30);
const SITE = 'https://www.micronshub.eu';
const id = (prefix: string, n: number) => `${prefix.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;

// ----- the reference Db over the engine -----

const STAR: readonly SelectItem[] = Object.freeze([{ kind: 'star' }]);

function selectList(columns: string | undefined): readonly SelectItem[] {
  if (!columns || columns.trim() === '*') return STAR;
  return columns.split(',').map((c) => ({ kind: 'column', name: c.trim() }) as SelectItem);
}

/** The PostgREST literal of an array operand ({"a","b"}), as the port sends it. */
function arrayLiteral(values: ReadonlyArray<string | number>): string {
  return `{${values.map((v) => (typeof v === 'number' ? String(v) : `"${v.replace(/["\\]/g, (c) => `\\${c}`)}"`)).join(',')}}`;
}

function condition(f: Filter): Condition {
  const [column, op, value] = f;
  const base = { kind: 'cond' as const, column, negate: false };
  switch (op) {
    case 'in':
      return { ...base, op, value: (value as ReadonlyArray<string | number>).map(String) };
    case 'cs':
    case 'ov':
      return { ...base, op, value: arrayLiteral(value as ReadonlyArray<string | number>) };
    case 'is':
      return { ...base, op, value: value === null ? 'null' : String(value) };
    case 'ilike':
      return { ...base, op, value: String(value).replace(/[\\%_]/g, (c) => `\\${c}`) };
    default:
      return { ...base, op, value: String(value) };
  }
}

function returning(r: boolean | string | undefined): readonly SelectItem[] | null {
  if (r === undefined || r === false) return null;
  return r === true ? STAR : selectList(r);
}

function write(o: Partial<WriteOptions>): WriteOptions {
  return { onConflict: null, resolution: null, returning: null, missingDefault: false, columns: null, single: false, ...o };
}

/** A Db over the engine as the service principal (the reference for what the handlers need from D1Db). */
class EngineDb implements Db {
  private readonly engine: DataEngine;
  private ctx: Promise<AuthContext> | null = null;

  constructor(engine: DataEngine) {
    this.engine = engine;
  }

  private service(): Promise<AuthContext> {
    this.ctx ??= this.engine.context({ kind: 'service' });
    return this.ctx;
  }

  private async run<T>(f: (ctx: AuthContext) => Promise<T>): Promise<T> {
    try {
      return await f(await this.service());
    } catch (e) {
      if (e instanceof DataError) throw new DbError(e.status, e.body.code, `engine: ${e.status} ${e.body.code}`);
      throw e;
    }
  }

  async select<T extends Row = Row>(table: string, o: SelectOptions = {}): Promise<T[]> {
    if ((o.filters ?? []).some((f) => f[1] === 'ilike' && String(f[2]).includes('*'))) return [];
    return this.run(async (ctx) => {
      const r = await this.engine.select(
        table,
        {
          select: selectList(o.columns),
          where: (o.filters ?? []).map(condition),
          order: (o.order ?? []).map((x) => ({ column: x.column, desc: x.ascending === false, nulls: null })),
          limit: o.limit ?? null,
          offset: null,
          count: false,
          single: false,
          head: false,
        },
        ctx,
      );
      return r.rows as T[];
    });
  }

  async insert<T extends Row = Row>(table: string, rows: Row | readonly Row[], o: InsertOptions = {}): Promise<T[]> {
    const list = (Array.isArray(rows) ? rows : [rows]) as ReadonlyArray<Record<string, unknown>>;
    const conflict = o.onConflict?.length ? o.onConflict : null;
    return this.run(async (ctx) => {
      const r = await this.engine.insert(
        table,
        list,
        write({ onConflict: conflict, resolution: conflict ? (o.ignoreDuplicates === false ? 'merge' : 'ignore') : null, returning: returning(o.returning) }),
        ctx,
      );
      return (r.rows ?? []) as T[];
    });
  }

  async update<T extends Row = Row>(table: string, patch: Row, o: UpdateOptions): Promise<T[]> {
    return this.run(async (ctx) => {
      const r = await this.engine.update(table, patch as Record<string, unknown>, o.filters.map(condition), write({ returning: returning(o.returning) }), ctx);
      return (r.rows ?? []) as T[];
    });
  }

  async rpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
    return this.run(async (ctx) => (await this.engine.rpc(name, args, ctx, 'server')).value as T);
  }
}

/** False while D1Db is the wave-0 stub (its methods throw 'not implemented'). */
async function d1DbImplemented(): Promise<boolean> {
  const sqlite = createSqliteDriver();
  try {
    await new D1Db(createEngine({ driver: sqlite.driver })).select('articles', { columns: 'id', limit: 1 });
    return true;
  } catch (e) {
    return !(e instanceof Error && e.message.startsWith('not implemented'));
  } finally {
    sqlite.close();
  }
}

const D1DB_READY = await d1DbImplemented();

interface Suite {
  name: string;
  /** The Db factory given to the handler factories; undefined = their default (callDb, i.e. D1Db). */
  db: ((fc: FnContext) => Db) | undefined;
  ready: boolean;
  /** hn-collector is driven through the router with the registered handler. */
  viaRouter: boolean;
}

const SUITES: Suite[] = [
  { name: 'reference Db over the engine', db: (fc) => new EngineDb(fc.engine), ready: true, viaRouter: false },
  { name: 'D1Db (the registered handlers, WP7-7)', db: undefined, ready: D1DB_READY, viaRouter: true },
];

for (const suite of SUITES) {
  describe.skipIf(!suite.ready)(`content, collector and social handlers on the data engine: ${suite.name}`, () => {
    let sqlite: SqliteD1;
    let engine: DataEngine;
    let service: AuthContext;
    let p5: TestP5Ports;
    let r2: FakeR2Bucket;
    let scrapes: RecordingQueue;
    let translationsSent: () => unknown[];
    let fc: () => FnContext;
    const clock = { t: NOW };

    beforeEach(async () => {
      clock.t = NOW;
      sqlite = createSqliteDriver();
      const now = () => new Date(clock.t);
      engine = createEngine({ driver: sqlite.driver, now, uuid: () => crypto.randomUUID() });
      service = await engine.context({ kind: 'service' });
      const base = contentHarness({ now: NOW });
      p5 = base.p5;
      r2 = new FakeR2Bucket();
      scrapes = recordingQueue();
      Object.assign(base.env, { STORAGE_FILES: r2 as unknown as R2Bucket, SCRAPES: scrapes.binding });
      translationsSent = () => base.translations.sent.map((s) => s.body);
      fc = () => fnContext({ who: 'staff', env: base.env, engine, now, uuid: () => crypto.randomUUID() });
    });

    afterEach(() => sqlite.close());

    const content = () => createContentFunctions({ db: suite.db, p5: () => p5, sleep: async () => {} });

    async function call(handler: FnHandler, path: string, init: RequestInit & { json?: unknown } = {}): Promise<{ status: number; body: any }> {
      const a = await answer(await handler(fnRequest(path, init), '', fc()));
      return { status: a.status, body: a.body };
    }

    async function seed(table: string, rows: Array<Record<string, unknown>>): Promise<void> {
      await engine.insert(table, rows, write({}), service);
    }

    async function rows(table: string): Promise<Array<Record<string, unknown>>> {
      return (await engine.select(table, { select: STAR, where: [], order: [], limit: null, offset: null, count: false, single: false, head: false }, service)).rows as Array<
        Record<string, unknown>
      >;
    }

    it('generate-daily-article claims the queue job, publishes, completes the job and closes the run with usage', async () => {
      await seed('article_titles', [{ id: id('b', 1), title: 'Five axis strategies', silo_category: null, processed: false }]);
      const queueId = (await engine.rpc('enqueue_next_article', {}, service, 'server')).value;
      expect(typeof queueId).toBe('string');
      p5.textLlm.setScript((c) =>
        c.meta.prompt === GENERATE_PROMPT_ID ? okText(modelJson(articleHtml(2300, { seed: 3 })), { model: c.model, usage: { input_tokens: 5000, output_tokens: 9000, cost_usd: 0.15 } }) : okText(''),
      );
      const a = await call(content().generateDailyArticle, 'generate-daily-article', { method: 'POST', json: {} });
      expect(a.status).toBe(200);
      expect(a.body).toMatchObject({ success: true, title: 'Five axis strategies', status: 'published' });
      const article = (await rows('articles')).find((r) => r.id === a.body.article_id)!;
      expect(article).toMatchObject({ language: 'en', status: 'published', translation_id: a.body.translation_id });
      expect((await rows('article_generation_queue')).find((q) => q.id === queueId)).toMatchObject({ status: 'completed' });
      expect((await rows('article_titles'))[0].processed).toBe(true);
      const run = (await rows('agent_runs'))[0];
      expect(run).toMatchObject({ agent: 'content_daily', trigger: 'dashboard', status: 'succeeded', llm_calls: 1, input_tokens: 5000, output_tokens: 9000 });
      expect(p5.textLlm.calls[0].meta).toMatchObject({ run_id: run.id });
    });

    it('generate-daily-article: an English slug that another article has -> 502 slug_conflict; job failed, title unprocessed, run failed', async () => {
      const other = { id: id('a', 1), title: 'Five-Axis Strategies!', slug: 'five-axis-strategies', language: 'en', status: 'draft', translation_id: id('9', 1), content: '<p>Hand written.</p>' };
      await seed('articles', [other]);
      await seed('article_titles', [{ id: id('b', 1), title: 'Five axis strategies', silo_category: null, processed: false }]);
      const queueId = (await engine.rpc('enqueue_next_article', {}, service, 'server')).value;
      p5.textLlm.setScript((c) => okText(modelJson(articleHtml(2300, { seed: 3 })), { model: c.model }));
      const a = await call(content().generateDailyArticle, 'generate-daily-article', { method: 'POST', json: {} });
      expect(a).toEqual({ status: 502, body: { error: SLUG_CONFLICT_MESSAGE } });
      expect(p5.textLlm.calls).toEqual([]);
      expect((await rows('article_generation_queue')).find((q) => q.id === queueId)).toMatchObject({ status: 'failed' });
      expect((await rows('article_titles'))[0].processed).toBe(false);
      expect(await rows('agent_runs')).toEqual([expect.objectContaining({ agent: 'content_daily', status: 'failed', error: 'slug_conflict' })]);
      expect(await rows('article_generation_logs')).toEqual([]);
      expect(await rows('articles')).toEqual([expect.objectContaining({ id: other.id, status: 'draft', content: other.content })]);
    });

    it('generate-daily-article: the slug taken while the model runs -> the insert unique key (23505) gives the same 502', async () => {
      await seed('article_titles', [{ id: id('b', 1), title: 'Five axis strategies', silo_category: null, processed: false }]);
      const queueId = (await engine.rpc('enqueue_next_article', {}, service, 'server')).value;
      const other = { id: id('a', 2), title: 'Five axis strategies', slug: 'five-axis-strategies', language: 'en', status: 'draft', translation_id: id('9', 2), content: '<p>Hand written.</p>' };
      p5.textLlm.setScript(async (c) => {
        await seed('articles', [other]);
        return okText(modelJson(articleHtml(2300, { seed: 3 })), { model: c.model, usage: { input_tokens: 5000, output_tokens: 9000, cost_usd: 0.15 } });
      });
      const a = await call(content().generateDailyArticle, 'generate-daily-article', { method: 'POST', json: {} });
      expect(a).toEqual({ status: 502, body: { error: SLUG_CONFLICT_MESSAGE } });
      expect(p5.textLlm.calls).toHaveLength(1);
      expect((await rows('article_generation_queue')).find((q) => q.id === queueId)).toMatchObject({ status: 'failed' });
      expect((await rows('article_titles'))[0].processed).toBe(false);
      expect((await rows('agent_runs'))[0]).toMatchObject({ status: 'failed', error: 'slug_conflict', llm_calls: 1, input_tokens: 5000, output_tokens: 9000 });
      expect(await rows('article_generation_logs')).toEqual([]);
      expect(await rows('articles')).toEqual([expect.objectContaining({ id: other.id, status: 'draft', content: other.content })]);
    });

    it('translate-article translates one language synchronously and stores it in the group', async () => {
      const group = id('7', 7);
      const master = id('d', 1);
      const body = `<p>${'Anodised aluminium tolerances explained in detail. '.repeat(30)}</p>`;
      await seed('articles', [{ id: master, title: 'Anodising Guide', slug: 'anodising-guide', content: body, excerpt: 'Ex', language: 'en', status: 'published', translation_id: group }]);
      p5.sources.route({ method: 'POST', match: 'https://indexnow.test/indexnow', respond: () => new Response('', { status: 200 }) });
      p5.textLlm.setScript((c) =>
        c.meta.prompt === TRANSLATE_PROMPT_ID
          ? okText(delimiterAnswer({ title: 'Eloxieren', slug: 'eloxieren', content: body.replace('Anodised', 'Eloxiert') }), { model: c.model, usage: { input_tokens: 100, output_tokens: 90, cost_usd: 0.0001 } })
          : okText(''),
      );
      const a = await call(content().translateArticle, 'translate-article', { method: 'POST', json: { article_id: master, target_languages: ['de'] } });
      expect(a.status).toBe(200);
      expect(a.body).toMatchObject({ success: true, translations: 1, queued: 0, indexing: { indexnow: true } });
      const de = (await rows('articles')).find((r) => r.language === 'de')!;
      expect(de).toMatchObject({ slug: 'eloxieren', translation_id: group, status: 'published' });
      expect(a.body.details.de.article_id).toBe(de.id);
      expect((await rows('agent_runs'))[0]).toMatchObject({ agent: 'content_daily.translate', status: 'succeeded', subject_id: master, llm_calls: 1 });
      expect(translationsSent()).toEqual([]);
    });

    it('generate-sitemap writes R2 and merges 501 monitored URLs (two upserts; a second run updates, adds nothing)', async () => {
      const articles = Array.from({ length: 501 }, (_, i) => ({
        id: id('c', i + 1),
        title: `Guide ${i}`,
        slug: `guide-${i}`,
        language: 'en',
        status: 'published',
        translation_id: id('9', i + 1),
        content: 'x',
        updated_at: '2026-11-01T00:00:00Z',
      }));
      for (let i = 0; i < articles.length; i += 50) await seed('articles', articles.slice(i, i + 50));
      const a = await call(content().generateSitemap, 'generate-sitemap?type=complete', { method: 'GET' });
      expect(a.status).toBe(200);
      expect(a.body).toMatchObject({ success: true, stats: { articles: 501, monitoredUrlsSynced: 501 } });
      expect(a.body.storage.uploaded[0]).toEqual({ filename: 'sitemap-complete.xml', success: true, publicUrl: `${SITE}/storage/v1/object/public/sitemaps/sitemap-complete.xml` });
      expect(a.body.sitemap).toBe(r2.text(SITEMAP_STORAGE_KEY));
      expect(await rows('gsc_monitored_urls')).toHaveLength(501);
      clock.t += 86_400_000;
      const again = await call(content().generateSitemap, 'generate-sitemap', { method: 'GET' });
      expect(again.body.stats.monitoredUrlsSynced).toBe(501);
      const monitored = await rows('gsc_monitored_urls');
      expect(monitored).toHaveLength(501);
      expect(new Set(monitored.map((r) => r.url)).size).toBe(501);
    });

    it('hn-collector opens the manual run through agent_run_begin and queues one hn-scan; the same minute queues nothing', async () => {
      const hn: FnHandler = suite.viaRouter
        ? (request, _rest, ctx) => handleFunctions(request, 'hn-collector', ctx)
        : createCollectorFunctions({ db: suite.db }).hnCollector;
      const a = await call(hn, 'hn-collector');
      expect(a.status).toBe(200);
      const runs = await rows('agent_runs');
      expect(runs).toHaveLength(1);
      expect(a.body).toEqual({ success: true, queued: 1, run_id: runs[0].id });
      expect(runs[0]).toMatchObject({ agent: 'growth.hn', trigger: 'dashboard', idempotency_key: 'growth.hn:manual:2026-12-06T10:07Z', status: 'running' });
      expect((scrapes.sent[0].body as unknown as P5ScrapeMessage).run_id).toBe(runs[0].id);
      const again = await call(hn, 'hn-collector');
      expect(again.body).toEqual({ success: true, queued: 0, run_id: runs[0].id });
      expect(scrapes.sent).toHaveLength(1);
    });

    it('reddit-collector counts only the leads the ignore-duplicates upsert inserted', async () => {
      await seed('lead_keywords', [{ keyword: 'quote', category: 'sourcing_intent', weight: 3, is_active: true }]);
      await seed('monitored_subreddits', [{ subreddit: 'engineering', tier: 1, is_active: true, source: 'reddit' }]);
      await seed('leads', [{ source: 'reddit', title: 'Known', source_url: 'https://reddit.com/r/engineering/comments/p1/x/', auto_score: 'medium', status: 'new' }]);
      const post = (pid: string, title: string) => ({ id: pid, title, selftext: '', author: `a_${pid}`, permalink: `/r/engineering/comments/${pid}/x/`, score: 1, num_comments: 0, created_utc: Math.floor(NOW / 1000) - 60, subreddit: 'engineering' });
      p5.sources.route({ method: 'GET', match: 'https://pullpush.test/reddit/search/submission', respond: () => Response.json({ data: [post('p1', 'Need a quote'), post('p2', 'Another quote')] }) });
      const reddit = createCollectorFunctions({ db: suite.db, p5: () => p5 }).redditCollector;
      const a = await call(reddit, 'reddit-collector?subreddit=engineering');
      expect(a).toEqual({ status: 200, body: { success: true, subredditsScanned: 1, totalNewLeads: 1, results: { engineering: { newPosts: 1 } } } });
      const leads = await rows('leads');
      expect(leads).toHaveLength(2);
      expect(leads.find((l) => l.source_url === 'https://reddit.com/r/engineering/comments/p1/x/')).toMatchObject({ title: 'Known' });
      expect((await rows('monitored_subreddits'))[0].last_scanned_at).not.toBeNull();
    });

    it('post-to-social-media records the hashtag call on one run (agent_run_begin, then the close with usage)', async () => {
      await seed('articles', [{ id: id('e', 1), title: 'Anodising Guide', slug: 'anodising-guide', content: '<p>x</p>', excerpt: 'A guide.', language: 'en', status: 'published' }]);
      p5.textLlm.setScript((c) => okText('cnc\nmachining', { model: c.model, usage: { input_tokens: 300, output_tokens: 20, cost_usd: 0.0004 } }));
      const social = createSocialFunction({ db: suite.db, p5: () => p5, fetch: (async () => Response.json({ id: 'fb_1' })) as typeof fetch, sleep: async () => {} });
      const env = fc().env;
      Object.assign(env, { FACEBOOK_PAGE_ID: '1234', FACEBOOK_ACCESS_TOKEN: ['fb', 'test', 'value'].join('-') });
      const a = await call(social, 'post-to-social-media', { method: 'POST', json: { article_id: id('e', 1), platforms: ['facebook'] } });
      expect(a).toMatchObject({ status: 200, body: { success: true, posted_to: ['Facebook'] } });
      const runs = await rows('agent_runs');
      expect(runs).toHaveLength(1);
      expect(runs[0]).toMatchObject({ agent: 'content_daily', trigger: 'dashboard', status: 'succeeded', subject_id: id('e', 1), llm_calls: 1, input_tokens: 300, output_tokens: 20 });
      expect((await rows('articles'))[0]).toMatchObject({ posted_to_facebook: true, facebook_post_id: 'fb_1' });
    });
  });
}
