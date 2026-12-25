// The bend data page and its downloads in the Worker (roadmap WP 10.5): 404 while the flag is off, 404 with the flag on
// while the source file is an example, unchanged other pages, every language, the files. Example numbers only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bendDataText } from '../../../middleware/bend-data/i18n';
import { bendFileNames, bendFile } from '../../../middleware/bend-data/files';
import { chartName } from '../../../middleware/bend-data/names';
import { bendDataPath, translateBendDataPath } from '../../../middleware/bend-data/slugs';
import { localizedPath } from '../../../middleware/slugs';
import { TOOL_IDS, toolPath, toolsIndexPath } from '../../../middleware/tools/slugs';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import type { OpsCall } from '../../shared/src/http/rpc';
import { testBendData } from '../../shared/test/helpers/bend-data';
import type { Env } from '../src/env';
import worker from '../src/index';
import { parseRoute } from '../src/seo/handler';
import { installUpstream } from './gate-support';
import { MemoryKV, TestContext } from './helpers/kv';
import { firstDiff, runWorker } from './helpers/seo-harness';

const file = vi.hoisted(() => ({ real: false, data: null as unknown }));
vi.mock('../../../middleware/bend-data/source', async (original) => {
  const real = await original<typeof import('../../../middleware/bend-data/source')>();
  return { bendData: () => (file.real ? real.bendData() : file.data) };
});

const data = testBendData();
const flags = (enabled = true, more: Record<string, unknown> = {}) => {
  const kv = new MemoryKV();
  kv.store.set('site.bend_data', JSON.stringify({ enabled, value: {} }));
  for (const [k, v] of Object.entries(more)) kv.store.set(k, JSON.stringify(v));
  return kv;
};
let calls: Array<{ url: string; call: OpsCall }>;
let chart: () => Response;
const ask = (path: string, kv: MemoryKV, init: RequestInit = {}): Promise<Response> => worker.fetch(new Request(`https://www.micronshub.eu${path}`, init), {
  SITE_ORIGIN: 'https://www.micronshub.eu', API_FORWARD_ORIGIN: 'https://forward.example.test', FLAGS: kv.asBinding(),
  OPS: { handle: async (r: Request, call: OpsCall) => { calls.push({ url: r.url, call }); return chart(); } },
} as unknown as Env, new TestContext() as unknown as ExecutionContext);
const files = (): string[] => [...bendFileNames(data), chartName('de')].map((n) => `/api/bend-data/${n}`);

beforeEach(async () => {
  Object.assign(file, { real: false, data });
  calls = [];
  chart = () => new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } });
  await installUpstream();
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('has an address of its own in every language', () => {
  expect(new Set([...LANGUAGES.map(bendDataPath), ...LANGUAGES.flatMap((l) => TOOL_IDS.map((id) => toolPath(l, id)))]).size).toBe(14 + 14 * TOOL_IDS.length);
  for (const lang of LANGUAGES) {
    expect(parseRoute(bendDataPath(lang))).toMatchObject({ lang, type: 'bend-data' });
    expect(translateBendDataPath(bendDataPath('de'), lang)).toBe(bendDataPath(lang));
  }
  expect(parseRoute('/en/tools/biegedaten-cad')).toBeNull();
});

describe.each([['flag missing', false, null], ['flag off', false, false], ['flag on, but the file is an example', true, true]])('%s', (_, real, on) => {
  const kv = () => (on === null ? new MemoryKV() : flags(on));
  beforeEach(() => { file.real = real; });

  it('404 with noindex in every language, no value in it', async () => {
    for (const lang of LANGUAGES) {
      const { outcome } = await runWorker(bendDataPath(lang), { emptyForUnknown: true, flags: kv() });
      expect(outcome?.status, lang).toBe(404);
      expect(outcome?.body).toContain('content="noindex"');
      expect(outcome?.body).not.toMatch(/EXAMPLE STEEL|mh-bend/);
      expect(outcome?.body).not.toContain(bendDataText(lang).ui.h1);
    }
  });

  it('the downloads answer 404 without a value; nothing asks microns-ops', async () => {
    for (const path of [...files(), '/api/bend-data/microns-hub-solidworks-example-steel.xlsx', '/api/bend-data/x', '/api/bend-data/']) {
      const res = await ask(path, kv());
      expect(res.status, path).toBe(404);
      expect(await res.json()).toEqual({ error: 'not_found' });
    }
    expect(calls).toEqual([]);
  });

  it('other pages are the same byte for byte', async () => {
    for (const path of ['/en', '/de/materials']) expect(firstDiff((await runWorker(path, { flags: kv() })).outcome!.body, (await runWorker(path)).outcome!.body)).toBeNull();
  });
});

it('a failed flag read: the page answers 503 and other pages stay as they are; an example is a 404 even then', async () => {
  const kv = flags();
  kv.failGet = true;
  expect((await runWorker(bendDataPath('en'), { flags: kv })).result?.status).toBe(503);
  expect((await ask(files()[0], kv)).status).toBe(503);
  file.real = true;
  expect((await ask(files()[0], kv)).status).toBe(404);
  expect((await runWorker(bendDataPath('en'), { flags: kv, emptyForUnknown: true })).outcome?.status).toBe(404);
});

describe('on', () => {
  it.each([...LANGUAGES])('%s: one H1, canonical, hreflang, every value, every file, the values for React', async (lang) => {
    const { outcome } = await runWorker(bendDataPath(lang), { flags: flags() });
    expect(outcome?.status).toBe(200);
    const html = outcome!.body;
    const plain = html.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const t = bendDataText(lang);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="canonical" href="https://www.micronshub.eu${bendDataPath(lang)}"`);
    for (const l of LANGUAGES) expect(html).toContain(`href="https://www.micronshub.eu${bendDataPath(l)}"`);
    for (const s of [t.ui.solidworks, t.ui.inventor, t.ui.freecad, ...t.notes, ...Object.values(t.columns)]) expect(plain).toContain(s);
    for (const name of [...bendFileNames(data), chartName(lang)]) expect(html).toContain(`href="/api/bend-data/${name}"`);
    expect(html).toContain(lang === 'en' ? '<td>3.57</td>' : '<td>3,57</td>');
    expect(html).toContain(`href="${localizedPath(lang, 'quote')}"`);
    expect(html).toContain('<meta name="mh-bend-data" content="on" />');
    expect(JSON.parse(/<meta name="mh-bend-rules" content="([^"]*)"/.exec(html)![1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'))).toEqual(data);
  });

  it('menu link and index; the calculator is linked only while it is live', async () => {
    const html = (await runWorker('/de/materials', { flags: flags() })).outcome!.body;
    expect(html).toContain(`href="${bendDataPath('de')}"`);
    expect(html).not.toContain('mh-bend-rules');
    expect(html).not.toContain(`href="${toolsIndexPath('de')}"`);
    const calculators = { 'site.calculators': { enabled: true, value: { live: ['bend-allowance'] } } };
    expect((await runWorker('/de/tools', { flags: flags(true, calculators) })).outcome!.body).toContain(bendDataText('de').ui.lead);
    const link = `<a href="${toolPath('de', 'bend-allowance')}">${bendDataText('de').ui.calculator}`;
    expect((await runWorker(bendDataPath('de'), { flags: flags(true, calculators) })).outcome!.body).toContain(link);
    expect((await runWorker(bendDataPath('de'), { flags: flags() })).outcome!.body).not.toContain(link);
  });

  it('the downloads: the generated bytes, a name with the version, not indexed, no CORS', async () => {
    for (const name of bendFileNames(data)) {
      const res = await ask(`/api/bend-data/${name}`, flags());
      expect(res.status).toBe(200);
      const made = bendFile(data, name)!;
      expect(res.headers.get('content-type')).toBe(made.type);
      expect(res.headers.get('content-disposition')).toBe(`attachment; filename="${name.replace('.', '-v3.')}"`);
      expect(res.headers.get('x-robots-tag')).toBe('noindex');
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(typeof made.body === 'string' ? new TextEncoder().encode(made.body) : made.body);
    }
    expect(calls).toEqual([]);
    const head = await ask(files()[0], flags(), { method: 'HEAD' });
    expect([head.status, await head.text()]).toEqual([200, '']);
    expect((await ask(files()[0], flags(), { method: 'POST' })).status).toBe(405);
    for (const x of ['x', 'microns-hub-bend-chart-xx.pdf', '']) expect((await ask(`/api/bend-data/${x}`, flags())).status).toBe(404);
  });

  it('the chart comes from microns-ops; a failure is a 503 without details', async () => {
    const res = await ask(files().at(-1)!, flags());
    expect([res.status, res.headers.get('content-type'), await res.text()]).toEqual([200, 'application/pdf', '%PDF-1.7']);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/api\/bend-data\?lang=de$/);
    expect(calls[0].call).toMatchObject({ endpoint: 'bend-data', principal: { class: 'ANON' } });
    chart = () => new Response('secret reason', { status: 500 });
    const failed = await ask(files().at(-1)!, flags());
    expect([failed.status, await failed.json()]).toEqual([503, { error: 'unavailable' }]);
  });
});

describe('texts', () => {
  const shape = (x: unknown): unknown => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, shape(v)])) : typeof x);
  it.each([...LANGUAGES])('%s has every text and names no tolerance', (lang: Lang) => {
    const t = bendDataText(lang);
    expect(shape(t)).toEqual(shape(bendDataText('en')));
    const all = Object.values(t).flatMap((g) => Object.values(g as Record<string, string>));
    for (const s of all) expect(s.trim()).not.toBe('');
    expect(t.ui.title.length).toBeLessThanOrEqual(52);
    expect(t.ui.description.length).toBeLessThanOrEqual(160);
    expect(t.ui.version).toMatch(/\{version\}.*\{date\}/);
    expect(all.join(' ')).not.toMatch(/tol[eé]ran|toleran|tűrés|±|ISO 2768/i);
    if (lang !== 'en') expect(t.notes.filter((s) => bendDataText('en').notes.includes(s))).toEqual([]);
  });
});
