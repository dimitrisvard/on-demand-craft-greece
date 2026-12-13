// Rebuild Phase 4, step p4-misc-pages (docs/rebuild/notes/p4-misc-pages.md): legal URLs, the cookie policy and terms
// documents, the 301 for old legal-notice addresses, and the legal layout's related-pages heading.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGES } from '../../../middleware/types';
import { legalAliasRedirectTarget, legalPageForSegment, legalPath } from '../../../middleware/legal';
import { LEGAL_COPY, cookieTables, formatLegalDate } from '../../../middleware/labels/legalLabels';
import { legalStaticDocument } from '../../../middleware/renderers/legalPage';
import { parseRoute } from '../src/seo/handler';
import { isClientRoute, reverseTranslateSlug } from '../src/seo/clientRoutes';
import { runMiddleware, runWorker } from './helpers/seo-harness';

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const h1Of = (html: string) => [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1]);
const h2Of = (html: string) => [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1]);
const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const seoBody = (html: string) => html.slice(html.indexOf('<article id="seo-content"'), html.indexOf('</article>'));

describe('legal URLs (middleware/legal.ts)', () => {
  it('one canonical path per page and language; Czech uses the rows\' localized slugs', () => {
    expect(legalPath('en', 'legal-notice')).toBe('/en/legal-notice');
    expect(legalPath('de', 'legal-notice')).toBe('/de/legal-notice');
    expect(legalPath('cs', 'legal-notice')).toBe('/cs/pravni-informace');
    expect(legalPath('cs', 'privacy-policy')).toBe('/cs/zasady-ochrany-osobnich-udaju');
    expect(legalPath('fr', 'cookie-policy')).toBe('/fr/cookie-policy');
    expect(legalPath('nb', 'terms')).toBe('/nb/terms');
    expect(legalPath('xx', 'terms')).toBe('/en/terms');
    expect(legalPageForSegment('cs', 'pravni-informace')).toBe('legal-notice');
    expect(legalPageForSegment('de', 'impressum')).toBeNull();
  });

  it('old legal-notice addresses redirect to the canonical one; canonical and unrelated paths do not', () => {
    expect(legalAliasRedirectTarget('/de/impressum')).toBe('/de/legal-notice');
    expect(legalAliasRedirectTarget('/fr/mentions-legales')).toBe('/fr/legal-notice');
    expect(legalAliasRedirectTarget('/it/impressum')).toBe('/it/legal-notice');
    expect(legalAliasRedirectTarget('/cs/pravni-upozorneni')).toBe('/cs/pravni-informace');
    expect(legalAliasRedirectTarget('/cs/impressum/')).toBe('/cs/pravni-informace');
    for (const p of ['/en/legal-notice', '/de/legal-notice', '/cs/pravni-informace', '/cs/legal-notice', '/impressum', '/de/impressum/x', '/de/kontakt']) {
      expect(legalAliasRedirectTarget(p), p).toBeNull();
    }
  });

  it('Worker and middleware.ts answer the same 301, query kept, for every language', async () => {
    for (const lang of LANGUAGES) {
      const path = `/${lang}/impressum?ref=a`;
      const wk = await runWorker(path);
      const mw = await runMiddleware(path);
      expect(wk.outcome?.status, path).toBe(301);
      expect(wk.outcome?.headers, path).toEqual([['location', `${legalPath(lang, 'legal-notice')}?ref=a`]]);
      expect(mw.outcome, path).toEqual(wk.outcome);
    }
  });

  it('the client-route copy reverse-translates the canonical legal segments like urlSlugTranslator.ts', () => {
    expect(reverseTranslateSlug('pravni-informace', 'cs')).toBe('legal-notice');
    expect(reverseTranslateSlug('zasady-ochrany-osobnich-udaju', 'cs')).toBe('privacy-policy');
    expect(isClientRoute('cs', ['pravni-informace'])).toBe(true);
  });
});

describe('/{lang}/cookie-policy and /{lang}/terms documents', () => {
  it('route without a REST lookup', () => {
    expect(parseRoute('/de/cookie-policy')?.type).toBe('cookie-policy');
    expect(parseRoute('/fi/terms')?.type).toBe('terms');
    expect(parseRoute('/fi/terms/x')).toBeNull();
  });

  it('cookie policy: same bytes on both implementations, H1 and H2s from the shared copy, canonical and 15 hreflang', async () => {
    for (const lang of LANGUAGES) {
      const path = `/${lang}/cookie-policy`;
      const wk = await runWorker(path);
      const mw = await runMiddleware(path);
      expect(wk.fixture.calls, path).toEqual([]);
      expect(wk.outcome?.status, path).toBe(200);
      expect(mw.outcome, path).toEqual(wk.outcome);
      const html = wk.outcome!.body;
      const c = LEGAL_COPY[lang].cookie;
      const body = seoBody(html);
      expect(h1Of(body).map(unescape), path).toEqual([c.h1]);
      expect(h2Of(body).map(unescape), path).toEqual([c.necessaryH2, c.analyticsH2, c.changeH2, c.contactH2]);
      expect(html).toContain(`<link rel="canonical" href="https://www.micronshub.eu/${lang}/cookie-policy" />`);
      expect(html.match(/hreflang="/g)?.length, path).toBe(15);
      expect(html).toContain('<meta name="robots" content="index,follow');
      expect(body).toContain(`href="${legalPath(lang, 'privacy-policy')}"`);
      for (const row of [...cookieTables(lang).necessary, ...cookieTables(lang).analytics]) expect(unescape(body)).toContain(row.name);
    }
  });

  it('terms placeholder: noindex, no hreflang, contact facts only', async () => {
    for (const lang of LANGUAGES) {
      const path = `/${lang}/terms`;
      const wk = await runWorker(path);
      const mw = await runMiddleware(path);
      expect(wk.outcome?.status, path).toBe(200);
      expect(mw.outcome, path).toEqual(wk.outcome);
      const html = wk.outcome!.body;
      expect(html).toContain('<meta name="robots" content="noindex,follow" />');
      expect(html).not.toContain('hreflang=');
      expect(h1Of(seoBody(html)).map(unescape)).toEqual([LEGAL_COPY[lang].terms.h1]);
      expect(html).toContain('info@micronshub.eu');
      expect(html).toContain('+30 697 007 7401');
    }
  });

  it('copy carries no unconfirmed claims (rule 8) and every language has every string', () => {
    const en = LEGAL_COPY.en;
    for (const lang of LANGUAGES) {
      const copy = LEGAL_COPY[lang];
      for (const part of ['layout', 'cookie', 'terms'] as const) {
        for (const key of Object.keys(en[part])) {
          const v = (copy[part] as unknown as Record<string, string>)[key];
          expect(v, `${lang} ${part}.${key}`).toBeTruthy();
          expect(v, `${lang} ${part}.${key}`).not.toMatch(/working day|24 h|ISO 9001|certif|marketplace|supplier network|\[/i);
        }
      }
      expect(formatLegalDate(lang, '2026-12-13')).toMatch(/2026/);
    }
    // The same document for the same input: the Worker caches nothing here, so the renderer must be pure.
    expect(legalStaticDocument('de', 'cookie-policy')).toEqual(legalStaticDocument('de', 'cookie-policy'));
  });
});

describe('row-backed legal pages', () => {
  it('related links of the legal notice sit under "Related pages", not "Related Services"', async () => {
    const wk = await runWorker('/en/legal-notice');
    const h2s = h2Of(seoBody(wk.outcome!.body));
    expect(h2s).toContain('Related pages');
    expect(h2s).not.toContain('Related Services');
  });
});
