// SEO work order 2026-12-15, Phase 3.1: canonical addresses, app routes and language-less unknown paths.
import { describe, expect, it } from 'vitest';
import { canonicalTarget, isAppPath, isLanguageLessUnknown } from '../src/seo-routing';

describe('canonicalTarget', () => {
  it('leaves canonical, data-plane and asset paths alone', () => {
    for (const p of ['/en', '/en/blog/x', '/fi/blogi', '/sv/blogg/y', '/fi/palvelut/cnc-ty%C3%B6st%C3%B6', '/rest/v1/articles', '/functions/v1/save-article', '/assets/index-abc.js', '/robots.txt', '/dashboard/blog', '/login', '/de/blog', '/en/services/cnc-machining']) {
      expect(canonicalTarget(p), p).toBeNull();
    }
  });
  it('combines rules into one target', () => {
    expect(canonicalTarget('/FI/blog/')).toBe('/fi/blogi');
    expect(canonicalTarget('/')).toBe('/en');
    expect(canonicalTarget('/De/home')).toBe('/de');
    expect(canonicalTarget('/impressum')).toBe('/en/legal-notice');
    expect(canonicalTarget('/fi/blogi/tinapinnoite-vs-hopeapinnoite-juotettavuus-sahkoisissa-liittimissa')).toBe('/fi/blogi/tinapinnoite-vs-hopeapinnoite-juotettavuus-sahkolittimille');
    expect(canonicalTarget('/da/tjenester/sproejtestoebning')).toBe('/da/tjenester/sprojtestobning');
  });
});

describe('app routes and unknown paths', () => {
  it('classifies', () => {
    expect(isAppPath('/login')).toBe(true);
    expect(isAppPath('/de/login')).toBe(true);
    expect(isAppPath('/customer/quotes/1')).toBe(true);
    expect(isAppPath('/partner')).toBe(true);
    expect(isAppPath('/dashboards')).toBe(false);
    expect(isLanguageLessUnknown('/no-such-page')).toBe(true);
    expect(isLanguageLessUnknown('/en/x')).toBe(false);
    expect(isLanguageLessUnknown('/api/x')).toBe(false);
  });
});

describe('head addresses are percent-encoded like the sitemap (Phase 3.2)', () => {
  it('encodes non-ASCII once and leaves encoded or ASCII paths alone', async () => {
    const { encodePath, buildHreflangTags } = await import('../../../middleware/inject');
    expect(encodePath('/fi/palvelut/cnc-työstö')).toBe('/fi/palvelut/cnc-ty%C3%B6st%C3%B6');
    expect(encodePath('/fi/palvelut/cnc-ty%C3%B6st%C3%B6')).toBe('/fi/palvelut/cnc-ty%C3%B6st%C3%B6');
    expect(encodePath('/en/services')).toBe('/en/services');
    expect(buildHreflangTags((l) => (l === 'fi' ? '/fi/palvelut/levytyöstö' : `/${l}/x`))).toContain('hreflang="fi" href="https://www.micronshub.eu/fi/palvelut/levyty%C3%B6st%C3%B6"');
  });
});
