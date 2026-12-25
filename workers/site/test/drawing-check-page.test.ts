// The page of the free drawing check (roadmap WP 10.1) in the Worker: 404 while off, unchanged other pages, the page in
// every language, the menu link, and the texts of the 14 languages.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawingCheckText } from '../../../middleware/drawing-check/i18n';
import { drawingCheckPath, translateDrawingCheckPath } from '../../../middleware/drawing-check/slugs';
import { shownResult } from '../../../middleware/drawing-check/view';
import { localizedPath } from '../../../middleware/slugs';
import { TOOL_IDS, toolPath, toolsIndexPath } from '../../../middleware/tools/slugs';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { MISSING_CODES, PRICE_CODES } from '../../shared/src/business/drawing-check';
import { parseRoute } from '../src/seo/handler';
import { MemoryKV } from './helpers/kv';
import { firstDiff, runMiddleware, runWorker } from './helpers/seo-harness';

const flags = (enabled = true) => {
  const kv = new MemoryKV();
  kv.store.set('site.drawing_check', JSON.stringify({ enabled, value: { max_checks_per_ip_day: 5 } }));
  return kv;
};
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('has an address of its own in every language, beside the calculators', () => {
  const all = LANGUAGES.map(drawingCheckPath);
  expect(new Set([...all, ...LANGUAGES.flatMap((l) => TOOL_IDS.map((id) => toolPath(l, id)))]).size).toBe(14 + 14 * TOOL_IDS.length);
  for (const lang of LANGUAGES) {
    expect(parseRoute(drawingCheckPath(lang))).toMatchObject({ lang, type: 'drawing-check' });
    expect(translateDrawingCheckPath(drawingCheckPath('de'), lang)).toBe(drawingCheckPath(lang));
  }
  expect(parseRoute('/en/tools/zeichnung-pruefen')).toBeNull();
});

describe('off', () => {
  it.each([...LANGUAGES])('%s: 404 with noindex', async (lang) => {
    for (const o of [{}, { flags: flags(false) }]) {
      const { outcome } = await runWorker(drawingCheckPath(lang), { emptyForUnknown: true, ...o });
      expect(outcome?.status).toBe(404);
      expect(outcome?.body).toContain('content="noindex"');
      expect(outcome?.body).not.toContain(drawingCheckText(lang).ui.h1);
    }
    const old = (await runMiddleware(drawingCheckPath(lang), { emptyForUnknown: true })).outcome;
    expect(old === null || old.status === 404).toBe(true);
  });

  it('other pages are the same byte for byte, also after a failed read', async () => {
    const failing = flags();
    failing.failGet = true;
    for (const path of ['/en', '/de/materials']) {
      const plain = (await runWorker(path)).outcome!;
      for (const f of [flags(false), failing]) expect(firstDiff((await runWorker(path, { flags: f })).outcome!.body, plain.body)).toBeNull();
      for (const l of LANGUAGES) expect(plain.body).not.toContain(drawingCheckPath(l));
      expect(plain.body).not.toContain('mh-drawing-check');
    }
  });

  it('a failed flag read answers 503, not 404', async () => {
    const f = flags();
    f.failGet = true;
    const { result } = await runWorker(drawingCheckPath('en'), { flags: f });
    expect(result?.status).toBe(503);
  });
});

describe('on', () => {
  it.each([...LANGUAGES])('%s: one H1, canonical, hreflang, privacy, first check, every point, the normal form', async (lang) => {
    const { outcome } = await runWorker(drawingCheckPath(lang), { flags: flags() });
    expect(outcome?.status).toBe(200);
    const html = outcome!.body;
    const plain = html.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const t = drawingCheckText(lang);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="canonical" href="https://www.micronshub.eu${drawingCheckPath(lang)}"`);
    for (const l of LANGUAGES) expect(html).toContain(`href="https://www.micronshub.eu${drawingCheckPath(l)}"`);
    for (const s of [t.ui.privacy, t.ui.firstCheck, ...Object.values(t.points)]) expect(plain).toContain(s);
    expect(html).toContain(`href="${localizedPath(lang, 'quote')}"`);
    expect(html).toContain('<meta name="mh-drawing-check" content="on" />');
  });

  it('other pages link to it; the calculators stay off, and their index lists it only when it exists', async () => {
    const html = (await runWorker('/de/materials', { flags: flags() })).outcome!.body;
    expect(html).toContain(`href="${drawingCheckPath('de')}"`);
    expect(html).not.toContain(`href="${toolsIndexPath('de')}"`);
    expect((await runWorker('/de/tools', { flags: flags(), emptyForUnknown: true })).outcome?.status).toBe(404);
    const both = flags();
    both.store.set('site.calculators', JSON.stringify({ enabled: true, value: { live: ['sheet-weight'] } }));
    expect((await runWorker('/de/tools', { flags: both })).outcome!.body).toContain(drawingCheckPath('de'));
  });
});

describe('texts', () => {
  const shape = (x: unknown): unknown => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, shape(v)])) : typeof x);
  it.each([...LANGUAGES])('%s has every text; one sentence or two per point; no promise about our shop', (lang: Lang) => {
    const t = drawingCheckText(lang);
    expect(shape(t)).toEqual(shape(drawingCheckText('en')));
    expect(Object.keys(t.points).sort()).toEqual([...MISSING_CODES, ...PRICE_CODES].sort());
    for (const s of Object.values(t).flatMap((g) => Object.values(g as Record<string, string>))) expect(s.trim()).not.toBe('');
    expect(t.ui.title.length).toBeLessThanOrEqual(52);
    expect(t.ui.description.length).toBeLessThanOrEqual(160);
    // No capability, tolerance or price of Microns Hub in a point.
    expect(Object.values(t.points).join(' ')).not.toMatch(/Microns|€|\bEUR\b|\b[Oo]ur\b|\b[Uu]nser/);
    if (lang !== 'en') expect(Object.values(t.points).filter((s) => Object.values(drawingCheckText('en').points).includes(s))).toEqual([]);
  });

  it('low confidence is shown as "please check", and a read value as itself', () => {
    const t = drawingCheckText('en');
    const shown = shownResult({ is_drawing: true, read: [{ id: 'material', text: 'S235JR', state: 'check' }], missing: [{ code: 'scale', state: 'check' }, { code: 'units', state: 'sure' }], price: [], prefill: { material: null, quantity: null, thickness_mm: null, tolerance: null } }, t, 'en');
    expect(shown.read[0]).toMatchObject({ value: 'S235JR', note: t.ui.pleaseCheck });
    expect(shown.missing.map((p) => p.note ?? null)).toEqual([t.ui.pleaseCheck, null]);
  });

  it.each([...LANGUAGES])('%s: measures have the decimal sign of the page, names keep theirs', (lang: Lang) => {
    const text = ['1.4301', 'ISO 2768-m', 'ASME Y14.5', '±0,1', '±0.01 mm', 'M1.6, M8x1.25', 'Ra 1.6', '1:2.5', '1.2', '1000'];
    const none = { missing: [], price: [], prefill: { material: null, quantity: null, thickness_mm: null, tolerance: null } };
    const shown = shownResult({ is_drawing: true, read: text.map((x) => ({ id: 'views', text: x, state: 'sure' })), ...none }, drawingCheckText(lang), lang);
    const d = lang === 'en' ? '.' : ',';
    expect(shown.read.map((r) => r.value)).toEqual(['1.4301', 'ISO 2768-m', 'ASME Y14.5', `±0${d}1`, `±0${d}01 mm`, 'M1.6, M8x1.25', `Ra 1${d}6`, `1:2${d}5`, '1.2', '1000']);
  });
});
