// The page for design offices (roadmap WP 10.8) in the Worker: 404 while off in every language, unchanged other pages, the
// page and its menu link while on, never on another company's domain, the sitemap, and the texts of the 14 languages.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { designOfficesText } from '../../../middleware/design-offices/i18n';
import { DESIGN_OFFICES_SLUGS, designOfficesPath, translateDesignOfficesPath } from '../../../middleware/design-offices/slugs';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { DESIGN_OFFICE_KEEP_MONTHS } from '../../shared/src/business/design-office';
import { toolEntries } from '../../ops/src/content/sitemap-xml';
import { parseRoute } from '../src/seo/handler';
import { ownSite } from '../src/design-office';
import { readTools } from '../src/tools';
import { MemoryKV } from './helpers/kv';
import { firstDiff, runMiddleware, runWorker } from './helpers/seo-harness';

const flags = (enabled = true) => {
  const kv = new MemoryKV();
  kv.store.set('portal.design_office', JSON.stringify({ enabled, value: {} }));
  return kv;
};
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('has an address of its own in every language', () => {
  expect(new Set(LANGUAGES.map(designOfficesPath)).size).toBe(14);
  for (const lang of LANGUAGES) {
    expect(designOfficesPath(lang)).toMatch(/^\/[a-z]{2}\/[a-z-]+$/);
    expect(parseRoute(designOfficesPath(lang))).toMatchObject({ lang, type: 'design-offices' });
    expect(translateDesignOfficesPath(designOfficesPath('de'), lang)).toBe(designOfficesPath(lang));
  }
  expect(parseRoute('/en/konstruktionsbueros')?.type).not.toBe('design-offices');
  expect(translateDesignOfficesPath('/en/services', 'de')).toBeNull();
});

describe('off', () => {
  it.each([...LANGUAGES])('%s: 404 with noindex, in no menu', async (lang) => {
    for (const o of [{}, { flags: flags(false) }]) {
      const { outcome } = await runWorker(designOfficesPath(lang), { emptyForUnknown: true, ...o });
      expect(outcome?.status).toBe(404);
      expect(outcome?.body).toContain('content="noindex"');
      expect(outcome?.body).not.toContain(designOfficesText(lang).ui.lead);
      expect(outcome?.body).not.toContain('hreflang="x-default" href="https://www.micronshub.eu/en/design-offices"');
    }
    const old = (await runMiddleware(designOfficesPath(lang), { emptyForUnknown: true })).outcome;
    expect(old === null || old.status === 404).toBe(true);
  });

  it('other pages are the same byte for byte, also after a failed read', async () => {
    const failing = flags();
    failing.failGet = true;
    for (const path of ['/en', '/de/materials']) {
      const plain = (await runWorker(path)).outcome!;
      for (const f of [flags(false), failing]) expect(firstDiff((await runWorker(path, { flags: f })).outcome!.body, plain.body)).toBeNull();
      for (const l of LANGUAGES) expect(plain.body).not.toContain(designOfficesPath(l));
      expect(plain.body).not.toContain('mh-design-offices');
    }
  });

  it('a failed flag read answers 503, not 404', async () => {
    const f = flags();
    f.failGet = true;
    expect((await runWorker(designOfficesPath('en'), { flags: f })).result?.status).toBe(503);
  });

  it('the sitemap has it only while it is live: 14 addresses', () => {
    expect(toolEntries('https://www.micronshub.eu', []).join('')).not.toContain('design-offices');
    const live = toolEntries('https://www.micronshub.eu', ['design-offices']);
    expect(live).toHaveLength(14);
    for (const l of LANGUAGES) expect(live.join('')).toContain(`<loc>https://www.micronshub.eu${designOfficesPath(l)}</loc>`);
  });
});

describe('on', () => {
  it.each([...LANGUAGES])('%s: one H1, canonical, hreflang, who orders, how long the text is kept', async (lang) => {
    const { outcome } = await runWorker(designOfficesPath(lang), { flags: flags() });
    expect(outcome?.status).toBe(200);
    const html = outcome!.body;
    const plain = html.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const { ui } = designOfficesText(lang);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="canonical" href="https://www.micronshub.eu${designOfficesPath(lang)}"`);
    for (const l of LANGUAGES) expect(html).toContain(`href="https://www.micronshub.eu${designOfficesPath(l)}"`);
    for (const s of [ui.lead, ui.offer3, ui.note, ui.privacy]) expect(plain).toContain(s);
    expect(html).toContain('<meta name="mh-design-offices" content="on" />');
  });

  it('other pages link to it, and the calculators stay off', async () => {
    const html = (await runWorker('/de/materials', { flags: flags() })).outcome!.body;
    expect(html).toContain(`href="${designOfficesPath('de')}"`);
    expect((await runWorker('/de/tools', { flags: flags(), emptyForUnknown: true })).outcome?.status).toBe(404);
  });

  it("another company's domain has neither the page nor the link", async () => {
    const env = { SITE_ORIGIN: 'https://www.micronshub.eu', FLAGS: flags().asBinding() } as never;
    expect(ownSite(env, new URL('https://www.micronshub.eu/en'))).toBe(true);
    expect(ownSite(env, new URL('https://tenant.example/en'))).toBe(false);
    expect((await readTools(env, new URL('https://www.micronshub.eu/en'))).designOffices).toBe(true);
    expect((await readTools(env, new URL('https://tenant.example/en'))).designOffices).toBe(false);
    expect((await readTools(env)).designOffices).toBe(false);
  });
});

describe('texts', () => {
  const keys = (x: object) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Object.keys(v)]));
  // D-2 and D-17: Microns Hub makes the parts itself, and there is no commission, discount or other price to speak of.
  const NEVER = /partner|kumppan|partenair|parceir|provi[sz]ion|kommission|commission|comisi|comiss|prowizj|jutal[ée]k|provize|komisjon|palkkio|rabat|discount|remise|descuento|sconto|korting|desconto|alennu|kedvezm|slev[ayu]|\bISO\b|24 ?h|Xometry/i;
  it.each([...LANGUAGES])('%s has every text; no partner, no commission or discount, no promise, no number but the months', (lang: Lang) => {
    const t = designOfficesText(lang);
    expect(keys(t)).toEqual(keys(designOfficesText('en')));
    const all = [...Object.values(t.ui), ...Object.values(t.errors)];
    for (const s of all) {
      expect(s.trim()).not.toBe('');
      expect(s).not.toMatch(NEVER);
    }
    expect(DESIGN_OFFICES_SLUGS[lang]).not.toMatch(NEVER);
    expect(t.ui.title.length).toBeLessThanOrEqual(52);
    expect(t.ui.description.length).toBeLessThanOrEqual(160);
    expect(all.join(' ').match(/\d+/g)).toEqual([String(DESIGN_OFFICE_KEEP_MONTHS), String(DESIGN_OFFICE_KEEP_MONTHS)]);
    if (lang !== 'en') expect(Object.entries(t.ui).filter(([k, v]) => v === (designOfficesText('en').ui as Record<string, string>)[k]).map(([k]) => k).filter((k) => !['website', 'message', 'email', 'country'].includes(k))).toEqual([]);
  });
});
