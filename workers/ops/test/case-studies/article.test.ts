// The drafted article, its approval, and taking it offline (roadmap WP 7.4).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { studyProblems } from '../../src/case-studies/check';
import { materialWord } from '../../src/case-studies/facts';
import { proposeStudies, queueStudies } from '../../src/case-studies/index';
import { sweepOffline } from '../../src/case-studies/offline';
import { metaDescription, studyHtml } from '../../src/case-studies/study';
import { metaDescriptionOk } from '../../src/content/meta-rules';
import { call, caseFlag, caseWorld, consents, CUSTOMER, DAY, drafts, drain, GOOD, PICTURE, linkOf, ORDER, photo, press, study, visit, type CaseWorld } from './helpers';

let w: CaseWorld;
let url: string;
beforeEach(async () => {
  w = await caseWorld();
  await proposeStudies(w.env, w.ports, w.clock.now());
  await press(w, 'ok', drain);
  url = linkOf(w);
});
afterEach(() => w.sqlite.close());

const queue = () => queueStudies(w.env, w.ports, w.clock.now());
const agree = (form: Record<string, string> = {}) => visit(w, url, { do: 'yes', rights: '1', photo: [photo(PICTURE), photo(PICTURE)], ...form });
const draftIt = async () => { expect(await queue()).toBe(1); await drain(w); };
const articles = () => w.sqlite.rows('SELECT * FROM articles ORDER BY rowid') as Array<Record<string, unknown>>;
const post = (action: string) => call(w, 'POST', '/functions/v1/case-study', { order_id: ORDER, action }, 'staff');
const lastCard = () => JSON.stringify(w.ports.telegram.cards.at(-1));

describe('the draft', () => {
  it('is made from allowed facts only; the model sees neither name, part, address nor the time to delivery', async () => {
    await agree({ name: '1', quantity: '1', lead_time: '1' });
    await draftIt();
    const sent = JSON.stringify([w.calls[0].user]);
    expect(sent).toContain('<order_facts>\\n- Material: aluminium EN AW-6082\\n- Process: CNC milling\\n- Quantity: 5 pieces\\n</order_facts>');
    expect(JSON.stringify(w.calls[0])).not.toMatch(/Example|Bracket|example\.test|18 days|PO-1/);
    const [draft] = drafts(w, 'case_study');
    expect(draft).toMatchObject({ status: 'pending', subject: GOOD.title });
    expect(String(draft.body)).toContain('- Customer: Example GmbH\n- Material: aluminium EN AW-6082\n- Process: CNC milling\n- Quantity: 5 pieces\n- Time from order to delivery: 18 days');
    expect(articles()).toEqual([]);
    expect(study(w).status).toBe('drafted');
    expect(await queue()).toBe(0);
  });

  it('without the ticks it is anonymous, without quantity and time', async () => {
    await agree();
    await draftIt();
    expect(JSON.stringify(w.calls[0].user)).not.toContain('Quantity');
    expect(String(drafts(w, 'case_study')[0].body)).not.toMatch(/Example|5 pieces|18 days/);
    expect(lastCard()).toContain('anonymous');
  });

  it('waits for photos: a day for the second one; without any, staff start it', async () => {
    await visit(w, url, { do: 'yes', photos: '1' });
    expect(await queue()).toBe(0);
    await visit(w, url, { do: 'photos', rights: '1', photo: [photo(PICTURE)] });
    expect(await queue()).toBe(0);
    w.clock.advance(1.1 * DAY);
    expect(await queue()).toBe(1);
  });

  it('no photos allowed: "without photos" starts it', async () => {
    await visit(w, url, { do: 'yes' });
    expect(await queue()).toBe(0);
    expect((await post('without_photos')).status).toBe(200);
    await draftIt();
    expect(study(w).status).toBe('drafted');
  });

  it('a refused text is asked for once more with fixed words, then given up; staff can ask again', async () => {
    w.answers = [{ ...GOOD, text: `${GOOD.text} Delivered in 5 days for 200 EUR.` }];
    await agree();
    await draftIt();
    expect(w.calls).toHaveLength(2);
    expect(JSON.stringify(w.calls[1].user)).toContain('it contained a price');
    expect(study(w)).toMatchObject({ status: 'agreed', reason: 'no_usable_text' });
    expect(await queue()).toBe(0);
    w.answers = [GOOD];
    expect((await post('redraft')).status).toBe(200);
    await draftIt();
    expect(study(w)).toMatchObject({ status: 'drafted', draft_no: 2 });
  });

  it('flag off and monthly cap: no call; taken up when the cap allows it', async () => {
    await agree();
    caseFlag(w, {}, false);
    expect(await queue()).toBe(0);
    caseFlag(w, { max_cost_cents_per_month: 0 });
    expect(await queue()).toBe(0);
    expect(w.calls).toEqual([]);
    caseFlag(w);
    await draftIt();
    expect(w.calls).toHaveLength(1);
  });
});

describe('publishing and withdrawing', () => {
  it('the second approval publishes the English article and queues the other languages; withdrawing takes all offline', async () => {
    await agree({ name: '1' });
    await draftIt();
    await press(w, 'ok', drain);
    const [a] = articles();
    expect(a).toMatchObject({ language: 'en', status: 'published', title: GOOD.title, slug: 'case-study-turned-and-milled-aluminium-parts', translation_id: study(w).translation_id });
    expect(String(a.featured_image)).toMatch(/^\/case-study-photos\/[0-9a-f-]{36}$/);
    expect(String(a.content)).toContain('<li>Customer: Example GmbH</li>');
    expect(String(a.content)).toMatch(/<figure><img src="\/case-study-photos\//);
    expect(metaDescriptionOk(String(a.meta_description))).toBe(true);
    expect(study(w)).toMatchObject({ status: 'published' });
    expect(w.translations.sent).toHaveLength(13);
    expect(w.translations.sent[0].body).toMatchObject({ v: 1, origin: 'manual', en_article_id: a.id, translation_id: a.translation_id });
    expect(w.sitemaps).toHaveLength(1);

    await w.db.insert('articles', { title: 'T', slug: 't-de', content: 'x', language: 'de', status: 'published', translation_id: a.translation_id });
    expect((await post('withdraw')).status).toBe(200);
    expect(articles().map((x) => x.status)).toEqual(['draft', 'draft']);
    expect((await w.env.PRIVATE_FILES!.list({ prefix: 'case-studies/' })).objects).toEqual([]);
    expect(consents(w)).toMatchObject([{ granted: 1 }, { granted: 0, source: 'case_study_staff:anonymous' }]);
    expect(study(w)).toMatchObject({ status: 'withdrawn', reason: 'withdrawn_staff' });
    // a translation that was still on its way
    await w.db.insert('articles', { title: 'T', slug: 't-fr', content: 'x', language: 'fr', status: 'published', translation_id: a.translation_id });
    caseFlag(w, {}, false);
    expect(await sweepOffline(w.env, w.ports, w.clock.now())).toBe(1);
    expect(articles().every((x) => x.status === 'draft')).toBe(true);
    expect(await sweepOffline(w.env, w.ports, w.clock.now())).toBe(0);
  });

  it('an address that is taken gets a number; the other article is left alone', async () => {
    await w.db.insert('articles', { title: 'Mine', slug: 'case-study-turned-and-milled-aluminium-parts', content: '<p>mine</p>', language: 'en', status: 'published' });
    await agree();
    await draftIt();
    await press(w, 'ok', drain);
    expect(articles().map((a) => [a.slug, a.title])).toEqual([['case-study-turned-and-milled-aluminium-parts', 'Mine'], ['case-study-turned-and-milled-aluminium-parts-2', GOOD.title]]);
  });

  it.each<[string, string]>([
    ['text_name', 'Made for Example GmbH.'],
    ['text_name', 'Erika Beispiel was our contact.'],
    ['text_price', 'It cost 200 EUR.'],
    ['text_number', 'We made 5 pieces.'],
    ['text_quotation', 'The customer said: "great parts".'],
    ['text_claim', 'We are ISO 9001 certified.'],
    ['text_link', 'See www.example.test for more.'],
  ])('an edit that breaks the consent or the rules is refused: %s', async (code, sentence) => {
    await agree();
    await draftIt();
    w.sqlite.exec(`UPDATE drafts SET body = '${sentence}' || char(10) || body WHERE channel = 'case_study'`);
    await press(w, 'ok', drain);
    expect(articles()).toEqual([]);
    expect(lastCard()).toContain(code);
  });

  it('a consent taken back while the card waits: the card is closed and nothing can be published', async () => {
    await agree();
    await draftIt();
    await visit(w, url, { do: 'withdraw' });
    expect(drafts(w, 'case_study')[0].status).toBe('expired');
    await expect(press(w, 'ok', drain)).rejects.toThrow();
    expect(articles()).toEqual([]);
  });

  it('a non-disclosure agreement that came later stops the publication', async () => {
    await agree();
    await draftIt();
    w.sqlite.exec('PRAGMA foreign_keys = OFF');
    await w.db.insert('nda_requests', { rfq_id: '30000000-0000-4000-8000-000000000001', acceptance_id: '91000000-0000-4000-8000-000000000001' }).catch(() => undefined);
    if (w.sqlite.rows('SELECT rfq_id FROM nda_requests').length === 0) return expect.unreachable('the row was not written');
    await press(w, 'ok', drain);
    expect(articles()).toEqual([]);
    expect(lastCard()).toContain('nda');
  });

  it('an erased order: offline, and the row keeps no name and no address', async () => {
    await agree({ name: '1' });
    await draftIt();
    await press(w, 'ok', drain);
    w.sqlite.exec(`DELETE FROM orders WHERE id = '${ORDER}'`);
    expect(study(w).order_id).toBeNull();
    expect(await sweepOffline(w.env, w.ports, w.clock.now())).toBe(1);
    expect(study(w)).toMatchObject({ status: 'withdrawn', reason: 'order_erased', email: null, customer_name: null });
    expect(articles()[0].status).toBe('draft');
  });
});

describe('a take-down that is interrupted', () => {
  const OTHER = '9a000000-0000-4000-8000-000000000001';
  const GROUP = '9a000000-0000-4000-8000-000000000002';
  const sweep = () => sweepOffline(w.env, w.ports, w.clock.now());
  const photoFiles = async () => (await w.env.PRIVATE_FILES!.list({ prefix: 'case-studies/' })).objects.length;
  const published = async () => { await agree({ name: '1' }); await draftIt(); await press(w, 'ok', drain); };
  /** A second published study of the same address; its own order does not matter here. */
  const second = async () => {
    await w.db.insert('articles', { title: 'B', slug: 'case-study-b', content: 'x', language: 'en', status: 'published', translation_id: GROUP });
    const { id: _id, ...row } = study(w);
    await w.db.insert('orders', { id: OTHER, title: 'More brackets', po_number: 'PO-2', customer_id: CUSTOMER, status: 'new', production_status: 'pending' });
    await w.db.insert('case_studies', { ...row, order_id: OTHER, study_draft_id: null, translation_id: GROUP });
  };
  /** The next call of one method of a binding fails. */
  const failOnce = (target: object, method: string) => {
    const real = (target as Record<string, (...a: unknown[]) => Promise<unknown>>)[method].bind(target);
    let failed = false;
    Object.assign(target, { [method]: async (...a: unknown[]) => { if (failed) return real(...a); failed = true; throw new Error('down'); } });
  };
  const states = () => (w.sqlite.rows('SELECT status, reason FROM case_studies ORDER BY rowid') as Array<Record<string, unknown>>).map((s) => `${s.status} ${s.reason}`);

  it('an error with the first study of an address does not keep the second one online, and the sweep finishes the first', async () => {
    await published();
    await second();
    failOnce(w.env.PRIVATE_FILES!, 'list');
    expect((await visit(w, url, { do: 'withdraw' })).status).toBe(503);
    expect(articles().map((a) => a.status)).toEqual(['draft', 'draft']);
    expect(states()).toEqual(['withdrawn going_offline', 'withdrawn withdrawn_page']);
    expect(await sweep()).toBe(1);
    expect(states()).toEqual(['withdrawn withdrawn', 'withdrawn withdrawn_page']);
    expect(await photoFiles()).toBe(0);
    expect(await sweep()).toBe(0);
  });

  it('a withdrawal that was stored and went no further is carried out by the sweep; an answer of this moment is left alone', async () => {
    await published();
    await second();
    const at = w.clock.now();
    await w.db.insert('consents', { email: 'buyer@example.test', purpose: 'case_study', granted: false, source: 'case_study_page:anonymous', text_version: String(study(w).text_version), created_at: '2099-01-01T00:00:00+00:00' });
    w.sqlite.exec(`UPDATE case_studies SET answered_at = '${at.toISOString()}'`);
    expect(await sweep()).toBe(0);
    w.clock.advance(DAY);
    expect(await sweep()).toBe(2);
    expect(articles().map((a) => a.status)).toEqual(['draft', 'draft']);
  });

  it('an erased order: the sweep repeats the work until the photos are gone', async () => {
    await published();
    w.sqlite.exec(`DELETE FROM orders WHERE id = '${ORDER}'`);
    failOnce(w.env.PRIVATE_FILES!, 'list');
    await expect(sweep()).rejects.toThrow('down');
    expect(await photoFiles()).toBe(2);
    expect(await sweep()).toBe(1);
    expect(study(w)).toMatchObject({ status: 'withdrawn', reason: 'order_erased', email: null });
    expect(await photoFiles()).toBe(0);
    expect(w.sqlite.rows('SELECT id FROM case_study_photos WHERE deleted_at IS NULL')).toEqual([]);
    expect(await sweep()).toBe(0);
  });

  it('a cache that could not be emptied is emptied by the sweep, and the sitemap follows', async () => {
    await published();
    const gone: string[] = [];
    const cache = { delete: async (k: string) => void gone.push(k) };
    Object.assign(w.env, { SEO_CACHE: cache });
    failOnce(cache, 'delete');
    expect((await post('withdraw')).status).toBeGreaterThanOrEqual(500);
    expect(articles()[0].status).toBe('draft');
    gone.length = 0;
    expect(w.sitemaps).toHaveLength(1);
    expect(await sweep()).toBe(1);
    expect(gone).toContain(`seo:v1:article:en:${articles()[0].slug}`);
    expect(gone).toContain(`seo:v1:translations:${articles()[0].translation_id}`);
    expect(w.sitemaps).toHaveLength(2);
  });

  it('a consent taken back while the article is being published, and its cache not emptied: the sweep does it', async () => {
    await agree({ name: '1' });
    await draftIt();
    const insert = w.ports.db.insert.bind(w.ports.db) as (...a: unknown[]) => Promise<never>;
    let calls = 0;
    Object.assign(w.ports.db, { insert: async (...a: unknown[]) => { if (a[0] === 'articles' && calls++ === 0) expect((await post('withdraw')).status).toBe(200); return insert(...a); } });
    const gone: string[] = [];
    const cache = { delete: async (k: string) => void gone.push(k) };
    Object.assign(w.env, { SEO_CACHE: cache });
    failOnce(cache, 'delete');
    await press(w, 'ok', drain).catch(() => undefined);
    expect(calls).toBe(1);
    expect(articles().map((a) => a.status)).toEqual(['draft']);
    expect(study(w)).toMatchObject({ status: 'withdrawn', reason: 'going_offline' });
    gone.length = 0;
    expect(await sweep()).toBe(1);
    expect(gone).toContain(`seo:v1:article:en:${articles()[0].slug}`);
    expect(study(w).reason).toBe('withdrawn');
  });

  it('a photo that was stored after the take-down goes as well', async () => {
    await published();
    expect((await post('withdraw')).status).toBe(200);
    const { id } = study(w);
    await w.env.PRIVATE_FILES!.put(`case-studies/${id}/late`, PICTURE);
    await w.db.insert('case_study_photos', { case_study_id: id, file_key: `case-studies/${id}/late`, content_type: 'image/jpeg', size: 1, rights_version: 'x' });
    expect(await sweep()).toBe(1);
    expect(await photoFiles()).toBe(0);
    expect(study(w).reason).toBe('withdrawn_staff');
    expect(await sweep()).toBe(0);
  });
});

describe('pure parts', () => {
  it('a material is a fixed word or nothing', () => {
    expect(materialWord('Edelstahl 1.4301 for ACME Ltd')).toBe('stainless steel AISI 304');
    expect(materialWord('nylon black')).toBe('nylon (PA)');
    expect(materialWord('call +49 170 1234567')).toBeNull();
  });
  it('the time to delivery passes only as the allowed line', () => {
    const facts = ['- Time from order to delivery: 18 days'];
    const base = { title: GOOD.title, facts, forbidden: [] };
    expect(studyProblems({ ...base, text: `${GOOD.text}\n${facts[0]}` })).toEqual(['number']); // the grade is not among these facts
    expect(studyProblems({ ...base, text: 'Parts were made.\n- Time from order to delivery: 18 days' })).toEqual([]);
    expect(studyProblems({ ...base, text: 'We needed 18 days.' })).toEqual(['claim']);
  });
  it('html is escaped and the description fits for any facts', () => {
    expect(studyHtml('a <b>\n## H\n- x\n- y', null)).toBe('<p>a &lt;b&gt;</p>\n<h2>H</h2>\n<ul><li>x</li><li>y</li></ul>');
    for (const materials of [[], ['steel'], ['stainless steel AISI 316Ti'], ['aluminium EN AW-6082', 'brass']]) for (const processes of [[], ['turning'], ['sheet metal fabrication']]) {
      expect(metaDescription({ materials, processes, quantity: 1, lead_days: 1 }), `${materials}/${processes}`).not.toBeNull();
    }
  });
});
