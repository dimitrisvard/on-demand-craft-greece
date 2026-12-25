// Calculator pages (roadmap WP 7.6 and 10.4) in the Worker: 404 while the flag is off or a tool is not live, the pages of every
// language when it is live (one H1, formula, source, example result, canonical, hreflang), the menu link, the endpoint
// GET /api/tools, and the texts of the 14 languages against the registry.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { localizedPath } from '../../../middleware/slugs';
import { renderArticleFromRow } from '../../../middleware/renderers/blogArticle';
import { articleToolLink } from '../../../middleware/renderers/tools';
import { STANDARDS_LABELS } from '../../../middleware/labels/standardLinks';
import { ARTICLE_TOOLS } from '../../../middleware/tools/articles';
import { LIST_MATERIALS } from '../../../middleware/tools/materialList';
import { TOOLS } from '../../../middleware/tools/registry';
import { toolsText } from '../../../middleware/tools/i18n';
import { CALCULATOR_IDS, effectiveLive, NEEDS_RATES, OWN_FLAGS, TOOL_IDS, TOOL_SLUGS, toolPath, toolsIndexPath, translateToolPath, type ToolId } from '../../../middleware/tools/slugs';
import { toolRateOfRow } from '../../../middleware/tools/rates';
import { formatNumber, initialValues, invalidInputs, printRange, runTool } from '../../../middleware/tools/view';
import { FLAG_REGISTRY } from '../../shared/src/flags/registry';
import { parseRoute } from '../src/seo/handler';
import { handleTools, resetToolRates, toolsHead } from '../src/tools';
import { MemoryKV } from './helpers/kv';
import { AssetsStub, firstDiff, makeEnv, runMiddleware, runWorker } from './helpers/seo-harness';

const RATE = { tool: 'laser-cutting-cost', unit: 'm2', material: 'steel', thickness_from_mm: 0, thickness_to_mm: 6, low_eur_per_unit: 100, high_eur_per_unit: 200, minimum_order_eur: null }; // made up
const KG = { unit: 'kg', thickness_from_mm: 0, thickness_to_mm: 1, minimum_order_eur: null, setup_low_eur: null, setup_high_eur: null, valid_on: null };
const OWN_RATES = [ // made up
  { ...KG, tool: 'price-range:cnc-milling', material: '6082', low_eur_per_unit: 10, high_eur_per_unit: 20, setup_low_eur: 100, setup_high_eur: 200 },
  { ...KG, tool: 'price-range:finish:anodizing', material: '*', low_eur_per_unit: 2, high_eur_per_unit: 3, setup_low_eur: 50, setup_high_eur: 60 },
  { ...KG, tool: 'material-price', material: '1.4301', low_eur_per_unit: 3, high_eur_per_unit: 4.5, valid_on: '2026-12-01' },
];
/** The calculators of value.live that need no rates. */
const FREE: ToolId[] = CALCULATOR_IDS.filter((id) => !NEEDS_RATES.has(id));
/** Text without the names that hold a point in every language: material numbers (1.4301) and strength classes (8.8). */
const NAMES = new RegExp(`(?<![\\d.])(${[...LIST_MATERIALS.flatMap((m) => m.number ?? []), '8.8', '10.9', '12.9'].join('|').replaceAll('.', '\\.')})(?![\\d.]*\\d)`, 'g');
const withoutNames = (text: string): string => text.replace(/<a [^>]*>/g, '').replace(NAMES, '');
const flagKv = (live: readonly string[], enabled = true) => {
  const kv = new MemoryKV();
  kv.store.set('site.calculators', JSON.stringify({ enabled, value: { live } }));
  return kv;
};
const rates = (rows: unknown[], status = 200) => vi.fn(async () => new Response(JSON.stringify(rows), { status, headers: { 'content-type': 'application/json' } }));

beforeEach(() => {
  resetToolRates();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function tools(flags: MemoryKV, fetch: typeof globalThis.fetch = rates([])) {
  vi.stubGlobal('fetch', fetch);
  const env = makeEnv({ seoCache: new MemoryKV(), flags, assets: new AssetsStub(), env: { SUPABASE_SERVICE_ROLE_KEY: 'test-service-key' } });
  const res = await handleTools(new Request('https://x.test/api/tools'), env);
  return { cache: res.headers.get('cache-control'), body: (await res.json()) as { live: string[]; rates: unknown[] } };
}

describe('addresses', () => {
  it('one address per tool and language, 308 in all, that only its own language resolves', () => {
    const all = TOOL_IDS.flatMap((id) => LANGUAGES.map((l) => toolPath(l, id)));
    expect(new Set(all).size).toBe(308);
    for (const id of TOOL_IDS) for (const lang of LANGUAGES) {
      expect(TOOL_SLUGS[id][lang]).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(parseRoute(toolPath(lang, id))).toMatchObject({ lang, type: 'tool-detail', toolId: id });
      expect(localizedPath(lang, 'tool-detail', id)).toBe(toolPath(lang, id));
      expect(translateToolPath(toolPath('de', id), lang)).toBe(toolPath(lang, id));
    }
    expect(parseRoute(`/en/tools/${TOOL_SLUGS['thread-chart'].de}`)).toBeNull();
    expect(parseRoute('/en/tools')).toMatchObject({ type: 'tools-index' });
    expect(translateToolPath('/en/tools', 'fr')).toBe('/fr/tools');
    expect(translateToolPath('/en/materials', 'fr')).toBeNull();
  });
});

describe('what is live', () => {
  it('only listed tools; a cost estimate only with rates', () => {
    expect(effectiveLive(['thread-chart', 'bend-allowance', 'x'], () => false)).toEqual(['bend-allowance', 'thread-chart']);
    expect(effectiveLive(['laser-cutting-cost'], () => false)).toEqual([]);
    expect(effectiveLive(['laser-cutting-cost'], () => true)).toEqual(['laser-cutting-cost']);
    for (const bad of [undefined, null, 'bend-allowance', {}]) expect(effectiveLive(bad, () => true)).toEqual([]);
  });

  it('the flag list offers exactly the tools of the registry', () => {
    expect([...FLAG_REGISTRY['site.calculators'].settings[0].options]).toEqual([...CALCULATOR_IDS]);
    expect(Object.keys(TOOLS)).toEqual([...TOOL_IDS]);
    expect([...CALCULATOR_IDS, ...Object.keys(OWN_FLAGS)]).toEqual([...TOOL_IDS]);
  });

  it('GET /api/tools: empty while off, the tools when on, the estimate only with a usable rate', async () => {
    const ask = rates([RATE]);
    expect((await tools(new MemoryKV(), ask)).body).toEqual({ v: 1, live: [], rates: [] });
    expect((await tools(flagKv(FREE, false), ask)).body.live).toEqual([]);
    expect((await tools(flagKv(FREE), ask)).body).toEqual({ v: 1, live: FREE, rates: [] });
    expect(ask).not.toHaveBeenCalled();
    expect((await tools(flagKv([...TOOL_IDS]), rates([]))).body.live).toEqual(FREE);
    resetToolRates();
    expect((await tools(flagKv([...TOOL_IDS]), rates([{ ...RATE, low_eur_per_unit: 0 }]))).body.live).toEqual(FREE);
    // a spelling the tool does not know, or a range outside the input, is no rate
    for (const bad of [{ material: 'aluminium' }, { thickness_from_mm: 50, thickness_to_mm: 60 }]) {
      resetToolRates();
      expect((await tools(flagKv([...TOOL_IDS]), rates([{ ...RATE, ...bad }]))).body, JSON.stringify(bad)).toMatchObject({ live: FREE, rates: [] });
    }
    resetToolRates();
    const on = await tools(flagKv([...TOOL_IDS]), rates([RATE]));
    expect(on.body.live).toEqual([...CALCULATOR_IDS]); // the other two have a switch of their own
    expect(on.body.rates).toEqual([{ material: 'steel', thickness_from_mm: 0, thickness_to_mm: 6, low_eur_per_m2: 100, high_eur_per_m2: 200, minimum_order_eur: null }]);
    expect(on.cache).toBe('public, max-age=60');
  });

  it('the materials table and the price range have a switch of their own; the price range also needs its rates', async () => {
    const on = (keys: Record<string, unknown>) => {
      const kv = new MemoryKV();
      for (const [key, value] of Object.entries(keys)) kv.store.set(key, JSON.stringify({ enabled: true, value }));
      return kv;
    };
    const both = { 'site.materials': {}, 'site.price_range': {} };
    // the list of site.calculators cannot switch them on
    expect((await tools(on({ 'site.calculators': { live: ['materials-table', 'price-range'] } }), rates(OWN_RATES))).body).toMatchObject({ live: [], rates: [] });
    resetToolRates();
    expect((await tools(on({ 'site.materials': {} }), rates([]))).body).toEqual({ v: 1, live: ['materials-table'], rates: [] });
    resetToolRates();
    expect((await tools(on(both), rates([]))).body.live).toEqual(['materials-table']);
    for (const bad of [{ tool: 'price-range:unknown' }, { material: 'unobtainium' }, { unit: 'm2' }, { low_eur_per_unit: 9, high_eur_per_unit: 8 }, { setup_low_eur: 5, setup_high_eur: 4 }]) {
      resetToolRates();
      expect((await tools(on(both), rates([{ ...OWN_RATES[0], ...bad }]))).body, JSON.stringify(bad)).toMatchObject({ live: ['materials-table'], rates: [] });
    }
    resetToolRates();
    const all = await tools(on(both), rates([...OWN_RATES, RATE]));
    expect(all.body.live).toEqual(['materials-table', 'price-range']);
    // the laser rate stays here: its calculator is off
    expect(all.body.rates.map((r) => (r as { kind?: string }).kind)).toEqual(['price', 'price', 'band']);
  });

  it('no value of pricing_rules and no other column reaches the browser', async () => {
    const kv = flagKv([...TOOL_IDS]);
    for (const key of Object.values(OWN_FLAGS)) kv.store.set(key, JSON.stringify({ enabled: true, value: {} }));
    const secret = { id: 'row-id-777', notes: 'margin 777', updated_by: 'someone-777', markup_percent: 777, hourly_rate_eur: 777 };
    const ask = vi.fn(async (input: RequestInfo | URL) => {
      const table = /\/rest\/v1\/([a-z_]+)/.exec(String(input instanceof Request ? input.url : input))?.[1];
      return new Response(JSON.stringify(table === 'public_estimate_rules' ? [...OWN_RATES, RATE].map((r) => ({ ...r, ...secret })) : [{ base: 777 }]), { headers: { 'content-type': 'application/json' } });
    });
    const answer = await tools(kv, ask as typeof globalThis.fetch);
    const asked = ask.mock.calls.map(([input]) => String(input instanceof Request ? input.url : input));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('/public_estimate_rules?select=tool,unit,material,');
    expect(asked.join()).not.toMatch(/pricing_rules|notes|markup/);
    expect(JSON.stringify(answer.body)).not.toContain('777');
    for (const path of [toolPath('en', 'price-range'), toolPath('en', 'materials-table'), toolPath('en', 'laser-cutting-cost'), '/en/tools']) {
      const html = (await runWorker(path, { flags: kv })).outcome!;
      expect(html.status, path).toBe(200);
      expect(html.body, path).not.toContain('777');
    }
    const fields = new Set(answer.body.rates.flatMap((r) => Object.keys(r as object)));
    expect([...fields].sort()).toEqual(['finish', 'high_eur_per_kg', 'high_eur_per_m2', 'kind', 'low_eur_per_kg', 'low_eur_per_m2', 'material', 'minimum_order_eur', 'process',
      'setup_high_eur', 'setup_low_eur', 'thickness_from_mm', 'thickness_to_mm', 'valid_on']);
  });

  it('a failed read: not live and not cached', async () => {
    const kv = flagKv(FREE);
    kv.failGet = true;
    expect(await tools(kv)).toMatchObject({ cache: 'no-store', body: { live: [] } });
    expect(await tools(flagKv([...TOOL_IDS]), rates([], 500))).toMatchObject({ cache: 'no-store', body: { live: FREE } });
  });
});

describe('pages while nothing is live', () => {
  it('every address is a 404 with noindex, whatever seo.strict_404 says', async () => {
    for (const path of ['/en/tools', ...TOOL_IDS.map((id) => toolPath('de', id))]) {
      const { outcome } = await runWorker(path, { emptyForUnknown: true });
      expect(outcome?.status, path).toBe(404);
      expect(outcome?.body).toContain('content="noindex"');
    }
    const { outcome } = await runWorker(toolPath('en', 'thread-chart'), { flags: flagKv(['bend-allowance']) });
    expect(outcome?.status).toBe(404);
  });

  it('the old Vercel handler never serves them', async () => {
    for (const path of ['/en/tools', toolPath('en', 'thread-chart')]) {
      const { outcome } = await runMiddleware(path, { emptyForUnknown: true });
      expect(outcome === null || outcome.status === 404, path).toBe(true);
    }
  });

  it('another page is the same byte for byte with the flag off, with an empty list and after a failed read', async () => {
    const plain = (await runWorker('/en/materials')).outcome!;
    const failing = flagKv(FREE);
    failing.failGet = true;
    for (const flags of [flagKv(FREE, false), flagKv([]), failing]) {
      expect(firstDiff((await runWorker('/en/materials', { flags })).outcome!.body, plain.body)).toBeNull();
    }
    expect(plain.body).not.toContain('mh-tools');
    expect(plain.body).not.toContain('/en/tools');
  });

  it('a failed flag read answers 503, not 404', async () => {
    const flags = flagKv(FREE);
    flags.failGet = true;
    const { result } = await runWorker('/en/tools', { flags });
    expect(result?.status).toBe(503);
    expect(result?.headers.get('retry-after')).toBe('120');
  });
});

describe('pages of live tools', () => {
  it.each(LANGUAGES.flatMap((lang) => FREE.map((id) => [lang, id] as const)))('%s %s', async (lang, id) => {
    const { outcome } = await runWorker(toolPath(lang, id), { flags: flagKv(FREE) });
    expect(outcome?.status).toBe(200);
    const html = outcome!.body;
    const t = toolsText(lang);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="canonical" href="https://www.micronshub.eu${toolPath(lang, id)}"`);
    expect(html.match(/hreflang="[a-z-]+" href="https:\/\/www\.micronshub\.eu\/[a-z]{2}\/tools\//g)).toHaveLength(15);
    expect(html).toContain(`<h2>${t.ui.formula}</h2>`);
    expect(html).toContain(t.ui.source);
    for (const s of TOOLS[id].sources) if (s.url) expect(html).toContain(s.url);
    for (const part of runTool(TOOLS[id], initialValues(TOOLS[id]), [], t, lang)!) expect(html).toContain(`<dd>${part.value}</dd>`);
    expect(html).toContain(`href="${localizedPath(lang, 'quote')}"`);
    expect(html).toContain(`<li><a href="${toolsIndexPath(lang)}">${t.ui.nav}</a></li>`);
    expect(html).toContain(`<meta name="mh-tools" content="${FREE.join(' ')}" />`);
    // the tool without rates is nowhere
    expect(html).not.toContain(TOOL_SLUGS['laser-cutting-cost'][lang]);
    if (lang !== 'en') expect(withoutNames(html.slice(html.indexOf('<h1'), html.indexOf('class="tool-notes"')))).not.toMatch(/\d\.\d/);
  });

  it('the index lists the live tools only, and other pages link to it', async () => {
    const { outcome } = await runWorker('/de/tools', { flags: flagKv(['sheet-weight']) });
    expect(outcome!.body).toContain(toolPath('de', 'sheet-weight'));
    expect(outcome!.body).not.toContain(toolPath('de', 'thread-chart'));
    const other = await runWorker('/de/materials', { flags: flagKv(['sheet-weight']) });
    expect(other.outcome!.body).toContain('<li><a href="/de/tools">Rechner</a></li>');
  });

  it('the cost estimate says that it is a range and not an offer', () => {
    for (const lang of LANGUAGES) {
      const rate = [{ material: 'steel', thickness_from_mm: 0, thickness_to_mm: 6, low_eur_per_m2: 100, high_eur_per_m2: 200, minimum_order_eur: null }];
      const values = initialValues(TOOLS['laser-cutting-cost'], rate);
      const range = runTool(TOOLS['laser-cutting-cost'], values, rate, toolsText(lang), lang)!.find((o) => o.main)!.value;
      expect(range).toMatch(/120.*240.*EUR/); // 0.4 m x 0.3 m x 10 = 1.2 m2
      expect(runTool(TOOLS['laser-cutting-cost'], values, [], toolsText(lang), lang)).toBeNull();
    }
  });
});

describe('the cost estimate opens with a result, whatever the rates cover', () => {
  const rate = (o: object) => ({ material: 'steel', thickness_from_mm: 0, thickness_to_mm: 6, low_eur_per_m2: 100, high_eur_per_m2: 200, minimum_order_eur: null, ...o });
  const en = toolsText('en');
  const def = TOOLS['laser-cutting-cost'];
  it.each([
    [[rate({})], 'steel', 2],
    [[rate({ thickness_from_mm: 3 })], 'steel', 6],
    [[rate({ thickness_from_mm: 2, thickness_to_mm: 10 })], 'steel', 10], // the lower end is not part of a range
    [[rate({ thickness_from_mm: 20, thickness_to_mm: 80 })], 'steel', 50],
    [[rate({ material: 'aluminium' }), rate({ material: 'titanium', thickness_from_mm: 4, thickness_to_mm: 4.5 })], 'titanium', 4.5],
  ])('%j', (rates_, material, thickness_mm) => {
    const values = initialValues(def, rates_);
    expect(values).toMatchObject({ material, thickness_mm });
    expect(runTool(def, values, rates_, en, 'en')).toHaveLength(2);
  });

  it('a thickness without a rate is a marked value, and the ranges with a rate are named', () => {
    const rates_ = [rate({ thickness_to_mm: 3 }), rate({ thickness_from_mm: 3, thickness_to_mm: 4 }), rate({ thickness_from_mm: 5, thickness_to_mm: 80 })];
    const values = { ...initialValues(def, rates_), thickness_mm: 4.5 };
    expect(invalidInputs(def, values, rates_)).toEqual(['thickness_mm']);
    const input = def.inputs.find((i) => i.id === 'thickness_mm') as Extract<(typeof def.inputs)[number], { kind: 'number' }>;
    expect(printRange(input, values, rates_, en, 'en')).toBe('0.1 to 4, 5.1 to 50 mm');
    expect(printRange(TOOLS['bend-allowance'].inputs[0] as typeof input, {}, [], toolsText('de'), 'de')).toMatch(/^0,3 .* 20 mm$/);
  });

  it('the page carries the rates, other pages do not', async () => {
    const o = { flags: flagKv([...TOOL_IDS]) };
    await tools(o.flags, rates([RATE])); // the isolate keeps the rates for the pages below
    expect(toolsHead({ live: [], rates: [], failed: false, drawingCheck: false, bendData: false, replacementParts: false, supplierForm: false, designOffices: false }, true)).toBe('');
    const html = (await runWorker(toolPath('en', 'laser-cutting-cost'), o)).outcome!.body;
    const content = /<meta name="mh-tool-rates" content="([^"]*)"/.exec(html)![1].replace(/&quot;/g, '"');
    expect(JSON.parse(content)).toEqual([rate({})]);
    expect(html).toContain('<dd>120 to 240 EUR</dd>');
    expect((await runWorker('/en/materials', o)).outcome!.body).not.toContain('mh-tool-rates');
  });
});

describe('the materials table and the price range', () => {
  const flags = () => {
    const kv = new MemoryKV();
    for (const key of Object.values(OWN_FLAGS)) kv.store.set(key, JSON.stringify({ enabled: true, value: {} }));
    return kv;
  };
  it.each([...LANGUAGES])('%s', async (lang: Lang) => {
    const t = toolsText(lang);
    const kv = flags();
    await tools(kv, rates(OWN_RATES));
    const table = (await runWorker(toolPath(lang, 'materials-table'), { flags: kv })).outcome!;
    expect(table.status).toBe(200);
    for (const m of LIST_MATERIALS) expect(table.body).toContain(`<th scope="row">${m.en}</th>`);
    expect(table.body).toContain('<dd>2026-12-01</dd>');
    const range = (await runWorker(toolPath(lang, 'price-range'), { flags: kv })).outcome!;
    expect(range.status).toBe(200);
    // 100 x 60 x 20 mm x 2.7 g/cm3 x 10 = 3.24 kg: 100 + 32.4 and 200 + 64.8
    expect(range.body).toContain(`<dd>${t.ui.range.replace('{from}', '132').replace('{to}', '265')} EUR</dd>`);
    expect(range.body).toContain(`<p>${t.ui.notOffer}</p>`);
    expect(range.body).toContain(t.ui.quote);
    // neither names the calculators, which are off
    expect(range.body).not.toContain(TOOL_SLUGS['price-break'][lang]);
  });

  it('a material without a density (42CrMo4) has a price by weight only', () => {
    const list = [toolRateOfRow({ ...OWN_RATES[0], material: '42crmo4' })!, toolRateOfRow(OWN_RATES[0])!];
    const def = TOOLS['price-range'];
    // alone it is enough for the page, which then opens with the weight
    const only = initialValues(def, [list[0]]);
    expect(only).toMatchObject({ material: '42crmo4', price_basis: 'by_weight' });
    expect(runTool(def, { ...only, raw_weight_kg: 1.5 }, [list[0]], toolsText('en'), 'en')!.find((o) => o.main)!.value).toBe('250 to 500 EUR'); // 100 + 10 x 1.5 x 10, 200 + 10 x 1.5 x 20
    expect(invalidInputs(def, { ...only, price_basis: 'by_size' }, [list[0]])).toEqual(['price_basis']);
    const basis = def.inputs.find((i) => i.id === 'price_basis') as Extract<(typeof def.inputs)[number], { kind: 'choice' }>;
    expect(basis.options(list, { material: '6082' })).toEqual(['by_size', 'by_weight']);
    for (const m of LIST_MATERIALS) expect(toolRateOfRow({ ...OWN_RATES[0], material: m.id }), m.id).not.toBeNull();
  });

  it('a finish the material cannot have is no choice', () => {
    const list = OWN_RATES.map((r) => toolRateOfRow(r)!);
    const finish = TOOLS['price-range'].inputs.find((i) => i.id === 'price_finish') as Extract<(typeof TOOLS)[ToolId]['inputs'][number], { kind: 'choice' }>;
    expect(finish.options(list, { material: '6082' })).toEqual(['no_finish', 'anodizing']);
    expect(finish.options(list, { material: '1.4301' })).toEqual(['no_finish']);
  });
});

describe('the calculator below an article', () => {
  const row = { title: 'T', content: '<p>x</p>', featuredImage: null, featuredImageAlt: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', blogIndexPath: '/en/blog' };
  it('every article names one tool of the list', () => {
    expect(Object.keys(ARTICLE_TOOLS).length).toBeGreaterThan(20);
    for (const [article, tool] of Object.entries(ARTICLE_TOOLS)) {
      expect(article).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
      expect(TOOL_IDS).toContain(tool);
    }
  });
  it('one line in the block below the article while its tool is live, else the same HTML', () => {
    const [article, tool] = Object.entries(ARTICLE_TOOLS)[0];
    for (const lang of LANGUAGES) {
      const plain = renderArticleFromRow({ ...row, lang, translationId: article });
      expect(renderArticleFromRow({ ...row, lang, translationId: article, tool: articleToolLink(lang, article, []) })).toBe(plain);
      const html = renderArticleFromRow({ ...row, lang, translationId: article, tool: articleToolLink(lang, article, [tool]) });
      const line = `<p class="article-services">${toolsText(lang).ui.article}: <a href="${toolPath(lang, tool)}">${toolsText(lang).tools[tool].name}</a></p>`;
      expect(html.split(line)).toHaveLength(2);
      expect(html.indexOf(line)).toBeGreaterThan(html.indexOf('article-cta'));
    }
    expect(articleToolLink('en', '00000000-0000-4000-8000-000000000000', TOOL_IDS)).toBeNull();
    expect(articleToolLink('en', null, TOOL_IDS)).toBeNull();
  });
});

describe('small parts', () => {
  const main = (id: ToolId, change: object, r: Parameters<typeof runTool>[2] = [], lang: Lang = 'en') =>
    runTool(TOOLS[id], { ...initialValues(TOOLS[id], r), ...change }, r, toolsText(lang), lang)!.map((x) => x.value);
  it('never show zero', () => {
    expect(main('sheet-weight', { material: 'aluminium-6082', length_mm: 10, width_mm: 5, thickness_mm: 0.5 }, [], 'de').slice(0, 2)).toEqual(['0,0675 g', '0,0675 g']);
    expect(main('sheet-weight', { length_mm: 100, width_mm: 100, thickness_mm: 1, quantity_pcs: 5 }).slice(0, 2)).toEqual(['78.5 g', '0.393 kg']);
    const r = [{ material: 'steel', thickness_from_mm: 0, thickness_to_mm: 6, low_eur_per_m2: 10, high_eur_per_m2: 20, minimum_order_eur: null }];
    expect(main('laser-cutting-cost', { length_mm: 100, width_mm: 100, quantity_pcs: 1 }, r)).toEqual(['0.10 to 0.20 EUR', '0.01 m²']);
    expect(main('laser-cutting-cost', { length_mm: 1, width_mm: 1, quantity_pcs: 1 }, r)).toEqual(['0.01 to 0.01 EUR', '0.000001 m²']);
    expect(main('laser-cutting-cost', {}, r)).toEqual(['12 to 24 EUR', '1.2 m²']);
  });
});

describe('texts', () => {
  const shape = (x: unknown): unknown => (Array.isArray(x) ? x.map(shape) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, shape(v)])) : typeof x);
  it.each([...LANGUAGES])('%s has every text of English, short enough for a search result', (lang: Lang) => {
    const t = toolsText(lang);
    expect(shape(t)).toEqual(shape(toolsText('en')));
    for (const id of TOOL_IDS) {
      expect(t.tools[id].title.length, id).toBeLessThanOrEqual(50);
      expect(t.tools[id].description.length, id).toBeLessThanOrEqual(160);
      expect(t.tools[id].charts).toHaveLength(TOOLS[id].charts(initialValues(TOOLS[id]), []).length);
      for (const f of [...TOOLS[id].inputs, ...TOOLS[id].outputs]) expect(t.labels[f.id], `${id} ${f.id}`).toBeTruthy();
      expect(t.tools[id].notes, id).toHaveLength(toolsText('en').tools[id].notes.length);
      const words = TOOLS[id].inputs.flatMap((i) => (i.kind === 'choice' && i.word ? i.options([], initialValues(TOOLS[id])).filter((v) => !i.label || i.label(v) === v) : []));
      for (const chart of TOOLS[id].charts(initialValues(TOOLS[id]), [])) {
        for (const h of chart.headers) if ('label' in h) expect(t.labels[h.label] ?? t.words[h.label], `${id} ${h.label}`).toBeTruthy();
        for (const c of chart.rows.flat()) if (typeof c === 'object' && 'words' in c) words.push(...c.words);
      }
      for (const w of words) expect(t.words[w] ?? t.families[w as keyof typeof t.families], `${id} ${w}`).toBeTruthy();
      if (lang !== 'en') expect(withoutNames(JSON.stringify(t.tools[id]))).not.toMatch(/\d\.\d/);
    }
    expect(t.ui.range).toMatch(/\{from\}.*\{to\}/);
  });

  it('the ISO 2768 calculator says as the rest of the site does that the edition of its values has been replaced', () => {
    for (const lang of LANGUAGES) {
      const [note, ...more] = toolsText(lang).tools['general-tolerances'].notes.filter((n) => n.startsWith(STANDARDS_LABELS[lang].iso2768));
      expect(note?.slice(STANDARDS_LABELS[lang].iso2768.length), lang).toContain('1989');
      expect(more, lang).toEqual([]);
    }
  });

  it('numbers: decimal comma except in English, a real minus sign, no lost trailing digits', () => {
    expect([formatNumber('en', 2.5, 2), formatNumber('de', 2.5, 2), formatNumber('fr', -21, 1, { trim: true }), formatNumber('en', 21, 0, { signed: true })]).toEqual(['2.50', '2,50', '−21', '+21']);
    expect([formatNumber('en', 100, 0, { trim: true }), formatNumber('en', -0.001, 2), formatNumber('en', 1.005, 2)]).toEqual(['100', '0.00', '1.01']);
  });

  it('a value out of range is named, and nothing is calculated', () => {
    const def = TOOLS['sheet-weight'];
    const values = { ...initialValues(def), quantity_pcs: 1.5, length_mm: NaN };
    expect(invalidInputs(def, values)).toEqual(['length_mm', 'quantity_pcs']);
    expect(runTool(TOOLS['sheet-weight'], values, [], toolsText('en'), 'en')).toBeNull();
  });
});
