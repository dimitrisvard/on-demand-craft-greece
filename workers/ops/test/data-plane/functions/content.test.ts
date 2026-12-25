// WP7-8a: fix-article-links, generate-daily-article, generate-sitemap and translate-article (PHASE7_SPEC.md §4.11
// rows 7, 9, 11, 32) with a staff session over the Phase 5 content fakes (P5MemoryDb, FakeTextLlm, scripted sources,
// fake R2 and queues): the contract bodies, the group and full link passes, the title choice (given title, queue job,
// rotation silo, none), the published article and its run, a taken English slug failing like any other generation
// failure (never answered as published), the sitemap written to R2 with the public URL in the
// answer, and the translate paths: synchronous languages, the Gemini overload answer, every language 3 at a time
// within the 240 s budget with the rest queued.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GENERATE_PROMPT_ID, SILO_ROTATION, todaysSilo } from '../../../src/content/generate-en';
import { TARGET_LANGS } from '../../../src/content/languages';
import { MATERIAL_URL_COUNT, SERVICE_SUB_URL_COUNT, STATIC_URL_COUNT } from '../../../src/content/sitemap-xml';
import { TRANSLATE_PROMPT_ID } from '../../../src/content/translate';
import { closeOpenTables, createContentFunctions, SITEMAP_STORAGE_KEY, SLUG_CONFLICT_MESSAGE, TRANSLATE_BUDGET_MS } from '../../../src/data-plane/functions/content';
import type { FnHandler } from '../../../src/data-plane/functions/registry';
import { failText, okText } from '../../../src/ports/p5-stub/index';
import type { TranslationMessageV1 } from '../../../src/queues/messages';
import { FakeR2Bucket } from '../../helpers/agent-env';
import { articleHtml, delimiterAnswer, modelJson } from '../../p5/content/fixtures';
import { contentHarness, INDEXNOW_TEST_KEY, uuid, type ContentHarness } from '../../p5/content/helpers';
import { answer, fnContext, fnRequest } from './harness-8a';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const NOW = Date.UTC(2026, 11, 6, 10, 0, 0);
const SITE = 'https://www.micronshub.eu';

interface H extends ContentHarness {
  r2: FakeR2Bucket;
  fns: ReturnType<typeof createContentFunctions>;
  call(handler: FnHandler, path: string, init?: RequestInit & { json?: unknown }): Promise<{ status: number; body: any }>;
}

function harness(o: { storage?: boolean } = {}): H {
  const base = contentHarness({ now: NOW });
  const r2 = new FakeR2Bucket();
  if (o.storage !== false) Object.assign(base.env, { STORAGE_FILES: r2 as unknown as R2Bucket });
  const fns = createContentFunctions({ db: () => base.db, p5: () => base.p5, sleep: async () => {} });
  const h: H = {
    ...base,
    r2,
    fns,
    async call(handler, path, init = {}) {
      const fc = fnContext({ who: 'staff', env: base.env, now: () => base.clock.now(), uuid: () => crypto.randomUUID() });
      const a = await answer(await handler(fnRequest(path, init), '', fc));
      return { status: a.status, body: a.body };
    },
  };
  return h;
}

// ----- fix-article-links -----

const G1 = uuid('1', 1);
const G2 = uuid('2', 2);

function seedLinks(h: H): void {
  h.db.seed('articles', [
    { id: uuid('a', 1), title: 'Aluminium', slug: 'aluminium-guide', language: 'en', status: 'published', translation_id: G1, content: '<p>See <a href="/en/blog/steel-guide">steel</a>.</p>' },
    { id: uuid('a', 2), title: 'Aluminium DE', slug: 'aluminium-leitfaden', language: 'de', status: 'published', translation_id: G1, content: '<p>Siehe <a href="/en/blog/steel-guide">Stahl</a>.</p><table><tr><td>x</td></tr>' },
    { id: uuid('a', 3), title: 'Steel', slug: 'steel-guide', language: 'en', status: 'published', translation_id: G2, content: '<p>Steel.</p>' },
    { id: uuid('a', 4), title: 'Stahl', slug: 'stahl-leitfaden', language: 'de', status: 'published', translation_id: G2, content: '<p>Stahl.</p>' },
    { id: uuid('a', 5), title: 'Steel FR', slug: 'guide-acier', language: 'fr', status: 'published', translation_id: G2, content: '<p>Voir <a href="/fr/blog/steel-guide">acier</a>.</p>' },
  ]);
}

describe('fix-article-links', () => {
  let h: H;
  beforeEach(() => {
    h = harness();
    seedLinks(h);
  });

  it('{translation_id}: every article of the group, links stored as references with computed addresses, open tables closed', async () => {
    const a = await h.call(h.fns.fixArticleLinks, 'fix-article-links', { method: 'POST', json: { translation_id: G1 } });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ success: true, articles_updated: 2, links_fixed: 2 });
    expect(typeof a.body.execution_time_ms).toBe('number');
    const de = h.db.rows('articles').find((r) => r.id === uuid('a', 2))!;
    // the English address of an article becomes a reference to its group and the German address of that group
    expect(de.content).toBe(`<p>Siehe <a href="/de/blog/stahl-leitfaden" data-link="article:${G2}">Stahl</a>.</p><table><tr><td>x</td></tr></tbody></table>`);
    const en = h.db.rows('articles').find((r) => r.id === uuid('a', 1))!;
    expect(en.content).toBe(`<p>See <a href="/en/blog/steel-guide" data-link="article:${G2}">steel</a>.</p>`);
    // internal links never open a new tab
    expect(`${de.content}${en.content}`).not.toContain('target=');
    // the previous bodies are kept, once per row and change set
    const revs = h.db.rows('article_revisions');
    expect(revs.map((r) => r.article_id).sort()).toEqual([uuid('a', 1), uuid('a', 2)]);
    expect(revs.find((r) => r.article_id === uuid('a', 1))!.old_value).toBe('<p>See <a href="/en/blog/steel-guide">steel</a>.</p>');
    // other groups untouched
    expect(h.db.rows('articles').find((r) => r.id === uuid('a', 5))!.content).toBe('<p>Voir <a href="/fr/blog/steel-guide">acier</a>.</p>');
    // a second press changes nothing
    const b = await h.call(h.fns.fixArticleLinks, 'fix-article-links', { method: 'POST', json: { translation_id: G1 } });
    expect(b.body).toMatchObject({ success: true, articles_updated: 0, links_fixed: 0 });
  });

  it('{fix_all: true}: the full pass of every language; a link to another language\'s slug resolves to the local article', async () => {
    const a = await h.call(h.fns.fixArticleLinks, 'fix-article-links', { method: 'POST', json: { fix_all: true } });
    expect(a.body).toMatchObject({ success: true, articles_updated: 3, links_fixed: 3 });
    expect(h.db.rows('articles').find((r) => r.id === uuid('a', 5))!.content).toBe(`<p>Voir <a href="/fr/blog/guide-acier" data-link="article:${G2}">acier</a>.</p>`);
    expect(h.db.rows('articles').find((r) => r.id === uuid('a', 1))!.content).toBe(`<p>See <a href="/en/blog/steel-guide" data-link="article:${G2}">steel</a>.</p>`);
    // rows without links are not written
    expect(h.db.rows('articles').find((r) => r.id === uuid('a', 3))!.content).toBe('<p>Steel.</p>');
  });

  it('neither field -> 400; a malformed translation_id -> 400; invalid JSON -> 400', async () => {
    expect(await h.call(h.fns.fixArticleLinks, 'fix-article-links', { method: 'POST', json: {} })).toEqual({ status: 400, body: { error: 'Provide translation_id or fix_all=true' } });
    expect(await h.call(h.fns.fixArticleLinks, 'fix-article-links', { method: 'POST', json: { translation_id: 'x' } })).toEqual({ status: 400, body: { error: 'translation_id must be a UUID' } });
    expect(await h.call(h.fns.fixArticleLinks, 'fix-article-links', { method: 'POST', body: '[1]' })).toEqual({ status: 400, body: { error: 'Invalid JSON body' } });
  });

  it('closeOpenTables closes each unclosed table once', () => {
    expect(closeOpenTables('<p>x</p>')).toBe('<p>x</p>');
    expect(closeOpenTables('<table><tr><td>a</td></tr></table>')).toBe('<table><tr><td>a</td></tr></table>');
    expect(closeOpenTables('<table><table>')).toBe('<table><table></tbody></table></tbody></table>');
  });
});

// ----- save-article -----

describe('save-article', () => {
  let h: H;
  const ID = uuid('a', 2);
  const save = (json: unknown) => h.call(h.fns.saveArticle, 'save-article', { method: 'POST', json });
  beforeEach(() => {
    h = harness();
    seedLinks(h);
    h.db.seed('outbound_link_pool', [
      { id: 'iso-2768', publisher: 'ISO', kind: 'standard', title: 'ISO 2768', url: 'https://www.iso.org/standard/1.html', url_by_lang: null, lang: 'en', supports: 'x', status: 'active', verified: 'iso_open_data', added_by: 'seed' },
    ]);
  });

  it('stores the body with references compiled for the row\'s language, keeps the previous body, answers what it stored', async () => {
    const a = await save({ id: ID, fields: { content: '<p>Siehe <a href="/en/blog/steel-guide" target="_blank">Stahl</a>.</p><table><tr><td>x</td></tr></table>', title: 'Neu', updated_at: 'ignored' } });
    expect(a.status).toBe(200);
    const want = `<p>Siehe <a href="/de/blog/stahl-leitfaden" data-link="article:${G2}">Stahl</a>.</p><table><tr><td>x</td></tr></table>`;
    expect(a.body).toMatchObject({ success: true, content: want, links_converted: 1, links_unresolved: 0, relinked: 0 });
    const row = h.db.rows('articles').find((r) => r.id === ID)!;
    expect(row.content).toBe(want);
    expect(row.title).toBe('Neu');
    expect(h.db.rows('article_revisions').map((r) => r.old_value)).toEqual(['<p>Siehe <a href="/en/blog/steel-guide">Stahl</a>.</p><table><tr><td>x</td></tr>']);
  });

  it('refuses a save that would drop a table, row or cell unless tables_edited is true', async () => {
    const a = await save({ id: ID, fields: { content: '<p>Siehe Stahl.</p>' } });
    expect(a.status).toBe(409);
    expect(a.body).toMatchObject({ code: 'tables_removed', removed: { table: 1, tr: 1, td: 1 } });
    expect(h.db.rows('articles').find((r) => r.id === ID)!.content).toContain('<table>');
    const b = await save({ id: ID, fields: { content: '<p>Siehe Stahl.</p>' }, tables_edited: true });
    expect(b.status).toBe(200);
    expect(h.db.rows('articles').find((r) => r.id === ID)!.content).toBe('<p>Siehe Stahl.</p>');
  });

  it('refuses hand-written external links and sources that break the rules; pool sources are compiled', async () => {
    const bad = await save({ id: ID, fields: { content: '<p>Intro.</p><p>Siehe <a href="https://example.com/x">hier</a>.</p><table><tr><td>x</td></tr></table>' } });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe('outbound_links');
    expect(bad.body.problems.map((p: { problem: string }) => p.problem)).toEqual(['hand_written_external']);
    const ok = await save({ id: ID, fields: { content: '<p>Intro.</p><p>Nach <a data-link="src:iso-2768">ISO 2768</a>.</p><table><tr><td>x</td></tr></table>' } });
    expect(ok.status).toBe(200);
    // SEO audit Phase 5.5: the compiled source anchor also carries publisher and title for the Sources list.
    expect(ok.body.content).toContain('<a href="https://www.iso.org/standard/1.html" rel="noopener" hreflang="en" data-link="src:iso-2768" data-src-publisher="ISO" data-src-title="ISO 2768">ISO 2768</a>');
  });

  it('a new slug recompiles the links of that language to the new address', async () => {
    const a = await save({ id: uuid('a', 4), fields: { slug: 'stahl-neu' } });
    expect(a.status).toBe(200);
    expect(a.body.relinked).toBe(1);
    expect(h.db.rows('articles').find((r) => r.id === ID)!.content).toContain(`href="/de/blog/stahl-neu" data-link="article:${G2}"`);
  });

  it('publishing a stored draft notes when; a later save, or a save that publishes nothing, does not', async () => {
    const id = uuid('a', 8);
    h.db.seed('articles', [{ id, title: 'Draft', slug: 'draft', language: 'en', status: 'draft', content: '<p>x</p>' }]);
    const at = () => h.db.rows('articles').find((r) => r.id === id)!.published_at ?? null;
    await save({ id, fields: { title: 'Draft 2', status: 'draft', published_at: '2020-01-01T00:00:00Z' } });
    expect(at()).toBeNull();
    await save({ id, fields: { status: 'published' } });
    const first = at();
    expect(String(first)).toMatch(/^2026-/);
    await h.db.update('articles', { published_at: '2026-01-01T00:00:00Z' }, { filters: [['id', 'eq', id]] });
    await save({ id, fields: { title: 'Again', status: 'published' } });
    expect(String(at())).toMatch(/^2026-01-01/);
  });

  it('400 for a bad id, fields or a non-string value; 404 for an unknown article', async () => {
    expect((await save({ id: 'x', fields: {} })).status).toBe(400);
    expect((await save({ id: ID, fields: [] })).status).toBe(400);
    expect((await save({ id: ID, fields: { title: 3 } })).status).toBe(400);
    expect((await save({ id: ID, fields: { nothing: 'x' } })).status).toBe(400);
    expect((await save({ id: uuid('f', 9), fields: { title: 'x' } })).status).toBe(404);
  });
});

// ----- generate-daily-article -----

const ARTICLE = articleHtml(2300, { seed: 3 });

function scriptGenerate(h: H, o: { fail?: boolean } = {}): void {
  h.p5.textLlm.setScript((call) => {
    if (call.meta.prompt !== GENERATE_PROMPT_ID) return failText('other', { status: 400 });
    if (o.fail) return failText('server', { status: 529, message: 'overloaded' });
    return okText(modelJson(ARTICLE), { model: call.model, usage: { input_tokens: 5000, output_tokens: 9000, cost_usd: 0.15 } });
  });
}

describe('generate-daily-article', () => {
  let h: H;
  beforeEach(() => {
    h = harness();
  });

  it('no unprocessed title -> 200 {message: "No unprocessed titles found", scheduled_silo, rotation_silo}', async () => {
    const a = await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: {} });
    expect(a).toEqual({ status: 200, body: { message: 'No unprocessed titles found', scheduled_silo: todaysSilo('2026-12-06'), rotation_silo: SILO_ROTATION[0] } });
    expect(h.db.rows('agent_runs')).toEqual([]);
  });

  it('monthly AI cost cap reached: 409 with the reason, no model call, the title stays unprocessed', async () => {
    h.setFlag({ value: { max_cost_cents_per_month: 0 } });
    scriptGenerate(h);
    h.db.seed('article_titles', [{ id: uuid('b', 1), title: 'Die casting tolerances', silo_category: SILO_ROTATION[1], processed: false, created_at: '2026-01-01T00:00:00Z' }]);
    const a = await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: {} });
    expect(a).toEqual({ status: 409, body: { error: expect.stringContaining('monthly AI cost cap'), code: 'monthly_cap' } });
    expect(h.p5.textLlm.calls).toEqual([]);
    expect(h.db.rows('article_titles')[0].processed).toBe(false);
  });

  it('{} with titles: the rotation silo first; publishes the article, logs, marks the title, closes the run with usage', async () => {
    scriptGenerate(h);
    h.db.seed('article_titles', [
      { id: uuid('b', 1), title: 'Die casting tolerances', silo_category: SILO_ROTATION[1], processed: false, created_at: '2026-01-01T00:00:00Z' },
      { id: uuid('b', 2), title: 'Five axis strategies', silo_category: SILO_ROTATION[0], processed: false, created_at: '2026-02-01T00:00:00Z' },
    ]);
    h.seo.setJson('seo:v1:list:en', ['stale']);
    const a = await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: {} });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ success: true, title: 'Five axis strategies', slug: 'five-axis-strategies', status: 'published', silo_category: SILO_ROTATION[0], model: 'claude-sonnet-5' });
    const article = h.db.rows('articles').find((r) => r.id === a.body.article_id)!;
    expect(article).toMatchObject({ title: 'Five axis strategies', language: 'en', status: 'published', translation_id: a.body.translation_id });
    expect(a.body.master_article_id).toBe(a.body.article_id);
    expect(h.db.rows('article_titles').find((t) => t.id === uuid('b', 2))!.processed).toBe(true);
    expect(h.db.rows('article_titles').find((t) => t.id === uuid('b', 1))!.processed).toBe(false);
    expect(h.db.rows('article_generation_logs')[0].summary_data).toMatchObject({ title: 'Five axis strategies', master_article_id: a.body.article_id, status: 'published' });
    const run = h.db.rows('agent_runs')[0];
    expect(run).toMatchObject({ agent: 'content_daily', trigger: 'dashboard', status: 'succeeded', llm_calls: 1, input_tokens: 5000, output_tokens: 9000 });
    expect(String(run.idempotency_key)).toMatch(/^content_daily:manual:/);
    const call = h.p5.textLlm.calls[0];
    expect(call).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5', maxTokens: 16384 });
    expect(call.meta).toMatchObject({ agent: 'content_daily', run_id: run.id, step: 'generate-en', prompt: GENERATE_PROMPT_ID });
    expect(h.seo.store.has('seo:v1:list:en')).toBe(false);
  });

  it('a pending queue job is claimed first and completed', async () => {
    scriptGenerate(h);
    h.db.seed('article_titles', [
      { id: uuid('b', 1), title: 'Queued title', silo_category: SILO_ROTATION[3], processed: false, created_at: '2026-01-01T00:00:00Z' },
      { id: uuid('b', 2), title: 'Rotation title', silo_category: SILO_ROTATION[0], processed: false, created_at: '2026-02-01T00:00:00Z' },
    ]);
    const queueId = await h.db.rpc<string>('enqueue_next_article', {});
    const a = await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: {} });
    expect(a.body).toMatchObject({ success: true, title: 'Queued title' });
    expect(h.db.rows('article_generation_queue').find((q) => q.id === queueId)).toMatchObject({ status: 'completed' });
  });

  it('{title_id}: unknown -> 404, processed -> 409, malformed -> 400', async () => {
    h.db.seed('article_titles', [{ id: uuid('b', 3), title: 'Done', silo_category: null, processed: true }]);
    expect(await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: { title_id: uuid('b', 9) } })).toEqual({ status: 404, body: { error: 'Title not found' } });
    expect(await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: { title_id: uuid('b', 3) } })).toEqual({ status: 409, body: { error: 'Title already processed' } });
    expect(await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: { title_id: 'abc' } })).toEqual({ status: 400, body: { error: 'title_id must be a UUID' } });
  });

  it('a failed model call -> 502 {error}; the queue job is marked failed, the title stays unprocessed, the run fails', async () => {
    scriptGenerate(h, { fail: true });
    h.db.seed('article_titles', [{ id: uuid('b', 1), title: 'Queued title', silo_category: null, processed: false, created_at: '2026-01-01T00:00:00Z' }]);
    const queueId = await h.db.rpc<string>('enqueue_next_article', {});
    const a = await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: {} });
    expect(a).toEqual({ status: 502, body: { error: 'Article generation failed (llm_server)' } });
    expect(h.db.rows('article_generation_queue').find((q) => q.id === queueId)).toMatchObject({ status: 'failed' });
    expect(h.db.rows('article_titles')[0].processed).toBe(false);
    expect(h.db.rows('agent_runs')[0]).toMatchObject({ status: 'failed', error: 'llm_server' });
    expect(h.db.rows('articles')).toEqual([]);
  });

  it('an English slug that another article has -> 502 slug_conflict before any model call; job failed, title unprocessed, nothing logged', async () => {
    scriptGenerate(h);
    const other = { id: uuid('a', 1), title: 'Five-Axis Strategies!', slug: 'five-axis-strategies', language: 'en', status: 'draft', translation_id: uuid('1', 1), content: '<p>Hand written.</p>' };
    h.db.seed('articles', [other]);
    h.db.seed('article_titles', [{ id: uuid('b', 1), title: 'Five axis strategies', silo_category: null, processed: false, created_at: '2026-01-01T00:00:00Z' }]);
    const queueId = await h.db.rpc<string>('enqueue_next_article', {});
    const a = await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: {} });
    expect(a).toEqual({ status: 502, body: { error: SLUG_CONFLICT_MESSAGE } });
    expect(h.p5.textLlm.calls).toEqual([]);
    expect(h.db.rows('article_generation_queue').find((q) => q.id === queueId)).toMatchObject({ status: 'failed', error_message: SLUG_CONFLICT_MESSAGE });
    expect(h.db.rows('article_titles')[0].processed).toBe(false);
    expect(h.db.rows('agent_runs')).toHaveLength(1);
    expect(h.db.rows('agent_runs')[0]).toMatchObject({ status: 'failed', error: 'slug_conflict', llm_calls: 0 });
    expect(h.db.rows('article_generation_logs')).toEqual([]);
    expect(h.db.rows('articles')).toEqual([expect.objectContaining(other)]);
  });

  it('a slug taken while the model runs (23505 on insert) -> the same 502; the other article is never answered as published', async () => {
    const other = { id: uuid('a', 2), title: 'Five axis strategies', slug: 'five-axis-strategies', language: 'en', status: 'draft', translation_id: uuid('1', 2), content: '<p>Hand written.</p>' };
    h.p5.textLlm.setScript((call) => {
      h.db.seed('articles', [other]); // written by someone else between the slug check and the insert
      return okText(modelJson(ARTICLE), { model: call.model, usage: { input_tokens: 5000, output_tokens: 9000, cost_usd: 0.15 } });
    });
    h.db.seed('article_titles', [{ id: uuid('b', 1), title: 'Five axis strategies', silo_category: null, processed: false, created_at: '2026-01-01T00:00:00Z' }]);
    const queueId = await h.db.rpc<string>('enqueue_next_article', {});
    const a = await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: {} });
    expect(a).toEqual({ status: 502, body: { error: SLUG_CONFLICT_MESSAGE } });
    expect(h.p5.textLlm.calls).toHaveLength(1);
    expect(h.db.rows('article_generation_queue').find((q) => q.id === queueId)).toMatchObject({ status: 'failed' });
    expect(h.db.rows('article_titles')[0].processed).toBe(false);
    expect(h.db.rows('agent_runs')[0]).toMatchObject({ status: 'failed', error: 'slug_conflict', llm_calls: 1, input_tokens: 5000, output_tokens: 9000 });
    expect(h.db.rows('article_generation_logs')).toEqual([]);
    expect(h.db.rows('articles')).toEqual([expect.objectContaining(other)]);
  });

  it('an article under 2,000 words is never published -> 502 with the length message', async () => {
    h.p5.textLlm.setScript(() => okText(modelJson(articleHtml(500))));
    h.db.seed('article_titles', [{ id: uuid('b', 1), title: 'Short', silo_category: null, processed: false }]);
    const a = await h.call(h.fns.generateDailyArticle, 'generate-daily-article', { method: 'POST', json: { title_id: uuid('b', 1) } });
    expect(a.status).toBe(502);
    expect(a.body.error).toMatch(/^Article too short: \d+ words/);
    expect(h.db.rows('articles')).toEqual([]);
  });
});

// ----- generate-sitemap -----

describe('generate-sitemap', () => {
  it('writes sitemap-complete.xml to R2 and answers the public URL; upserts the monitored URLs', async () => {
    const h = harness();
    h.db.seed('articles', [
      { id: uuid('c', 1), title: 'A', slug: 'a-guide', language: 'en', status: 'published', translation_id: G1, content: 'x', updated_at: '2026-11-01T00:00:00Z' },
      { id: uuid('c', 2), title: 'A de', slug: 'a-leitfaden', language: 'de', status: 'published', translation_id: G1, content: 'x', updated_at: '2026-11-02T00:00:00Z' },
      { id: uuid('c', 3), title: 'Draft', slug: 'draft', language: 'en', status: 'draft', translation_id: G2, content: 'x' },
    ]);
    const a = await h.call(h.fns.generateSitemap, 'generate-sitemap?type=complete', { method: 'GET' });
    const publicUrl = `${SITE}/storage/v1/object/public/sitemaps/sitemap-complete.xml`;
    expect(SITEMAP_STORAGE_KEY).toBe('sitemaps/sitemap-complete.xml');
    const xml = h.r2.text(SITEMAP_STORAGE_KEY)!;
    expect(a.status).toBe(200);
    // the answer carries the XML itself (the dashboard's Download and Copy buttons read `sitemap`), equal to the stored one
    expect(a.body).toEqual({
      success: true,
      message: 'Sitemap generated and saved successfully',
      stats: { type: 'complete', urls: STATIC_URL_COUNT + MATERIAL_URL_COUNT + SERVICE_SUB_URL_COUNT + 5 * 2 + 2 /* + 5 blog category pages for each of the 2 languages with articles */, languages: 14, articles: 2, monitoredUrlsSynced: 2 },
      storage: { uploaded: [{ filename: 'sitemap-complete.xml', success: true, publicUrl }], publicUrls: { sitemap: publicUrl } },
      sitemap: xml,
    });
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain(`${SITE}/de/blog/a-leitfaden`);
    expect(xml).not.toContain('/draft');
    const stored = h.r2.objects.get(SITEMAP_STORAGE_KEY)!;
    expect(stored.httpMetadata).toEqual({ contentType: 'application/xml', cacheControl: 'max-age=3600' });
    expect(stored.customMetadata).toEqual({ owner: 'service' });
    expect(h.db.rows('gsc_monitored_urls').map((r) => r.url).sort()).toEqual([`${SITE}/de/blog/a-leitfaden`, `${SITE}/en/blog/a-guide`]);
  });

  it('without the storage binding the answer says so (success false) and nothing is written', async () => {
    const h = harness({ storage: false });
    const a = await h.call(h.fns.generateSitemap, 'generate-sitemap', { method: 'GET' });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ success: false, error: 'Storage is not configured', storage: { uploaded: [{ filename: 'sitemap-complete.xml', success: false, publicUrl: null }] } });
    // the XML is still answered, so it can be downloaded or copied from the dialog
    expect(a.body.sitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(h.r2.objects.size).toBe(0);
  });
});

// ----- translate-article -----

const MASTER = uuid('d', 1);
const GROUP = uuid('7', 7);
const CONTENT = `<p>${'Anodised aluminium tolerances explained in detail. '.repeat(30)}</p>`;

function seedMaster(h: H, o: { status?: string } = {}): void {
  h.db.seed('articles', [
    { id: MASTER, title: 'Anodising Guide', slug: 'anodising-guide', content: CONTENT, excerpt: 'Ex', meta_title: 'Anodising | Microns Hub', meta_description: 'Md', language: 'en', status: o.status ?? 'published', translation_id: GROUP, featured_image: 'https://img.example/x.png', featured_image_alt: 'x' },
  ]);
  h.p5.sources.route({ method: 'POST', match: 'https://indexnow.test/indexnow', respond: () => new Response('', { status: 200 }) });
}

function translationScript(h: H, o: { advanceMs?: number; overloaded?: boolean; track?: { inflight: number; max: number } } = {}): void {
  let openGate = (): void => {};
  const gate = new Promise<void>((resolve) => { openGate = resolve; });
  h.p5.textLlm.setScript(async (call) => {
    if (call.meta.prompt !== TRANSLATE_PROMPT_ID) return failText('other', { status: 400 });
    if (o.overloaded) return failText('server', { status: 503 });
    // the clock moves when a call starts, so every call started before the first answer sees the elapsed time
    if (o.advanceMs) h.clock.advance(o.advanceMs);
    if (o.track) {
      o.track.inflight++;
      o.track.max = Math.max(o.track.max, o.track.inflight);
      // No call answers before three have started: on a slow machine the first one could otherwise finish while
      // the clock still showed 200 s, and a fourth language would rightly start within the budget.
      if (o.track.inflight >= 3) openGate();
      await gate;
      await new Promise((resolve) => setTimeout(resolve, 1));
      o.track.inflight--;
    }
    const lang = /into ([A-Za-z]+)\./.exec(call.input)![1];
    return okText(delimiterAnswer({ title: `${lang} Eloxieren`, slug: `${lang}-eloxieren`, content: CONTENT.replace('Anodised', 'Eloxiert') }), { model: call.model, usage: { input_tokens: 100, output_tokens: 90, cost_usd: 0.0001 } });
  });
}

describe('translate-article', () => {
  it('monthly AI cost cap reached: 409 with the reason, no model call, no run', async () => {
    const h = harness();
    h.setFlag({ value: { max_cost_cents_per_month: 0 } });
    seedMaster(h);
    translationScript(h);
    const a = await h.call(h.fns.translateArticle, 'translate-article', { method: 'POST', json: { article_id: MASTER, target_languages: ['de'] } });
    expect(a).toEqual({ status: 409, body: { error: expect.stringContaining('monthly AI cost cap'), code: 'monthly_cap' } });
    expect(h.p5.textLlm.calls).toEqual([]);
    expect(h.db.rows('agent_runs', ['agent', 'eq', 'content_daily.translate'])).toEqual([]);
  });

  it('{article_id, target_languages: [de]}: synchronous translation -> {success, details, gemini_overloaded}', async () => {
    const h = harness();
    seedMaster(h);
    translationScript(h);
    const a = await h.call(h.fns.translateArticle, 'translate-article', { method: 'POST', json: { article_id: MASTER, target_languages: ['de'] } });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ success: true, translations: 1, total_languages: 1, queued: 0, gemini_overloaded: false, indexing: { indexnow: true } });
    expect(a.body.details.de).toMatchObject({ success: true, title: 'German Eloxieren' });
    const de = h.db.rows('articles').find((r) => r.language === 'de')!;
    expect(de).toMatchObject({ slug: 'german-eloxieren', translation_id: GROUP, status: 'published', featured_image: 'https://img.example/x.png' });
    expect(a.body.details.de.article_id).toBe(de.id);
    const run = h.db.rows('agent_runs')[0];
    expect(run).toMatchObject({ agent: 'content_daily.translate', trigger: 'dashboard', status: 'succeeded', subject_id: MASTER, llm_calls: 1 });
    expect(JSON.parse(h.p5.sources.requests[0].body!)).toEqual({ host: 'www.micronshub.eu', key: INDEXNOW_TEST_KEY, keyLocation: `${SITE}/indexnow_key.txt`, urlList: [`${SITE}/en/blog/anodising-guide`, `${SITE}/de/blog/german-eloxieren`] });
    expect(h.translations.sent).toEqual([]);
  });

  it('every Gemini model overloaded -> 502 with error GEMINI_OVERLOADED in details and gemini_overloaded true', async () => {
    const h = harness();
    seedMaster(h);
    translationScript(h, { overloaded: true });
    const a = await h.call(h.fns.translateArticle, 'translate-article', { method: 'POST', json: { article_id: MASTER, target_languages: ['de'] } });
    expect(a.status).toBe(502);
    expect(a.body).toMatchObject({ success: false, gemini_overloaded: true, error: 'GEMINI_OVERLOADED', details: { de: { success: false, error: 'GEMINI_OVERLOADED', retry_later: true } } });
    expect(h.db.rows('articles').filter((r) => r.language === 'de')).toEqual([]);
    expect(h.db.rows('agent_runs')[0]).toMatchObject({ status: 'failed', error: 'gemini_overloaded' });
  });

  it('an existing language is answered as done without a model call', async () => {
    const h = harness();
    seedMaster(h);
    h.db.seed('articles', [{ id: uuid('d', 2), title: 'DE', slug: 'de-slug', content: 'x', language: 'de', status: 'published', translation_id: GROUP }]);
    translationScript(h);
    const a = await h.call(h.fns.translateArticle, 'translate-article', { method: 'POST', json: { article_id: MASTER, target_languages: ['de'] } });
    expect(a).toMatchObject({ status: 200, body: { success: true, translations: 1, details: { de: { success: true, skipped: true, article_id: uuid('d', 2) } }, indexing: { indexnow: true } } });
    expect(h.p5.textLlm.calls).toEqual([]);
    expect(h.db.rows('agent_runs')).toEqual([]);
    // IndexNow still gets the English URL and the existing language, as live
    expect(JSON.parse(h.p5.sources.requests[0].body!).urlList).toEqual([`${SITE}/en/blog/anodising-guide`, `${SITE}/de/blog/de-slug`]);
  });

  it('{article_id} alone with every language already present: no model call, IndexNow gets every URL -> indexnow true', async () => {
    const h = harness();
    seedMaster(h);
    h.db.seed(
      'articles',
      TARGET_LANGS.map((lang, i) => ({ id: uuid('f', i + 1), title: `T ${lang}`, slug: `${lang}-slug`, content: 'x', language: lang, status: 'published', translation_id: GROUP })),
    );
    translationScript(h);
    const a = await h.call(h.fns.translateArticle, 'translate-article', { method: 'POST', json: { article_id: MASTER } });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ success: true, translations: 13, total_languages: 13, queued: 0, indexing: { indexnow: true } });
    expect(h.p5.textLlm.calls).toEqual([]);
    expect(h.translations.sent).toEqual([]);
    const sent = JSON.parse(h.p5.sources.requests[0].body!);
    expect(sent.urlList[0]).toBe(`${SITE}/en/blog/anodising-guide`);
    expect(sent.urlList).toHaveLength(14);
    expect(sent.urlList).toContain(`${SITE}/de/blog/de-slug`);
    expect(sent.urlList).toContain(`${SITE}/nb/blogg/nb-slug`);
    expect(sent.urlList).toContain(`${SITE}/fi/blogi/fi-slug`);
  });

  it('without INDEXNOW_KEY nothing is submitted and indexnow is false', async () => {
    const h = harness();
    seedMaster(h);
    Object.assign(h.env, { INDEXNOW_KEY: undefined });
    translationScript(h);
    const a = await h.call(h.fns.translateArticle, 'translate-article', { method: 'POST', json: { article_id: MASTER, target_languages: ['de'] } });
    expect(a.body).toMatchObject({ success: true, indexing: { indexnow: false } });
    expect(h.p5.sources.requests).toEqual([]);
  });

  it('{article_id} alone: missing languages 3 at a time; after the 240 s budget the rest is queued (origin manual)', async () => {
    const h = harness();
    seedMaster(h, { status: 'draft' });
    h.db.seed('articles', [{ id: uuid('d', 3), title: 'NB', slug: 'nb-slug', content: 'x', language: 'nb', status: 'published', translation_id: GROUP }]);
    const track = { inflight: 0, max: 0 };
    translationScript(h, { advanceMs: 100_000, track });
    const a = await h.call(h.fns.translateArticle, 'translate-article', { method: 'POST', json: { article_id: MASTER } });
    expect(a.status).toBe(200);
    expect(track.max).toBe(3);
    expect(h.p5.textLlm.calls).toHaveLength(3);
    expect(300_000).toBeGreaterThanOrEqual(TRANSLATE_BUDGET_MS);
    expect(a.body).toMatchObject({ success: true, translations: 4, total_languages: 13, queued: 9, indexing: { indexnow: true }, gemini_overloaded: false });
    const done = TARGET_LANGS.filter((l) => a.body.details[l]?.success === true);
    expect(done).toEqual(['de', 'fr', 'es', 'nb']);
    const sent = h.translations.sent.map((s) => s.body as TranslationMessageV1);
    const run = h.db.rows('agent_runs')[0];
    expect(sent.map((m) => m.language)).toEqual(TARGET_LANGS.filter((l) => !['de', 'fr', 'es', 'nb'].includes(l)));
    for (const m of sent) {
      expect(m).toEqual({ v: 1, translation_id: GROUP, en_article_id: MASTER, language: m.language, origin: 'manual', for_date: '2026-12-06', parent_run_id: run.id });
      expect(a.body.details[m.language]).toMatchObject({ success: false, queued: true });
    }
    expect(run).toMatchObject({ agent: 'content_daily.translate', status: 'succeeded', llm_calls: 3 });
    // the master is published, as the deployed function did when every language was asked for
    const master = h.db.rows('articles').find((r) => r.id === MASTER)!;
    expect(master.status).toBe('published');
    expect(String(master.published_at)).toMatch(/^2026-12-06/);
  });

  it('validation: no article_id -> 400; unknown article -> 404; no supported language -> 400', async () => {
    const h = harness();
    seedMaster(h);
    expect(await h.call(h.fns.translateArticle, 'translate-article', { method: 'POST', json: {} })).toEqual({ status: 400, body: { error: 'article_id required' } });
    expect(await h.call(h.fns.translateArticle, 'translate-article', { method: 'POST', json: { article_id: uuid('d', 9) } })).toEqual({ status: 404, body: { error: 'English article not found' } });
    expect(await h.call(h.fns.translateArticle, 'translate-article', { method: 'POST', json: { article_id: MASTER, target_languages: ['xx'] } })).toEqual({
      status: 400,
      body: { error: 'target_languages names no supported language' },
    });
  });
});
