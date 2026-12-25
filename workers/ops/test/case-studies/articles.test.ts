// A case study among all other articles (roadmap WP 7.4 with 2.3, 3.1, 7.1, 7.2, 7.3 and 7.5): nothing that works on
// articles in general uses it, a withdrawn one leaves every place at once and never comes back, and a customer gets one
// question a day.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isStudy, studyGroups } from '../../src/case-studies/articles';
import { proposeStudies, queueStudies } from '../../src/case-studies/index';
import { sweepOffline } from '../../src/case-studies/offline';
import { prepareGeneration } from '../../src/content/generate-en';
import { createDraft } from '../../src/drafts/index';
import type { OpsEnv } from '../../src/env';
import { takeUp } from '../../src/orders/index';
import { sendOrderMail } from '../../src/orders/sender';
import { translationsConsumer } from '../../src/queues/translations';
import { articleEditSender } from '../../src/search-console/article-edit';
import { planProposals } from '../../src/search-console/proposals';
import { articleKey } from '../../src/site-index/pages';
import { TABLE } from '../../src/site-index/sync';
import { makeSiteVectors } from '../../src/site-index/vectors';
import { candidates } from '../../src/social-drafts/pick';
import { existingTitles } from '../../src/topics/existing';
import { ownVocabulary } from '../../src/topics/inputs';
import { runMergeList } from '../../src/topics/merge';
import { FakeKV } from '../helpers/agent-env';
import { batch, ctx, message } from '../replies/helpers';
import { call, caseWorld, DAY, drafts, drain, flagOn, linkOf, ORDER, photo, PICTURE, press, RFQ, settings, visit, type CaseWorld } from './helpers';

const TITLE = 'Turned aluminium parts for Zorbatec';
let w: CaseWorld;
let url: string;
let page: Record<string, unknown>;
const article = () => w.sqlite.rows("SELECT * FROM articles WHERE slug LIKE 'case-study%' ORDER BY rowid")[0] as Record<string, unknown>;

/** A published study whose title names the customer, beside one normal article. */
beforeEach(async () => {
  w = await caseWorld();
  await w.db.insert('articles', { title: 'Milling aluminium housings', slug: 'milling-aluminium-housings', content: '<p>Walls bend.</p>', language: 'en', status: 'published', translation_id: '9b000000-0000-4000-8000-000000000001' });
  await proposeStudies(w.env, w.ports, w.clock.now());
  await press(w, 'ok', drain);
  url = linkOf(w);
  await visit(w, url, { do: 'yes', rights: '1', name: '1', photo: [photo(PICTURE), photo(PICTURE)] });
  await queueStudies(w.env, w.ports, w.clock.now());
  await drain(w);
  await press(w, 'ok', drain);
  // The owner may name the customer in the text (allow_name).
  w.sqlite.exec(`UPDATE articles SET title = '${TITLE}', content = '<p>Parts for Zorbatec.</p>' WHERE slug <> 'milling-aluminium-housings'`);
  page = article();
});
afterEach(() => w.sqlite.close());

const withdraw = async () => (await visit(w, url, { do: 'withdraw' })).status;
const statusOf = () => article().status;

describe('no job for articles uses a study: the consent covers the page on the website only', () => {
  it('is published like every article, with its date', async () => {
    expect(page).toMatchObject({ title: TITLE, status: 'published' });
    expect(page.published_at).toBeTruthy();
    expect([...(await studyGroups(w.db))]).toEqual([page.translation_id]);
    expect([await isStudy(w.db, page.translation_id as string), await isStudy(w.db, '9b000000-0000-4000-8000-000000000001'), await isStudy(w.db, null)]).toEqual([true, false, false]);
  });

  it('social posts: neither the daily draft nor the button of the dashboard', async () => {
    expect((await candidates(w.db)).map((c) => c.slug)).toEqual(['milling-aluminium-housings']);
    const res = await call(w, 'POST', '/functions/v1/post-to-social-media', { article_id: page.id }, 'staff');
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'case_study' });
  });

  it('topics: neither title nor name reaches the model', async () => {
    const titles = await existingTitles(w.db);
    expect(titles).toContain('Milling aluminium housings');
    expect(titles.join(' ')).not.toMatch(/zorbatec/i);
    const words = [...(await ownVocabulary(w.db, titles, ['en']))].join(' ');
    expect(words).toMatch(/housing/);
    expect(words).not.toMatch(/zorbatec/i);
  });

  it('a generated article is not offered a link to it', async () => {
    const { prompt } = await prepareGeneration(w.db, 'Aluminium milling: turned parts and housings', null);
    expect(prompt).toContain('Milling aluminium housings');
    expect(prompt).not.toContain('Zorbatec');
  });

  it('merge plans leave it out', async () => {
    w.sqlite.exec("UPDATE articles SET created_at = '2020-01-01T00:00:00+00:00'");
    const group = '9b000000-0000-4000-8000-000000000002';
    await w.db.insert('articles', { title: TITLE, slug: 'twin', content: 'x', language: 'en', status: 'published', translation_id: group, created_at: '2020-01-01T00:00:00+00:00' });
    (w.env.FLAGS as unknown as FakeKV).setJson('agent.content_daily', { enabled: true, mode: 'auto', value: { steps: ['generate', 'translate'], topics: true } });
    await w.db.insert('gsc_query_stats', { period_start: '2026-11-20', period_end: '2026-12-17', query: 'q', page: '/en/blog/milling-aluminium-housings', language: 'en', clicks: 0, impressions: 5, position: 9 });
    const run = await w.db.insert<{ id: string }>('agent_runs', { agent: 'content_daily.merge', trigger: 'cron', idempotency_key: 'm', status: 'running' }, { returning: 'id' });
    expect(await runMergeList(w.env, w.ports, { run_id: run[0].id, month: '2027-01' })).toEqual({ articles: 2, pairs: 0 });
    // The same twins without the study: one pair.
    w.sqlite.exec('UPDATE case_studies SET translation_id = NULL');
    expect(await runMergeList(w.env, w.ports, { run_id: run[0].id, month: '2027-01' })).toMatchObject({ articles: 3, pairs: 1 });
  });

  it('search figures: no proposal, and an approved change is refused', async () => {
    const { near, jobs } = await planProposals(w.db, [{ page: `/en/blog/${page.slug}`, impressions: 500, clicks: 1, position: 12 } as never], { max: 3, min_impressions: 10, now: w.clock.now() });
    expect([near[0].outcome, jobs]).toEqual(['case_study', []]);
    const draft = { id: 'd', body: 'Turned aluminium parts: how they are made well', meta: { kind: 'title', article_id: page.id, before: page.meta_title } };
    expect(await articleEditSender.send({ env: w.env, ports: w.ports, draft, idempotency_key: 'k' } as never)).toEqual({ ok: false, code: 'case_study', retryable: false });
    expect(article()).toEqual(page);
  });
});

describe('a withdrawal', () => {
  const vectors = () => makeSiteVectors(w.env as unknown as OpsEnv);
  const index = async () => {
    const id = articleKey(page);
    await vectors().upsert([{ id: 'v1', values: Array.from({ length: 1024 }, () => 0.1), metadata: { lang: 'en', page: id, kind: 'article', url: `/en/blog/${page.slug}`, title: TITLE, heading: '', text: 'x' } }]);
    await w.db.insert(TABLE, { id, kind: 'article', language: 'en', url: `/en/blog/${page.slug}`, sections: ['v1'], pending: [], indexed_at: w.clock.now().toISOString() }, { onConflict: ['id'], ignoreDuplicates: false });
  };
  const known = () => w.sqlite.rows(`SELECT sections, pending FROM ${TABLE}`);
  beforeEach(async () => {
    Object.assign(w.env, { AGENT_STUBS: 'embed,vector' });
    await index();
    expect(await vectors().count()).toBe(1);
  });

  it('takes the page out of the search index of the assistant and closes drafts about it', async () => {
    await createDraft(w.env as unknown as OpsEnv, w.ports, { channel: 'article_edit', source: 'gsc_weekly', dedupe_key: 'x', title: 'Change', body: 'Text', subject_type: 'article', subject_id: page.id as string, meta: {} } as never);
    expect(await withdraw()).toBe(200);
    expect(statusOf()).toBe('draft');
    expect(await vectors().count()).toBe(0);
    expect(known()).toEqual([{ sections: '[]', pending: '[]' }]);
    expect(drafts(w, 'article_edit')).toMatchObject([{ status: 'expired' }]);
  });

  it('an entry that arrived later goes with the next sweep; nothing left, nothing done', async () => {
    expect(await withdraw()).toBe(200);
    await index();
    expect(await sweepOffline(w.env, w.ports, w.clock.now())).toBe(1);
    expect(await vectors().count()).toBe(0);
    expect(await sweepOffline(w.env, w.ports, w.clock.now())).toBe(0);
  });

  it('is for ever: neither the editor, a direct write, a translation request nor a late message brings it back', async () => {
    expect(await withdraw()).toBe(200);
    const saved = await call(w, 'POST', '/functions/v1/save-article', { id: page.id, fields: { status: 'published' } }, 'staff');
    expect([saved.status, (await saved.json() as { code: string }).code]).toEqual([409, 'case_study_withdrawn']);
    const asked = await call(w, 'POST', '/functions/v1/translate-article', { article_id: page.id }, 'staff');
    expect([asked.status, (await asked.json() as { code: string }).code]).toEqual([409, 'case_study_withdrawn']);
    await w.db.update('articles', { status: 'published', title: 'New title' }, { filters: [['id', 'eq', page.id as string]] });
    expect(w.sqlite.rows(`SELECT status, title FROM articles WHERE id = '${page.id}'`)).toEqual([{ status: 'draft', title: 'New title' }]);
    (w.env.FLAGS as unknown as FakeKV).setJson('agent.content_daily', { enabled: true, mode: 'auto', value: { steps: ['generate', 'translate'] } });
    const late = message(((w.translations.sent as Array<{ body: { language: string } }>).find((m) => m.body.language === 'de')!.body) as never);
    await translationsConsumer(batch('translations', [late]) as never, w.env as never, ctx, { ports: w.ports } as never);
    expect(w.sqlite.rows("SELECT id FROM articles WHERE language = 'de'")).toEqual([]);
    expect(JSON.stringify(w.sqlite.rows("SELECT output FROM agent_runs WHERE agent = 'content_daily.translate'"))).toContain('case_study_withdrawn');
  });

  it('other articles are published as before', async () => {
    expect(await withdraw()).toBe(200);
    await w.db.insert('articles', { title: 'A', slug: 'a-draft', content: 'x', language: 'en', status: 'draft', translation_id: null });
    await w.db.update('articles', { status: 'published' }, { filters: [['slug', 'eq', 'a-draft']] });
    expect(w.sqlite.rows("SELECT status FROM articles WHERE slug = 'a-draft'")).toEqual([{ status: 'published' }]);
  });
});

describe('one question a day', () => {
  const ended = (hoursAgo: number) => w.db.insert('quote_workflows', { rfq_id: RFQ, quote_version: 1, workflow_instance_id: `quote-${RFQ}-v1`, status: 'expired', last_event_at: new Date(w.clock.now().getTime() - hoursAgo * 3_600_000).toISOString() });
  it('no rating is asked for within a day of the end of a quote, when the question about the reason goes out', async () => {
    flagOn(w);
    w.clock.advance(2 * DAY);
    await ended(2);
    const ask = () => takeUp(w.env, w.ports, settings(), ORDER, 'review_request', true);
    expect(await ask()).toBe('not_now');
    expect(await sendOrderMail(w.env, w.ports, { order_id: ORDER, kind: 'review_request', subject: 's', body: 'b', idempotency_key: 'k' })).toMatchObject({ ok: false, code: 'quote_question_today' });
    w.clock.advance(1.1 * DAY);
    expect(await ask()).toBe('waiting');
  });
});
