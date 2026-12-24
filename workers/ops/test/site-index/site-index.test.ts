// The search index of the website (roadmap WP 3.1): the Workflow over FakeStep with an index in memory, from the pages as
// the website renders them to the search the assistants use.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SiteIndexParams } from '../../src/env';
import { pageKeyOf, searchSite } from '../../src/site-index/search';
import { GUARD_MIN, sweep, TABLE } from '../../src/site-index/sync';
import { makeSiteVectors, MemorySiteVectors, type SiteVectorMeta } from '../../src/site-index/vectors';
import { runSiteIndex } from '../../src/workflows/site-index';
import { FakeStep } from '../helpers/fake-step';
import { FakeR2Bucket } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';
import { contentHarness, DATE, T0, uuid, type ContentHarness } from '../p5/content/helpers';

beforeAll(() => {
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const GROUP = uuid('71', 1);
const article = (n: number, language: string, slug: string, title: string, content: string, status = 'published') =>
  ({ id: uuid('e1', n), title, slug, language, status, translation_id: GROUP, content, updated_at: '2026-09-01T00:00:00Z' });

const EN = '<p>Lead about welding aluminium.</p><h2>Porosity</h2><p>Aluminium porosity comes from hydrogen.</p>';
const DE = '<p>Einleitung zum Schweissen von Aluminium.</p><h2>Porosität</h2><p>Aluminium Porosität entsteht durch Wasserstoff.</p>';

interface H extends ContentHarness {
  vectors: MemorySiteVectors;
}

function setup(on = true): H {
  const h = Object.assign(contentHarness({ env: { AGENT_STUBS: 'embed,vector' } }), { vectors: new MemorySiteVectors() });
  h.db.seed('articles', [article(1, 'en', 'welding-aluminium', 'Welding aluminium', EN), article(2, 'de', 'aluminium-schweissen', 'Aluminium schweissen', DE), article(3, 'de', 'entwurf', 'Entwurf', DE, 'draft')]);
  h.db.seed('service_pages', [{ id: uuid('5e', 1), slug: 'cnc-machining', language: 'de', status: 'published', localized_slug: null, title: 'CNC', h1: 'CNC-Bearbeitung', meta_description: '', tagline: '', lead_paragraph: 'Frästeile nach Zeichnung.', capabilities: [], applications: [], materials: [], tolerances: [], process_steps: [], lead_times: [], faq: [], differentiators: [], cross_links: [] }]);
  h.db.seed('content_pages', [
    { id: uuid('c0', 1), slug: 'home', language: 'en', status: 'published', title: 'Home', sections: null, faq: null },
    { id: uuid('c0', 2), slug: 'education', language: 'en', status: 'published', localized_slug: null, title: 'Education', h1: 'Education', meta_description: '', tagline: null, lead_paragraph: 'Parts for student teams.', sections: [{ type: 'prose', h2: 'Who we help', paragraphs: ['Student teams that need machined parts.', 'And labs.'] }], faq: [{ q: 'Do you help teams?', a: 'Ask us.' }], cross_links: null, internal_links: null, schema_type: null, structured_data: null },
  ]);
  if (on) h.flags.setJson('agent.site_index', { enabled: true, value: {}, rev: 1 });
  return h;
}

const go = (h: H, p: SiteIndexParams = { date: DATE }, step = new FakeStep({ now: T0 })) =>
  runSiteIndex(p, `site-index-${p.date}`, { env: h.env, ports: h.ports, vectors: h.vectors, step });
const lastRun = (h: H) => h.db.rows('agent_runs').filter((r) => r.agent === 'site_index').at(-1)!;
const again = (h: H, name: string, extra: Partial<SiteIndexParams> = {}) => go(h, { date: DATE, refresh: name, ...extra });
const search = (h: H, question: string, lang: string, o: { page?: string; topK?: number; minScore?: number } = {}) =>
  searchSite({ db: h.db, embed: h.ports.embed, vectors: h.vectors }, { question, lang, ...o }, { agent: 'site_index', run_id: 'r', tenant_id: 't', step: 'q' });

describe('SiteIndexWorkflow', () => {
  it('flag off: nothing is read or embedded, the run closes skipped', async () => {
    const h = setup(false);
    expect((await go(h)).outcome).toBe('flag_off');
    expect(lastRun(h)).toMatchObject({ status: 'skipped', output: { reason: 'flag_off' } });
    expect(await h.vectors.count()).toBe(0);
    expect(h.db.rows(TABLE)).toEqual([]);
  });

  it('indexes the published pages of every source with address, language, title and heading', async () => {
    const h = setup();
    expect((await go(h)).outcome).toBe('succeeded');
    const run = lastRun(h);
    const rows = h.db.rows(TABLE);
    expect(new Set(rows.map((r) => r.kind))).toEqual(new Set(['article', 'service', 'content', 'material', 'service_sub']));
    expect(rows.map((r) => r.id)).not.toContain(`a:${uuid('e1', 3)}`);
    expect(run).toMatchObject({ status: 'succeeded', output: { pages: rows.length, changed_pages: rows.length, removed: 0, rebuild: false } });
    expect((run.output as { vectors: number }).vectors).toBe(await h.vectors.count());
    expect(Number(run.cost_cents)).toBeGreaterThan(0);

    const { hits } = await search(h, 'Aluminium Porosität entsteht durch Wasserstoff', 'de', { topK: 1 });
    expect(hits[0]).toMatchObject({ lang: 'de', kind: 'article', page: `a:${uuid('e1', 2)}`, url: '/de/blog/aluminium-schweissen', title: 'Aluminium schweissen', heading: 'Porosität', text: 'Aluminium Porosität entsteht durch Wasserstoff.' });
    const url = (key: string) => rows.find((r) => r.id === key)?.url;
    expect(url('s:cnc-machining:de')).toMatch(/^\/de\/.+\/.+/);
    expect(url('c:home:en')).toBe('/en');
    expect(url('c:education:en')).toBe('/en/education');
    expect(url('m:index:de')).toBe('/de/materials');
    const education = await search(h, 'student teams machined parts', 'en', { page: '/en/education' });
    expect(education.hits.some((x) => x.heading === 'Who we help' && x.page === 'c:education:en')).toBe(true);
  }, 60_000);

  it('a second run embeds nothing; a change embeds the changed section only; an unpublished page goes', async () => {
    const h = setup();
    await go(h);
    const before = await h.vectors.count();
    const embed = vi.spyOn(h.ports.embed, 'embed');
    expect((await go(h)).outcome).toBe('exists');
    await again(h, 'second');
    expect(embed).not.toHaveBeenCalled();
    expect(lastRun(h).output).toMatchObject({ embedded: 0, removed: 0, changed_pages: 0, cost_usd: 0 });

    // updated_at stays: a data migration does not always set it
    await h.db.update('articles', { content: DE.replace('durch Wasserstoff', 'durch Feuchtigkeit') }, { filters: [['id', 'eq', uuid('e1', 2)]] });
    await again(h, 'third');
    expect(lastRun(h).output).toMatchObject({ embedded: 1, removed: 1, changed_pages: 1 });
    expect(embed.mock.calls.flatMap((c) => c[0])).toEqual(['Aluminium schweissen\nPorosität\nAluminium Porosität entsteht durch Feuchtigkeit.']);
    expect(await h.vectors.count()).toBe(before);

    await h.db.update('articles', { status: 'draft' }, { filters: [['id', 'eq', uuid('e1', 2)]] });
    await again(h, 'fourth');
    expect(lastRun(h).output).toMatchObject({ gone_pages: 1, removed: 2 });
    expect(await h.vectors.count()).toBe(before - 2);
    expect(h.db.rows(TABLE).find((r) => r.id === `a:${uuid('e1', 2)}`)).toMatchObject({ sections: [], url: '' });

    await h.db.update('articles', { status: 'published' }, { filters: [['id', 'eq', uuid('e1', 2)]] });
    await again(h, 'fifth');
    expect(await h.vectors.count()).toBe(before);
  }, 60_000);

  it('an index that was made again is filled again, and rebuild embeds everything', async () => {
    const h = setup();
    await go(h);
    const full = await h.vectors.count();
    h.vectors = new MemorySiteVectors();
    await again(h, 'new-index');
    expect(await h.vectors.count()).toBe(full);
    expect(lastRun(h).output).toMatchObject({ rebuild: true, embedded: full });
    await again(h, 'all', { rebuild: true });
    expect(lastRun(h).output).toMatchObject({ embedded: full, vectors: full });
  }, 60_000);

  it('switched off in the middle: stops before the next part', async () => {
    const h = setup();
    const step = new FakeStep({ now: T0 });
    const real = step.do.bind(step) as (...a: unknown[]) => Promise<unknown>;
    (step as { do: unknown }).do = async (name: string, ...rest: unknown[]) => {
      if (name === 'sync-1') h.flags.setJson('agent.site_index', { enabled: false, value: {}, rev: 2 });
      return real(name, ...rest);
    };
    expect((await go(h, { date: DATE }, step)).outcome).toBe('flag_off');
    expect(await h.vectors.count()).toBe(0);
  });

  it('above the monthly cap nothing is embedded; without the binding the run fails with the names only', async () => {
    const h = setup();
    h.flags.setJson('agent.site_index', { enabled: true, value: { max_cost_cents_per_month: 0 }, rev: 2 });
    expect((await go(h)).outcome).toBe('monthly_cap');
    expect(await h.vectors.count()).toBe(0);

    const bare = setup();
    delete (bare.env as { AGENT_STUBS?: string }).AGENT_STUBS;
    expect((await go(bare)).outcome).toBe('failed');
    expect(lastRun(bare).error).toMatch(/^flag: config_missing: .*SITE_INDEX/);
  });

  it('refuses to empty the index when most pages of a source seem to be gone', async () => {
    const h = setup();
    h.db.seed(TABLE, Array.from({ length: GUARD_MIN + 1 }, (_, i) => ({ id: `a:old-${i}`, kind: 'article', language: 'en', url: `/en/blog/${i}`, sections: [`v${i}`], indexed_at: '2026-10-01T00:00:00Z' })));
    const deps = { db: h.db, embed: h.ports.embed, vectors: h.vectors, now: () => new Date(T0), meta: { agent: 'site_index', run_id: 'r', tenant_id: 't' } };
    await expect(sweep(deps)).rejects.toMatchObject({ name: 'SiteIndexGuard' });
    expect(h.db.rows(TABLE).every((r) => (r.sections as string[]).length === 1)).toBe(true);
  });

  it('rejects a bad date or refresh', async () => {
    const h = setup();
    await expect(go(h, { date: 'x' })).rejects.toThrow('invalid_params');
    await expect(go(h, { date: DATE, refresh: 'A B' })).rejects.toThrow('invalid_params');
  });
});

describe('searchSite', () => {
  async function filled(): Promise<{ h: H }> {
    const h = setup();
    const add = async (id: string, lang: string, page: string, text: string) => {
      const metadata: SiteVectorMeta = { lang, page, kind: 'article', url: `/${lang}/${page}`, title: page, heading: '', text };
      await h.vectors.upsert([{ id, values: (await h.ports.embed.embed([text], { agent: 'a', run_id: 'r', tenant_id: 't', step: 's' })).vectors[0], metadata }]);
    };
    await add('en1', 'en', 'p1', 'Aluminium Porosität Wasserstoff');
    await add('de1', 'de', 'p2', 'Aluminium Porosität in der Schweissnaht');
    await add('de2', 'de', 'p3', 'Stahl biegen');
    await add('de3', 'de', 'p3', 'Stahl kanten Radius');
    h.db.seed(TABLE, [{ id: 'p3', kind: 'article', language: 'de', url: '/de/blog/größe', sections: ['de2', 'de3'], indexed_at: '2026-10-01T00:00:00Z' }]);
    return { h };
  }

  it('a German question returns German sections first, although an English one scores higher', async () => {
    const { h } = await filled();
    const { hits, usage } = await search(h, 'Aluminium Porosität Wasserstoff', 'de', { minScore: 0.1 });
    expect(hits.map((x) => x.id)).toEqual(['de1', 'en1']);
    expect(hits[1].score).toBeGreaterThan(hits[0].score);
    expect(usage.input_tokens).toBeGreaterThan(0);
    // no English while German fills the places
    expect((await search(h, 'Aluminium Porosität Wasserstoff', 'de', { topK: 3 })).hits.map((x) => x.lang)).toEqual(['de', 'de', 'de']);
    expect((await search(h, 'Aluminium Porosität Wasserstoff', 'en', { topK: 3 })).hits.map((x) => x.id)).toEqual(['en1']);
  });

  it('the page the visitor is on comes first, by path or key, with at most half of the places', async () => {
    const { h } = await filled();
    expect(await pageKeyOf(h.db, '/de/blog/gr%C3%B6%C3%9Fe/?a=1#x')).toBe('p3');
    expect(await pageKeyOf(h.db, '/de/blog/nothing')).toBeNull();
    for (const page of ['/de/blog/größe', 'p3']) {
      const { hits } = await search(h, 'Aluminium Porosität Stahl', 'de', { page, topK: 2 });
      expect(hits.map((x) => x.page)).toEqual(['p3', 'p2']);
    }
  });
});

describe('makeSiteVectors', () => {
  it('stubs keep the vectors in the bucket; production uses the binding with metadata and a capped topK', async () => {
    const bucket = new FakeR2Bucket();
    const env = opsEnv({ AGENT_STUBS: 'vector', PRIVATE_FILES: bucket as unknown as R2Bucket });
    const metadata: SiteVectorMeta = { lang: 'de', page: 'p', kind: 'article', url: '/de', title: 'T', heading: '', text: 'x' };
    const values = Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));
    await makeSiteVectors(env).upsert([{ id: 'a', values, metadata }, { id: 'b', values, metadata }]);
    await makeSiteVectors(env).remove(['a']);
    expect(await makeSiteVectors(env).count()).toBe(1);
    expect(await makeSiteVectors(env).query(values, { topK: 5, filter: { lang: 'de' } })).toEqual([{ ...metadata, id: 'b', score: 1 }]);

    const calls: unknown[] = [];
    const index = {
      query: async (_v: unknown, o: unknown) => (calls.push(o), { count: 1, matches: [{ id: 'b', score: 0.5, metadata }] }),
      upsert: async (v: unknown[]) => calls.push(v.length),
      deleteByIds: async (v: unknown[]) => calls.push(-v.length),
      describe: async () => ({ vectorCount: 7 }),
    };
    const live = makeSiteVectors(opsEnv({ SITE_INDEX: index as unknown as Vectorize }));
    expect(await live.query(values, { topK: 99, filter: { lang: 'de' } })).toEqual([{ ...metadata, id: 'b', score: 0.5 }]);
    await live.upsert(Array.from({ length: 501 }, (_, i) => ({ id: String(i), values, metadata })));
    await live.remove(['a', 'b']);
    expect(await live.count()).toBe(7);
    expect(calls).toEqual([{ topK: 50, returnMetadata: 'all', filter: { lang: 'de' } }, 500, 1, -2]);
    await expect(makeSiteVectors(opsEnv({})).count()).rejects.toThrow(/SITE_INDEX/);
  });
});
