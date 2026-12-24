// The search index of the website (roadmap WP 3.1): the Workflow over FakeStep with an index in memory, from the pages as
// the website renders them to the search the assistants use.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SiteIndexParams } from '../../src/env';
import { sectionsOf } from '../../src/site-index/sections';
import { renderContentRow, renderStatic, staticRoutes } from '../../src/site-index/render';
import { pageKeyOf, searchSite } from '../../src/site-index/search';
import { GUARD_MIN, sweep, syncBatch, TABLE, type SyncDeps } from '../../src/site-index/sync';
import { makeSiteVectors, MemorySiteVectors, type SiteVectorMeta } from '../../src/site-index/vectors';
import { BUSY_HOURS, runSiteIndex } from '../../src/workflows/site-index';
import { t } from '../../../../middleware/i18n';
import { homeCopy } from '../../../../middleware/labels/homeLabels';
import { renderMaterialRoute } from '../../../../middleware/renderers/materials';
import { renderServiceSubRoute } from '../../../../middleware/renderers/serviceSub';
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

const depsOf = (h: H): SyncDeps => ({ db: h.db, embed: h.ports.embed, vectors: h.vectors, now: () => new Date(T0), meta: { agent: 'site_index', run_id: 'r', tenant_id: 't' } });
/** The ids of the index and the ids its table knows, both sorted. */
const idsOf = async (h: H): Promise<{ index: string[]; table: string[] }> => {
  const zero = Array.from({ length: 1024 }, () => 0);
  const index: string[] = [];
  for (const r of h.db.rows(TABLE)) index.push(...(await h.vectors.query(zero, { topK: 50, filter: { page: String(r.id) } })).map((x) => x.id));
  return { index: index.sort(), table: h.db.rows(TABLE).flatMap((r) => r.sections as string[]).sort() };
};

describe('rendered pages', () => {
  it.each(['en', 'de', 'fi'] as const)('the home page keeps its FAQ, steps and processes and loses the quote block (%s)', (lang) => {
    const sections = sectionsOf(renderContentRow(lang, { slug: 'home' }).html);
    const c = homeCopy((k, d) => t(lang, k, d));
    const headings = sections.map((s) => s.heading);
    expect(headings).toEqual(expect.arrayContaining([c.processes.title, c.parts.title, c.steps.title, c.industries.title, c.materials.title, c.faq.title]));
    expect(headings).not.toContain(c.cta.title);
    const faq = sections.filter((s) => s.heading === c.faq.title).map((s) => s.text).join('\n');
    for (const f of c.faq.items) expect(faq).toContain(f.a.replace(/\s+/g, ' ').trim());
  });

  it('what is taken off the end of a static page is one block with a heading, never content', () => {
    for (const { key, route } of staticRoutes()) {
      const doc = route.type === 'service-sub' ? renderServiceSubRoute(route)! : renderMaterialRoute(route)!;
      const end = doc.bodyHtml.slice(renderStatic(route)!.html.length);
      expect(end.match(/<h2>/g), key).toHaveLength(1);
      expect(end.startsWith('<section>\n    <h2>'), key).toBe(true);
    }
  });
});

describe('interrupted and overlapping runs', () => {
  const ALL = { maxEmbed: 1e6, maxPages: 1e6 };
  const START = { source: 'articles', after: null } as const;
  const edit = (h: H, text: string) => h.db.update('articles', { content: DE.replace('durch Wasserstoff', text) }, { filters: [['id', 'eq', uuid('e1', 2)]] });

  it.each(['write', 'delete', 'row'] as const)('a batch that stops at the %s leaves nothing behind, also when the page changes before the next try', async (at) => {
    const h = setup();
    await syncBatch(depsOf(h), START, ALL);
    const count = await h.vectors.count();
    await edit(h, 'v1 false claim');
    const fail = async () => {
      throw new Error('stop');
    };
    if (at === 'write') {
      const real = h.vectors.upsert.bind(h.vectors);
      vi.spyOn(h.vectors, 'upsert').mockImplementationOnce(async (items) => {
        await real(items); // stored, but the answer is lost
        return fail();
      });
    } else if (at === 'delete') vi.spyOn(h.vectors, 'remove').mockImplementationOnce(fail);
    else {
      const real = h.db.insert.bind(h.db);
      let writes = 0;
      vi.spyOn(h.db, 'insert').mockImplementation((async (table: string, rows: never, o: never) => (table === TABLE && ++writes === 2 ? fail() : real(table, rows, o))) as never);
    }
    await expect(syncBatch(depsOf(h), START, ALL)).rejects.toThrow('stop');
    await edit(h, 'v2 corrected');
    await syncBatch(depsOf(h), START, ALL);
    const hits = await h.vectors.query(Array.from({ length: 1024 }, () => 0), { topK: 50, filter: { page: `a:${uuid('e1', 2)}` } });
    expect(hits).toHaveLength(2);
    expect(hits.some((x) => x.text.includes('v2 corrected'))).toBe(true);
    expect(hits.some((x) => x.text.includes('false claim'))).toBe(false);
    expect(await h.vectors.count()).toBe(count);
    const ids = await idsOf(h);
    expect(ids.index).toEqual(ids.table);
    expect(h.db.rows(TABLE).every((r) => (r.pending as string[]).length === 0)).toBe(true);
  }, 60_000);

  it('text that comes back after a half finished change is written again', async () => {
    const h = setup();
    await syncBatch(depsOf(h), START, ALL);
    await edit(h, 'v1');
    const real = h.vectors.remove.bind(h.vectors);
    vi.spyOn(h.vectors, 'remove').mockImplementationOnce(async (ids) => {
      await real(ids);
      throw new Error('stop');
    });
    await expect(syncBatch(depsOf(h), START, ALL)).rejects.toThrow('stop');
    await edit(h, 'durch Wasserstoff');
    await syncBatch(depsOf(h), START, ALL);
    const ids = await idsOf(h);
    expect(ids.index).toEqual(ids.table);
  }, 60_000);

  it('a sweep that stops half way is finished by the next one', async () => {
    const h = setup();
    await syncBatch(depsOf(h), START, ALL);
    const count = await h.vectors.count();
    await h.db.update('articles', { status: 'draft' }, { filters: [['id', 'eq', uuid('e1', 2)]] });
    vi.spyOn(h.vectors, 'remove').mockRejectedValueOnce(new Error('stop'));
    await expect(sweep(depsOf(h))).rejects.toThrow('stop');
    await sweep(depsOf(h));
    expect(await h.vectors.count()).toBe(count - 2);
  }, 60_000);

  it('the refill of an index that was made again goes on after an interruption', async () => {
    const h = setup();
    await go(h);
    const full = await h.vectors.count();
    h.vectors = new MemorySiteVectors();
    const real = h.ports.embed.embed.bind(h.ports.embed);
    let calls = 0;
    const embed = vi.spyOn(h.ports.embed, 'embed').mockImplementation(async (...a) => {
      if (++calls > 5) throw new Error('stop');
      return real(...a);
    });
    expect(await again(h, 'cut-off')).toMatchObject({ outcome: 'failed', failed_step: 'sync-1' });
    const part = await h.vectors.count();
    expect(part).toBeGreaterThan(0);
    expect(part).toBeLessThan(full);
    embed.mockRestore();
    await again(h, 'next-night');
    expect(lastRun(h).output).toMatchObject({ rebuild: false, vectors: full });
    expect(await h.vectors.count()).toBe(full);
  }, 60_000);

  it('the later of two open runs gives way; a run that was cut off hours ago does not count', async () => {
    const h = setup();
    const other = (hours: number) => ({ id: uuid('aa', hours), agent: 'site_index', trigger: 'cron', idempotency_key: `site_index:x${hours}`, status: 'running', created_at: new Date(new Date(T0).getTime() - hours * 3_600_000).toISOString() });
    h.db.seed('agent_runs', [other(BUSY_HOURS + 1)]);
    h.db.seed('agent_runs', [other(1)]);
    expect((await go(h)).outcome).toBe('busy');
    expect(h.db.rows('agent_runs').find((r) => r.idempotency_key === `site_index:${DATE}`)).toMatchObject({ status: 'skipped', output: { reason: 'busy' } });
    expect(await h.vectors.count()).toBe(0);
    await h.db.update('agent_runs', { status: 'failed', finished_at: new Date(T0).toISOString() }, { filters: [['id', 'eq', uuid('aa', 1)]] });
    expect((await again(h, 'later')).outcome).toBe('succeeded');
  }, 60_000);
});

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
    expect(h.db.rows(TABLE).find((r) => r.id === `a:${uuid('e1', 2)}`)).toMatchObject({ sections: [], pending: [], url: '' });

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
    h.db.seed(TABLE, Array.from({ length: GUARD_MIN + 1 }, (_, i) => ({ id: `a:old-${i}`, kind: 'article', language: 'en', url: `/en/blog/${i}`, sections: [`v${i}`], pending: [], indexed_at: '2026-10-01T00:00:00Z' })));
    await expect(sweep(depsOf(h))).rejects.toMatchObject({ name: 'SiteIndexGuard' });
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
      deleteByIds: async (v: unknown[]) => {
        if (v.length > 100) throw new Error('VECTOR_DELETE_ERROR (code = 40007)');
        calls.push(-v.length);
      },
      describe: async () => ({ vectorCount: 7 }),
    };
    const live = makeSiteVectors(opsEnv({ SITE_INDEX: index as unknown as Vectorize }));
    expect(await live.query(values, { topK: 99, filter: { lang: 'de' } })).toEqual([{ ...metadata, id: 'b', score: 0.5 }]);
    await live.upsert(Array.from({ length: 501 }, (_, i) => ({ id: String(i), values, metadata })));
    await live.remove(Array.from({ length: 201 }, (_, i) => String(i)));
    expect(await live.count()).toBe(7);
    expect(calls).toEqual([{ topK: 50, returnMetadata: 'all', filter: { lang: 'de' } }, 500, 1, -100, -100, -1]);
    await expect(makeSiteVectors(opsEnv({})).count()).rejects.toThrow(/SITE_INDEX/);
  });
});
