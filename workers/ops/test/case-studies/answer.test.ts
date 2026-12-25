// The answer page of a case study and what staff can record (roadmap WP 7.4).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { proposeStudies } from '../../src/case-studies/index';
import { hasConsent } from '../../src/business/records';
import { LINK_DAYS } from '../../src/case-studies/links';
import { RecordingLogger } from '../helpers/recorders';
import { call, caseFlag, caseWorld, consents, DAY, drain, PICTURE, linkOf, ORDER, photo, press, study, TEXT_ID, visit, type CaseWorld } from './helpers';

let w: CaseWorld;
let url: string;
let logger: RecordingLogger;
let stop: () => void;
beforeEach(async () => {
  w = await caseWorld();
  logger = new RecordingLogger();
  stop = logger.start();
  await proposeStudies(w.env, w.ports, w.clock.now());
  await press(w, 'ok', drain);
  url = linkOf(w);
});
afterEach(() => {
  stop();
  w.sqlite.close();
  expect(JSON.stringify(logger.lines)).not.toMatch(/buyer@|Example GmbH|\.\d{10}\./);
});
const photos = () => w.sqlite.rows('SELECT file_key, content_type, rights_version, deleted_at FROM case_study_photos ORDER BY rowid') as Array<Record<string, unknown>>;
const files = async () => (await w.env.PRIVATE_FILES!.list({ prefix: 'case-studies/' })).objects.map((o) => o.key);
const post = (action: string, body: Record<string, unknown> = {}) => call(w, 'POST', '/functions/v1/case-study', { order_id: ORDER, action, ...body }, 'staff');

describe('the page', () => {
  it('opening it writes nothing, however often; it is private, without scripts and with no tick set', async () => {
    for (let i = 0; i < 3; i++) {
      const r = await visit(w, url);
      expect(r.status).toBe(200);
      expect(r.headers.get('x-robots-tag')).toContain('noindex');
      expect(r.headers.get('cache-control')).toContain('no-store');
      expect(r.headers.get('referrer-policy')).toBe('no-referrer');
      expect(r.html).toContain('<html lang="fr">');
      expect(r.html).toContain('Conditions fr');
      expect(r.html).toContain('Test &#60;b&#62;text');
      expect(r.html).toContain('Example GmbH');
      expect(r.html).not.toMatch(/<script|checked|buyer@/);
    }
    expect(study(w).status).toBe('asked');
    expect(consents(w)).toEqual([]);
  });

  it('yes with ticks and photos: one consent row with text and scope, photos without hidden data in the private store', async () => {
    const r = await visit(w, url, { do: 'yes', name: '1', quantity: '1', rights: '1', photo: [photo(PICTURE), photo(PICTURE, 'b.jpg')] });
    expect(r.status).toBe(200);
    expect(r.html).toContain('Merci pour votre autorisation');
    expect(consents(w)).toEqual([{ email: 'buyer@example.test', purpose: 'case_study', granted: 1, source: 'case_study_page:name.photos.quantity', text_version: `${TEXT_ID}.fr` }]);
    expect(study(w)).toMatchObject({ status: 'agreed', allow_name: 1, allow_photos: 1, allow_quantity: 1, allow_logo: 0, allow_lead_time: 0 });
    expect(photos()).toHaveLength(2);
    expect(photos()[0]).toMatchObject({ content_type: 'image/jpeg', rights_version: `${TEXT_ID}.fr` });
    for (const name of await files()) {
      const stored = new Uint8Array(await (await w.env.PRIVATE_FILES!.get(name))!.arrayBuffer());
      expect(String.fromCharCode(...stored)).not.toMatch(/HIDDEN/);
      expect(name).not.toContain('IMG');
    }
    // a second yes, or a no from the same link, changes nothing
    await visit(w, url, { do: 'yes', logo: '1' });
    await visit(w, url, { do: 'no' });
    expect(consents(w)).toHaveLength(1);
    expect(study(w)).toMatchObject({ status: 'agreed', allow_logo: 0 });
  });

  it('yes without a tick is anonymous', async () => {
    await visit(w, url, { do: 'yes' });
    expect(consents(w)).toMatchObject([{ source: 'case_study_page:anonymous' }]);
    expect(study(w)).toMatchObject({ allow_name: 0, allow_photos: 0 });
  });

  it.each<[string, () => Parameters<typeof visit>[2]]>([
    ['photos without the statement of rights', () => ({ do: 'yes', photos: '1', photo: [photo(PICTURE)] })],
    ['a file that is no picture', () => ({ do: 'yes', rights: '1', photo: [photo(PICTURE), photo(new TextEncoder().encode('<html>'))] })],
    ['three photos', () => ({ do: 'yes', rights: '1', photo: [photo(PICTURE), photo(PICTURE), photo(PICTURE)] })],
    ['a photo over the limit', () => ({ do: 'yes', rights: '1', photo: [photo(new Uint8Array(8 * 1024 * 1024 + 1))] })],
  ])('%s: refused with a sentence, and nothing at all is kept', async (_n, form) => {
    const r = await visit(w, url, form());
    expect(r.status).toBe(400);
    expect(r.html).toContain('role="alert"');
    expect([study(w).status, consents(w), photos(), await files()]).toEqual(['asked', [], [], []]);
  });

  it('no: nothing is recorded as a consent, and the page says so from then on', async () => {
    expect((await visit(w, url, { do: 'no' })).html).toContain('Merci pour votre réponse');
    expect(study(w).status).toBe('declined');
    expect(consents(w)).toEqual([]);
    expect((await visit(w, url, { do: 'yes' })).html).not.toContain('<form');
    expect(study(w).status).toBe('declined');
  });

  it('more photos can follow, two at most', async () => {
    await visit(w, url, { do: 'yes', photos: '1' });
    await visit(w, url, { do: 'photos', rights: '1', photo: [photo(PICTURE)] });
    expect(photos()).toHaveLength(1);
    expect((await visit(w, url, { do: 'photos', rights: '1', photo: [photo(PICTURE), photo(PICTURE)] })).status).toBe(400);
    await visit(w, url, { do: 'photos', rights: '1', photo: [photo(PICTURE)] });
    expect(photos()).toHaveLength(2);
    expect((await visit(w, url)).html).not.toContain('type="file"');
  });

  it('withdrawing works with the flag off and after the link has run out; a yes does not', async () => {
    const later = await caseWorld();
    await proposeStudies(later.env, later.ports, later.clock.now());
    await press(later, 'ok', drain);
    later.clock.advance((LINK_DAYS + 1) * DAY);
    expect((await visit(later, linkOf(later), { do: 'yes' })).status).toBe(404);
    expect(study(later).status).toBe('asked');
    later.sqlite.close();

    await visit(w, url, { do: 'yes', rights: '1', photo: [photo(PICTURE)] });
    caseFlag(w, {}, false);
    w.clock.advance((LINK_DAYS + 1) * DAY);
    expect((await visit(w, url, { do: 'withdraw' })).html).toContain('Votre autorisation est retirée');
    expect(consents(w)).toMatchObject([{ granted: 1 }, { granted: 0, source: 'case_study_page:anonymous' }]);
    expect(await hasConsent(w.db, 'buyer@example.test', 'case_study')).toBe(false);
    expect(await files()).toEqual([]);
    expect(photos()[0].deleted_at).not.toBeNull();
    expect((await visit(w, url)).html).not.toContain('<form');
  });

  it.each<[string, 'file' | 'row']>([['the file', 'file'], ['its row', 'row']])('a consent taken back while a photo arrives, just before %s is stored: nothing of it stays', async (_n, at) => {
    await visit(w, url, { do: 'yes', photos: '1' });
    const withdraw = async () => expect((await post('withdraw')).status).toBe(200);
    const bucket = w.env.PRIVATE_FILES!;
    const put = bucket.put.bind(bucket) as (...a: unknown[]) => Promise<unknown>;
    const insert = w.ports.db.insert.bind(w.ports.db) as (...a: unknown[]) => Promise<never>;
    let calls = 0;
    if (at === 'file') Object.assign(bucket, { put: async (...a: unknown[]) => { if (calls++ === 0) await withdraw(); return put(...a); } });
    else Object.assign(w.ports.db, { insert: async (...a: unknown[]) => { if (a[0] === 'case_study_photos' && calls++ === 0) await withdraw(); return insert(...a); } });
    const r = await visit(w, url, { do: 'photos', rights: '1', photo: [photo(PICTURE)] });
    expect(calls).toBeGreaterThan(0);
    expect(r.html).toContain('Votre autorisation est retirée');
    expect(study(w)).toMatchObject({ status: 'withdrawn', reason: 'withdrawn_staff' });
    expect(await files()).toEqual([]);
    expect(photos().filter((p) => p.deleted_at === null)).toEqual([]);
    expect(JSON.stringify(logger.lines)).toContain('outcome=changed_meanwhile');
  });

  it('a photo row cannot be stored: the file is not kept', async () => {
    await visit(w, url, { do: 'yes', photos: '1' });
    w.sqlite.exec("CREATE TRIGGER no_photos BEFORE INSERT ON case_study_photos BEGIN SELECT RAISE(ABORT, 'no'); END");
    expect((await visit(w, url, { do: 'photos', rights: '1', photo: [photo(PICTURE)] })).status).toBe(503);
    expect(await files()).toEqual([]);
  });

  it('a forged, changed or cut link, and a link with a word more', async () => {
    const [, id, exp, sig] = /([0-9a-f-]{36})\.(\d+)\.(.+)$/.exec(url)!;
    const at = (t: string) => url.replace(`${id}.${exp}.${sig}`, t);
    for (const bad of [at(`${id}.${Number(exp) + 1}.${sig}`), at(`${ORDER}.${exp}.${sig}`), at(`${id}.${exp}.${sig.slice(1)}`), at(`${id}.${exp}.${sig}/x`), at('')]) {
      for (const form of [undefined, { do: 'yes' }]) expect((await visit(w, bad, form)).status, bad).toBe(404);
    }
    expect(study(w).status).toBe('asked');
  });

  it('a consent that cannot be stored is no yes: the answer is taken back and the photos are not kept', async () => {
    w.sqlite.exec("CREATE TRIGGER no_consents BEFORE INSERT ON consents BEGIN SELECT RAISE(ABORT, 'no'); END");
    expect((await visit(w, url, { do: 'yes', name: '1', rights: '1', photo: [photo(PICTURE)] })).status).toBe(503);
    expect(study(w)).toMatchObject({ status: 'asked', allow_name: 0, answered_at: null });
    expect(await files()).toEqual([]);
  });
});

describe('the staff function', () => {
  it('staff only', async () => {
    for (const who of [undefined, 'partner', 'customer'] as const) {
      expect((await call(w, 'GET', `/functions/v1/case-study?order=${ORDER}`, undefined, who)).status).toBe(who ? 403 : 401);
      expect((await call(w, 'POST', '/functions/v1/case-study', { order_id: ORDER, action: 'withdraw' }, who)).status).toBe(who ? 403 : 401);
    }
  });

  it('a written answer by mail counts when a person records it, once', async () => {
    const r = await post('record_yes', { name: true, quantity: 'yes' });
    expect(await r.json()).toMatchObject({ enabled: true, study: { status: 'agreed', permissions: { name: true, quantity: false } } });
    expect(consents(w)).toMatchObject([{ granted: 1, source: 'case_study_staff:name', text_version: `${TEXT_ID}.fr` }]);
    expect((await post('record_yes', {})).status).toBe(409);
    expect((await post('record_no')).status).toBe(409);
  });

  it('shows a photo of this order, takes the consent back also while the flag is off, and refuses the rest then', async () => {
    await visit(w, url, { do: 'yes', rights: '1', photo: [photo(PICTURE)] });
    const state = await (await call(w, 'GET', `/functions/v1/case-study?order=${ORDER}`, undefined, 'staff')).json() as { study: { photos: Array<{ id: string }> } };
    const picture = await call(w, 'GET', `/functions/v1/case-study/photo?order=${ORDER}&photo=${state.study.photos[0].id}`, undefined, 'staff');
    expect([picture.status, picture.headers.get('content-type')]).toEqual([200, 'image/jpeg']);
    expect((await call(w, 'GET', `/functions/v1/case-study/photo?order=${ORDER}&photo=${ORDER}`, undefined, 'staff')).status).toBe(404);
    caseFlag(w, {}, false);
    expect((await post('without_photos')).status).toBe(409);
    expect((await post('withdraw')).status).toBe(200);
    expect(study(w).status).toBe('withdrawn');
  });

  it('"do not ask" before the question; too late after it', async () => {
    expect((await post('block')).status).toBe(409);
    const fresh = await caseWorld();
    expect((await call(fresh, 'POST', '/functions/v1/case-study', { order_id: ORDER, action: 'block' }, 'staff')).status).toBe(200);
    expect(await proposeStudies(fresh.env, fresh.ports, fresh.clock.now())).toBe(0);
    expect(study(fresh).status).toBe('blocked');
    fresh.sqlite.close();
  });
});
