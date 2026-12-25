// Calculator pages (roadmap WP 7.6) in the Worker: 404 while the flag is off or a tool is not live, the pages of every
// language when it is live (one H1, formula, source, example result, canonical, hreflang), the menu link, the endpoint
// GET /api/tools, and the texts of the 14 languages against the registry.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { localizedPath } from '../../../middleware/slugs';
import { TOOLS } from '../../../middleware/tools/registry';
import { toolsText } from '../../../middleware/tools/i18n';
import { effectiveLive, TOOL_IDS, TOOL_SLUGS, toolPath, toolsIndexPath, translateToolPath, type ToolId } from '../../../middleware/tools/slugs';
import { formatNumber, initialValues, invalidInputs, printRange, runTool } from '../../../middleware/tools/view';
import { FLAG_REGISTRY } from '../../shared/src/flags/registry';
import { parseRoute } from '../src/seo/handler';
import { handleTools, resetToolRates, toolsHead } from '../src/tools';
import { MemoryKV } from './helpers/kv';
import { AssetsStub, firstDiff, makeEnv, runMiddleware, runWorker } from './helpers/seo-harness';

const RATE = { material: 'steel', thickness_from_mm: 0, thickness_to_mm: 6, low_eur_per_unit: 100, high_eur_per_unit: 200, minimum_order_eur: null }; // made up
const FREE: ToolId[] = ['bend-allowance', 'sheet-weight', 'fits-tolerances', 'thread-chart'];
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
  it('one address per tool and language, 70 in all, that only its own language resolves', () => {
    const all = TOOL_IDS.flatMap((id) => LANGUAGES.map((l) => toolPath(l, id)));
    expect(new Set(all).size).toBe(70);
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
    expect([...FLAG_REGISTRY['site.calculators'].settings[0].options]).toEqual([...TOOL_IDS]);
    expect(Object.keys(TOOLS)).toEqual([...TOOL_IDS]);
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
    expect(on.body.live).toEqual([...TOOL_IDS]);
    expect(on.body.rates).toEqual([{ material: 'steel', thickness_from_mm: 0, thickness_to_mm: 6, low_eur_per_m2: 100, high_eur_per_m2: 200, minimum_order_eur: null }]);
    expect(on.cache).toBe('public, max-age=60');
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
    for (const part of runTool(id, initialValues(TOOLS[id]), [], t, lang)!) expect(html).toContain(`<dd>${part.value}</dd>`);
    expect(html).toContain(`href="${localizedPath(lang, 'quote')}"`);
    expect(html).toContain(`<li><a href="${toolsIndexPath(lang)}">${t.ui.nav}</a></li>`);
    expect(html).toContain(`<meta name="mh-tools" content="${FREE.join(' ')}" />`);
    // the tool without rates is nowhere
    expect(html).not.toContain(TOOL_SLUGS['laser-cutting-cost'][lang]);
    if (lang !== 'en') expect(html.slice(html.indexOf('<h1'), html.indexOf('class="tool-notes"')).replace(/<a [^>]*>|1\.4\d{3}/g, '')).not.toMatch(/\d\.\d/);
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
      const range = runTool('laser-cutting-cost', values, rate, toolsText(lang), lang)!.find((o) => o.main)!.value;
      expect(range).toMatch(/120.*240.*EUR/); // 0.4 m x 0.3 m x 10 = 1.2 m2
      expect(runTool('laser-cutting-cost', values, [], toolsText(lang), lang)).toBeNull();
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
    expect(runTool(def.id, values, rates_, en, 'en')).toHaveLength(2);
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
    expect(toolsHead({ live: [], rates: [], failed: false, drawingCheck: false }, true)).toBe('');
    const html = (await runWorker(toolPath('en', 'laser-cutting-cost'), o)).outcome!.body;
    const content = /<meta name="mh-tool-rates" content="([^"]*)"/.exec(html)![1].replace(/&quot;/g, '"');
    expect(JSON.parse(content)).toEqual([rate({})]);
    expect(html).toContain('<dd>120 to 240 EUR</dd>');
    expect((await runWorker('/en/materials', o)).outcome!.body).not.toContain('mh-tool-rates');
  });
});

describe('small parts', () => {
  const main = (id: ToolId, change: object, r: Parameters<typeof runTool>[2] = [], lang: Lang = 'en') =>
    runTool(id, { ...initialValues(TOOLS[id], r), ...change }, r, toolsText(lang), lang)!.map((x) => x.value);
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
      if (lang !== 'en') expect(JSON.stringify(t.tools[id])).not.toMatch(/\d\.\d/);
    }
    expect(t.ui.range).toMatch(/\{from\}.*\{to\}/);
  });

  it('numbers: decimal comma except in English, a real minus sign, no lost trailing digits', () => {
    expect([formatNumber('en', 2.5, 2), formatNumber('de', 2.5, 2), formatNumber('fr', -21, 1, { trim: true }), formatNumber('en', 21, 0, { signed: true })]).toEqual(['2.50', '2,50', '−21', '+21']);
    expect([formatNumber('en', 100, 0, { trim: true }), formatNumber('en', -0.001, 2), formatNumber('en', 1.005, 2)]).toEqual(['100', '0.00', '1.01']);
  });

  it('a value out of range is named, and nothing is calculated', () => {
    const def = TOOLS['sheet-weight'];
    const values = { ...initialValues(def), quantity_pcs: 1.5, length_mm: NaN };
    expect(invalidInputs(def, values)).toEqual(['length_mm', 'quantity_pcs']);
    expect(runTool('sheet-weight', values, [], toolsText('en'), 'en')).toBeNull();
  });
});
