// The page "Part no longer available?" (roadmap WP 10.7) in the Worker: 404 while off in every language, unchanged other
// pages, the page and its menu link while on, the texts of the 14 languages, and its photos at the file endpoint.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replacementText } from '../../../middleware/replacement-parts/i18n';
import { replacementPath, translateReplacementPath } from '../../../middleware/replacement-parts/slugs';
import { localizedPath } from '../../../middleware/slugs';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { parseRoute } from '../src/seo/handler';
import { MemoryKV } from './helpers/kv';
import { firstDiff, runMiddleware, runWorker } from './helpers/seo-harness';

const flags = (enabled = true) => {
  const kv = new MemoryKV();
  kv.store.set('site.replacement_parts', JSON.stringify({ enabled, value: {} }));
  return kv;
};
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('has an address of its own in every language', () => {
  expect(new Set(LANGUAGES.map(replacementPath)).size).toBe(14);
  for (const lang of LANGUAGES) {
    expect(replacementPath(lang)).toMatch(/^\/[a-z]{2}\/[a-z-]+$/);
    expect(parseRoute(replacementPath(lang))).toMatchObject({ lang, type: 'replacement-parts' });
    expect(translateReplacementPath(replacementPath('de'), lang)).toBe(replacementPath(lang));
  }
  expect(parseRoute('/en/ersatzteile-fertigen')?.type).not.toBe('replacement-parts');
  expect(translateReplacementPath('/en/services', 'de')).toBeNull();
});

describe('off', () => {
  it.each([...LANGUAGES])('%s: 404 with noindex', async (lang) => {
    for (const o of [{}, { flags: flags(false) }]) {
      const { outcome } = await runWorker(replacementPath(lang), { emptyForUnknown: true, ...o });
      expect(outcome?.status).toBe(404);
      expect(outcome?.body).toContain('content="noindex"');
      expect(outcome?.body).not.toContain(replacementText(lang).ui.lead);
    }
    const old = (await runMiddleware(replacementPath(lang), { emptyForUnknown: true })).outcome;
    expect(old === null || old.status === 404).toBe(true);
  });

  it('other pages are the same byte for byte, also after a failed read', async () => {
    const failing = flags();
    failing.failGet = true;
    for (const path of ['/en', '/de/materials']) {
      const plain = (await runWorker(path)).outcome!;
      for (const f of [flags(false), failing]) expect(firstDiff((await runWorker(path, { flags: f })).outcome!.body, plain.body)).toBeNull();
      for (const l of LANGUAGES) expect(plain.body).not.toContain(replacementPath(l));
      expect(plain.body).not.toContain('mh-replacement-parts');
    }
  });

  it('a failed flag read answers 503, not 404', async () => {
    const f = flags();
    f.failGet = true;
    expect((await runWorker(replacementPath('en'), { flags: f })).result?.status).toBe(503);
  });
});

describe('on', () => {
  it.each([...LANGUAGES])('%s: one H1, canonical, hreflang, the safety question, the limits, the quote form', async (lang) => {
    const { outcome } = await runWorker(replacementPath(lang), { flags: flags() });
    expect(outcome?.status).toBe(200);
    const html = outcome!.body;
    const plain = html.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const { ui } = replacementText(lang);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="canonical" href="https://www.micronshub.eu${replacementPath(lang)}"`);
    for (const l of LANGUAGES) expect(html).toContain(`href="https://www.micronshub.eu${replacementPath(l)}"`);
    for (const s of [ui.lead, ui.safety, ui.limit1, ui.limit2, ui.limit3]) expect(plain).toContain(s);
    expect(html).toContain(`href="${localizedPath(lang, 'quote')}"`);
    expect(html).toContain('<meta name="mh-replacement-parts" content="on" />');
  });

  it('other pages link to it, and the calculators stay off', async () => {
    const html = (await runWorker('/de/materials', { flags: flags() })).outcome!.body;
    expect(html).toContain(`href="${replacementPath('de')}"`);
    expect((await runWorker('/de/tools', { flags: flags(), emptyForUnknown: true })).outcome?.status).toBe(404);
  });
});

describe('texts', () => {
  const keys = (x: object) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Object.keys(v)]));
  it.each([...LANGUAGES])('%s has every text, no promise, no number of days, no certificate, no address', (lang: Lang) => {
    const t = replacementText(lang);
    expect(keys(t)).toEqual(keys(replacementText('en')));
    const all = [...Object.values(t.ui), ...Object.values(t.errors)];
    for (const s of all) expect(s.trim()).not.toBe('');
    expect(t.ui.remove).toContain('{name}');
    expect(t.errors.file_type).toContain('{name}');
    expect(t.ui.title.length).toBeLessThanOrEqual(52);
    expect(t.ui.description.length).toBeLessThanOrEqual(160);
    // the only numbers are the ten files; the only address is the mailbox
    expect(all.join(' ').match(/\d+/g)?.every((n) => n === '10')).toBe(true);
    expect(all.join(' ')).not.toMatch(/\bISO\b|24 ?h|[Rr]everse|Heraklion|Crete/);
  });
});
