// C5: sitemap-complete.xml byte-equal to the live generator (version 19, test/oracles/generate-sitemap.v19.ts) for a
// 300-article fixture (orphans, non-ASCII slugs and the Finnish service slugs, sv/nb/fi blog segments, odd language
// values), gsc_monitored_urls rows equal to the live sync, and the live query order.

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  articleUrl,
  buildSitemapXml,
  countUrlElements,
  encodeSitemapUrl,
  escapeXml,
  instantKey,
  monitoredUrlRows,
  pageDatesFromRows,
  SITEMAP_LANGUAGES,
  sitemapUrls,
  SLUGS,
  sortLikeLive,
  STATIC_PAGES,
  STATIC_URL_COUNT,
  MATERIAL_URL_COUNT,
  SERVICE_SUB_URL_COUNT,
  MATERIAL_SITEMAP_LANGUAGES,
  MATERIAL_SITEMAP_SLUGS,
  materialEntries,
  MATERIAL_PAGES_LASTMOD,
} from '../../../src/content/sitemap-xml';
import * as oracle from '../../oracles/generate-sitemap.v19';
import { fakeSupabase } from '../../oracles/fake-supabase';
import { sitemapFixture } from './fixtures';
import { SITE, withMaterialPages } from './helpers';
import { v20FromV19 } from './sitemap-v20';

afterEach(() => {
  vi.useRealTimers();
});

function published() {
  return sitemapFixture().filter((r) => r.status === 'published');
}

// Since rebuild Phase 2 the output differs from version 19 on purpose (sitemap-v20.ts lists how); everything else
// stays byte-equal.
describe('sitemap XML against the live builders', () => {
  it('tables and constants are the live ones, minus /quote-request', () => {
    expect(SITEMAP_LANGUAGES).toEqual(oracle.LANGUAGES);
    expect(SLUGS).toEqual(oracle.SLUGS);
    // /cookie-policy is added last (SEO work order 2026-12-15, Phase 3.2); the others are version 19's.
    expect(STATIC_PAGES[STATIC_PAGES.length - 1].key).toBe('cookiePolicy');
    expect(STATIC_PAGES.slice(0, -1).map((p) => [p.key, p.priority, p.changefreq, p.path(SLUGS.de)])).toEqual(
      oracle.STATIC_PAGES
        .filter((p: { key: string }) => p.key !== 'quoteRequest')
        .map((p: { key: string; priority: string; changefreq: string; path: (s: Record<string, string>) => string }) => [p.key, p.priority, p.changefreq, p.path(SLUGS.de)]),
    );
    expect(STATIC_URL_COUNT).toBe(252); // 18 pages since /cookie-policy (SEO work order 2026-12-15)
  });

  it('300-article fixture: byte-equal XML (rows in live order, the same day)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-08T09:00:04Z'));
    const rows = sortLikeLive(published());
    expect(rows.length).toBe(300);
    const expected = v20FromV19(await oracle.generateSitemap(rows as never), rows);
    const port = buildSitemapXml(rows, { siteUrl: SITE, today: '2026-10-08', materialPages: false });
    expect(port.xml).toBe(expected);
    expect(port.urls).toBe(countUrlElements(expected));
    expect(port.articles).toBe(300);
    // fixture coverage: orphans, groups, non-ASCII, the three special blog segments, an unknown language dropped
    expect(port.orphans).toBeGreaterThan(5);
    // 252 static, 5 blog category pages x 14 languages with articles (rebuild Phase 2 item 8), 299 articles
    expect(port.categoryUrls).toBe(70);
    expect(port.urls).toBe(252 + 70 + 299);
    expect(port.xml).toContain(`<loc>${SITE}/sv/blogg/category/casting</loc>`);
    expect(port.xml).toContain(`hreflang="fi" href="${SITE}/fi/blogi/category/sheet-metal"/>`);
    expect(port.xml).not.toContain('quote-request');
    expect(port.xml).toContain('/fi/palvelut/cnc-ty%C3%B6st%C3%B6');
    expect(port.xml).toContain('/sv/blogg/');
    expect(port.xml).toContain('/nb/blogg/');
    expect(port.xml).toContain('/fi/blogi/ty%C3%B6st%C3%B6-opas-');
    expect(port.xml).toContain('bl%C3%A4tter-%26-r%C3%A4nder');
    expect(port.xml).not.toContain('hreflang="xx"');
  });

  it('a different row order changes the bytes the same way in both (order is input, not chosen)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-08T09:00:00Z'));
    const rows = sortLikeLive(published()).reverse();
    expect(buildSitemapXml(rows, { siteUrl: SITE, today: '2026-10-08', materialPages: false }).xml).toBe(v20FromV19(await oracle.generateSitemap(rows as never), rows));
  });

  it('empty article list: static pages only, byte-equal', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const port = buildSitemapXml([], { siteUrl: SITE, today: '2026-01-01', materialPages: false });
    expect(port.xml).toBe(v20FromV19(await oracle.generateSitemap([]), []));
    expect(port.urls).toBe(252);
    expect(port.xml).not.toContain('<lastmod>');
  });

  it('static lastmod from each page row, blog index from its newest article, none without a row; images where real', () => {
    const rows = [
      { slug: 'a', language: 'de', updated_at: '2026-09-02T10:00:00+00:00', translation_id: null, featured_image: 'https://www.micronshub.eu/storage/v1/object/public/a b.webp' },
      { slug: 'b', language: 'de', updated_at: '2026-09-05T10:00:00+00:00', translation_id: null, featured_image: null },
    ];
    const pageDates = pageDatesFromRows(
      [{ slug: 'about', language: 'de', updated_at: '2026-07-01T00:00:00+00:00' }, { slug: 'home', language: ' EN ', updated_at: '2026-06-01T00:00:00+00:00' }, { slug: 'about', language: 'xx', updated_at: '2026-01-01' }],
      [{ slug: 'cnc-machining', language: 'de', updated_at: '2026-08-01T00:00:00+00:00' }, { slug: 'index', language: 'de', updated_at: null }],
    );
    expect(pageDates).toEqual({ de: { about: '2026-07-01T00:00:00+00:00', cnc: '2026-08-01T00:00:00+00:00' }, en: { home: '2026-06-01T00:00:00+00:00' } });
    const { xml } = buildSitemapXml(rows, { siteUrl: SITE, today: '2026-12-31', pageDates });
    const entry = (loc: string) => xml.split('  <url>').find((b) => b.includes(`<loc>${loc}</loc>`))!;
    expect(entry(`${SITE}/de/ueber-uns`)).toContain('<lastmod>2026-07-01</lastmod>');
    expect(entry(`${SITE}/en`)).toContain('<lastmod>2026-06-01</lastmod>');
    expect(entry(`${SITE}/de/dienstleistungen/cnc-bearbeitung`)).toContain('<lastmod>2026-08-01</lastmod>');
    expect(entry(`${SITE}/de/dienstleistungen/cnc-bearbeitung`)).toContain(`<image:loc>${SITE}/images/workshop/cnc-machining-hero-1600.webp</image:loc>`);
    expect(entry(`${SITE}/de/dienstleistungen`)).not.toContain('<lastmod>');
    expect(entry(`${SITE}/de/angebot`)).not.toContain('<lastmod>');
    expect(entry(`${SITE}/de/blog`)).toContain('<lastmod>2026-09-05</lastmod>');
    expect(entry(`${SITE}/en/blog`)).not.toContain('<lastmod>');
    expect(entry(`${SITE}/de/blog/a`)).toContain('<image:loc>https://www.micronshub.eu/storage/v1/object/public/a%20b.webp</image:loc>');
    expect(entry(`${SITE}/de/blog/b`)).not.toContain('<image:image>');
    // blog category pages (rebuild Phase 2 item 8): only for languages with articles, lastmod of the newest article
    expect(entry(`${SITE}/de/blog/category/casting`)).toContain('<lastmod>2026-09-05</lastmod>');
    expect(entry(`${SITE}/de/blog/category/casting`)).not.toContain('hreflang');
    expect(xml).not.toContain(`${SITE}/en/blog/category/`);
    expect(xml).not.toContain('2026-12-31');
    // material pages: their fixed lastmod, not the build date
    expect(entry(`${SITE}/en/materials`)).toContain(`<lastmod>${MATERIAL_PAGES_LASTMOD}</lastmod>`);
    expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
  });

  it('featured images on the dead amazonaws bucket are not listed', () => {
    const rows = [
      { slug: 'dead', language: 'en', updated_at: '2026-09-02T10:00:00+00:00', translation_id: null, featured_image: 'https://odc-articles.s3.eu-north-1.amazonaws.com/featured/x.jpg' },
      { slug: 'live', language: 'en', updated_at: '2026-09-01T10:00:00+00:00', translation_id: null, featured_image: '/images/workshop/x.webp' },
    ];
    const { xml } = buildSitemapXml(rows, { siteUrl: SITE, today: '2026-12-13' });
    expect(xml).not.toContain('amazonaws');
    expect(xml).toContain(`<image:loc>${SITE}/images/workshop/x.webp</image:loc>`);
  });

  it('default output: the v20 bytes plus the material pages after the static pages', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-08T09:00:04Z'));
    const rows = sortLikeLive(published());
    const expected = withMaterialPages(v20FromV19(await oracle.generateSitemap(rows as never), rows), MATERIAL_PAGES_LASTMOD, STATIC_URL_COUNT);
    const port = buildSitemapXml(rows, { siteUrl: SITE, today: '2026-10-08' });
    expect(port.xml).toBe(expected);
    expect(port.categoryUrls).toBe(70);
    expect(port.urls).toBe(252 + MATERIAL_URL_COUNT + SERVICE_SUB_URL_COUNT + 70 + 299);
    expect(MATERIAL_URL_COUNT).toBe((1 + MATERIAL_SITEMAP_SLUGS.length) * MATERIAL_SITEMAP_LANGUAGES.length);
    // One <url> per page and language with material pages; no URL for any other language.
    const others = SITEMAP_LANGUAGES.filter((l) => !MATERIAL_SITEMAP_LANGUAGES.includes(l));
    for (const lang of MATERIAL_SITEMAP_LANGUAGES) {
      expect(port.xml).toContain(`<loc>https://www.micronshub.eu/${lang}/materials</loc>`);
      for (const slug of MATERIAL_SITEMAP_SLUGS) expect(port.xml).toContain(`<loc>https://www.micronshub.eu/${lang}/materials/${slug}</loc>`);
    }
    for (const lang of others) expect(port.xml).not.toContain(`/${lang}/materials`);
    expect(port.xml.match(/<loc>[^<]*\/materials(\/[^<]*)?<\/loc>/g)).toHaveLength(MATERIAL_URL_COUNT);
    // hreflang of a material entry: those languages and x-default (English), nothing else
    const entry = port.xml.slice(port.xml.indexOf('<loc>https://www.micronshub.eu/en/materials/peek</loc>'));
    const block = entry.slice(0, entry.indexOf('</url>'));
    expect([...block.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]])).toEqual([
      ...MATERIAL_SITEMAP_LANGUAGES.map((l) => [l, `https://www.micronshub.eu/${l}/materials/peek`]),
      ['x-default', 'https://www.micronshub.eu/en/materials/peek'],
    ]);
    expect(block).toContain(`<lastmod>${MATERIAL_PAGES_LASTMOD}</lastmod>`);
  });

  it('material entries follow the language list: page by page, a language added means one more URL per page', () => {
    expect(MATERIAL_SITEMAP_LANGUAGES[0]).toBe('en');
    expect(MATERIAL_SITEMAP_LANGUAGES.every((l) => SITEMAP_LANGUAGES.includes(l))).toBe(true);
    const one = materialEntries(SITE, '2026-12-14', ['en']);
    expect(one).toHaveLength(1 + MATERIAL_SITEMAP_SLUGS.length);
    expect(one[0]).toBe(`  <url>
    <loc>${SITE}/en/materials</loc>
    <lastmod>2026-12-14</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}/en/materials"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}/en/materials"/>
  </url>`);
    const two = materialEntries(SITE, '2026-12-14', ['en', 'pl']);
    expect(two).toHaveLength(2 * one.length);
    expect(two[1]).toContain(`<loc>${SITE}/pl/materials</loc>`);
    expect(two[1].match(/hreflang="/g)).toHaveLength(3);
    expect(two[3]).toContain(`<loc>${SITE}/pl/materials/aluminium-6061</loc>`);
    expect(two[3]).toContain(`hreflang="x-default" href="${SITE}/en/materials/aluminium-6061"`);
  });

  it('encoders equal the live ones', () => {
    for (const s of ['a&b<c>"d\'e', 'plain', '']) expect(escapeXml(s)).toBe(oracle.escapeXml(s));
    for (const u of [`${SITE}/fi/palvelut/cnc-työstö`, `${SITE}/de/blog/a%20b`, `${SITE}/x/%E0%A4%A`, 'not a url ä']) {
      expect(encodeSitemapUrl(u)).toBe(oracle.encodeSitemapUrl(u));
    }
    expect(articleUrl(SITE, ' SV ', 'x')).toBe(`${SITE}/sv/blogg/x`);
  });
});

describe('gsc_monitored_urls rows', () => {
  it('equal the rows the live sync upserts (chunks of 500 there; same rows and order)', async () => {
    const rows = sortLikeLive(published());
    const client = fakeSupabase({});
    oracle.setOracleSupabase(client);
    const result = await oracle.syncArticlesToMonitoredUrls(rows as never);
    const live = client.upserts.flatMap((u) => u.rows);
    expect(monitoredUrlRows(rows, SITE)).toEqual(live);
    expect(result.skipped).toBe(1);
    expect(client.upserts[0].options).toEqual({ onConflict: 'url', ignoreDuplicates: false });
  });
});

describe('live query order (language ascending, updated_at descending)', () => {
  it('orders by language, then by the instant including microseconds; NULL updated_at first', () => {
    const rows = [
      { slug: 'a', language: 'de', updated_at: '2026-09-01T00:00:00.1+00:00' },
      { slug: 'b', language: 'de', updated_at: '2026-09-01T00:00:00.12+00:00' },
      { slug: 'c', language: 'cs', updated_at: '2026-09-01T00:00:00+00:00' },
      { slug: 'd', language: 'de', updated_at: '2026-09-01T00:00:00.100001+00:00' },
      { slug: 'e', language: 'de', updated_at: null as unknown as string },
      { slug: 'f', language: 'de', updated_at: '2026-08-31T23:59:59.999999+00:00' },
    ];
    expect(sortLikeLive(rows).map((r) => r.slug)).toEqual(['c', 'e', 'b', 'd', 'a', 'f']);
    expect(instantKey('2026-09-01T00:00:00.000001+00:00')! - instantKey('2026-09-01T00:00:00+00:00')!).toBe(1);
  });
});

describe('sitemapUrls', () => {
  it('lists every page of the sitemap once, unescaped, without picture addresses', () => {
    const rows = sortLikeLive(published());
    const urls = sitemapUrls(rows, SITE);
    const build = buildSitemapXml(rows, { siteUrl: SITE, today: '2026-12-24' });
    expect(urls.map((u) => escapeXml(u))).toEqual([...new Set([...build.xml.matchAll(/<url>\s*<loc>(.*?)<\/loc>/g)].map((m) => m[1]))]);
    expect(urls.length).toBeGreaterThan(STATIC_URL_COUNT + MATERIAL_URL_COUNT);
    for (const row of monitoredUrlRows(rows, SITE)) expect(urls).toContain(row.url);
    const withTool = sitemapUrls(rows, SITE, ['sheet-weight']);
    expect(withTool.length - urls.length, 'index and calculator page in each language').toBe(2 * SITEMAP_LANGUAGES.length);
  });
});
