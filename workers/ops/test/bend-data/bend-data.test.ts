// The bend data in microns-ops (roadmap WP 10.5): the chart in every language, 404 while off or an example, the switch
// that refuses an example, and the sitemap. Example numbers only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bendDataText } from '../../../../middleware/bend-data/i18n';
import { bendDataPath } from '../../../../middleware/bend-data/slugs';
import { bendTable } from '../../../../middleware/bend-data/view';
import { LANGUAGES } from '../../../../middleware/types';
import { FLAG_REGISTRY } from '../../../shared/src/flags/registry';
import { testBendData, testRule } from '../../../shared/test/helpers/bend-data';
import { chartWidths, renderBendChart } from '../../src/bend-data/pdf';
import { liveTools } from '../../src/content/live-tools';
import { buildSitemapXml } from '../../src/content/sitemap-xml';
import type { Db } from '../../src/db/postgrest';
import { FLAG_DATA_FILES } from '../../src/flags/data-files';
import { missingNeeds } from '../../src/flags/needs';
import { CELL_PAD, contentBox, createDocument, MM, TABLE_SIZE, wrapText } from '../../src/pdf/layout';
import { handleBendChart } from '../../src/routes/bend-data';
import { agentBindings, FakeKV } from '../helpers/agent-env';
import { opsCall, opsEnv } from '../helpers/ops';
import { pdfText } from '../helpers/pdf-text';

const file = vi.hoisted(() => ({ real: false, data: null as unknown }));
vi.mock('../../../../middleware/bend-data/source', async (original) => {
  const real = await original<typeof import('../../../../middleware/bend-data/source')>();
  return { bendData: () => (file.real ? real.bendData() : file.data) };
});
const data = testBendData();
const envWith = (enabled: boolean | null) => {
  const kv = new FakeKV();
  if (enabled !== null) kv.setJson('site.bend_data', { enabled, mode: 'auto', value: {}, rev: 2 });
  return opsEnv(agentBindings({ FLAGS: kv as unknown as KVNamespace }));
};
const db = { select: async () => [] } as unknown as Db;
const call = opsCall({ endpoint: 'bend-data', action: 'chart', functionUrl: '/api/bend-data' });
const ask = (env: ReturnType<typeof envWith>, query = '?lang=de', o: Partial<typeof call> = {}) => handleBendChart(new Request(`https://x/api/bend-data${query}`), env, { ...call, ...o });
beforeEach(() => {
  Object.assign(file, { real: false, data });
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('the chart', () => {
  const squeeze = (s: string) => s.replace(/\s+/g, '');
  it.each([...LANGUAGES])('%s: every value, name, version, date and address', async (lang) => {
    const bytes = await renderBendChart(lang, data);
    const text = squeeze(await pdfText(bytes));
    const t = bendDataText(lang);
    for (const s of [data.name, data.date, `https://www.micronshub.eu${bendDataPath(lang)}`, t.ui.h1, ...t.notes.slice(0, -1), ...bendTable(lang, data, t).rows.flat().filter((v) => v !== '–')]) expect(text).toContain(squeeze(s));
    expect(text).not.toContain('IBAN');
    expect(await renderBendChart(lang, data)).toEqual(bytes);
  });
  it('breaks no word of a column head and fits the sheet in any language', async () => {
    const c = await createDocument({ title: 'x', date: new Date(0) });
    for (const lang of LANGUAGES) {
      const { headers, rows } = bendTable(lang, data, bendDataText(lang));
      const widths = chartWidths(c, headers, rows).map((w) => w * MM);
      expect(widths.reduce((a, b) => a + b, 0), lang).toBeCloseTo(contentBox().width, 3);
      headers.forEach((h, i) => expect(wrapText(c.fonts.bold, h, TABLE_SIZE, widths[i] - 2 * CELL_PAD).join(' '), lang).toBe(h));
    }
  });
  it('a long list runs over several pages', async () => {
    const rules = Array.from({ length: 120 }, (_, i) => testRule({ thickness_mm: Number((1 + i / 100).toFixed(2)) }));
    const text = squeeze(await pdfText(await renderBendChart('en', testBendData({ rules }))));
    for (const s of ['1.01', '2.19']) expect(text).toContain(s);
  });
});

describe('the route', () => {
  it('200 while live, 404 otherwise', async () => {
    const live = await ask(envWith(true));
    expect([live.status, live.headers.get('content-type')]).toEqual([200, 'application/pdf']);
    for (const res of [ask(envWith(false)), ask(envWith(null)), ask(envWith(true), '?lang=xx'), ask(envWith(true), ''), ask(envWith(true), '?lang=de', { endpoint: 'chat' })]) expect((await res).status).toBe(404);
    file.real = true;
    expect((await ask(envWith(true))).status).toBe(404);
  });
});

describe('the switch', () => {
  it('needs the file, which is not ready while it is an example', async () => {
    const spec = FLAG_REGISTRY['site.bend_data'];
    expect(spec).toMatchObject({ edit: true, needs: [{ kind: 'data_file', file: 'data/bend-rules.json' }] });
    const missing = (dataFiles?: Record<string, unknown>) => missingNeeds(spec, {}, { env: {}, db, ...(dataFiles ? { dataFiles } : {}) });
    expect(await missing({ 'data/bend-rules.json': data })).toEqual([]);
    for (const bad of [null, { ...data, status: 'example' }]) expect(await missing({ 'data/bend-rules.json': bad })).toHaveLength(1);
    const real = await vi.importActual<typeof import('../../../../middleware/bend-data/source')>('../../../../middleware/bend-data/source');
    if (real.bendData() === null) expect(await missing({ 'data/bend-rules.json': real.bendData() })).toHaveLength(1);
    expect(Object.keys(FLAG_DATA_FILES)).toEqual(['data/bend-rules.json']);
  });
});

describe('the sitemap', () => {
  const base = { siteUrl: 'https://www.micronshub.eu', today: '2026-12-25' };
  it('lists the page in 14 languages with the date of the values, only while it is live', async () => {
    const live = await liveTools(envWith(true), db);
    expect(live).toEqual(['bend-data']);
    const none = buildSitemapXml([], base);
    const one = buildSitemapXml([], { ...base, tools: live });
    expect([one.urls - none.urls, one.materialUrls - none.materialUrls]).toEqual([14, 14]);
    for (const l of LANGUAGES) expect(one.xml).toContain(`<loc>https://www.micronshub.eu${bendDataPath(l)}</loc>`);
    expect(one.xml).toContain('<lastmod>2026-12-24</lastmod>');
    expect(one.xml).not.toContain('/en/tools</loc>');
    expect(await liveTools(envWith(false), db)).toEqual([]);
    file.real = true;
    expect(await liveTools(envWith(true), db)).toEqual([]);
    expect(buildSitemapXml([], { ...base, tools: ['bend-data'] }).xml).toBe(none.xml);
  });
});
