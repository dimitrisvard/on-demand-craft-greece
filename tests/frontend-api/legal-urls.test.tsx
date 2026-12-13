// p4-misc-pages: in-site links to the legal pages use the canonical URL the crawler HTML declares
// (middleware/legal.ts), and SEOMeta's noindex changes the one robots tag in place and restores it.
// Globals: describe/it/expect/vi (tests/frontend-api/vitest.config.mjs).
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import type { TFunction } from 'i18next';
import { act, flush, render } from './helpers';
import { translateUrlPath, reverseTranslateUrlPath } from '@/utils/urlSlugTranslator';
import { URL_SLUGS } from '@/i18n-url-slugs';
import SEOMeta from '@/components/SEOMeta';

function tFor(lang: string): TFunction {
  return ((key: string, opts?: { defaultValue?: string }) => URL_SLUGS[lang]?.[key] ?? opts?.defaultValue ?? key) as unknown as TFunction;
}

describe('legal page URLs in the client', () => {
  it('translates to the canonical segment, not the old impressum slug', () => {
    expect(translateUrlPath('/legal-notice', 'de', tFor('de'))).toBe('/legal-notice');
    expect(translateUrlPath('/legal-notice', 'cs', tFor('cs'))).toBe('/pravni-informace');
    expect(translateUrlPath('/privacy-policy', 'cs', tFor('cs'))).toBe('/zasady-ochrany-osobnich-udaju');
    expect(translateUrlPath('/cookie-policy', 'fr', tFor('fr'))).toBe('/cookie-policy');
    expect(translateUrlPath('/terms', 'en', tFor('en'))).toBe('/terms');
    expect(translateUrlPath('/services', 'de', tFor('de'))).toBe('/dienstleistungen');
  });

  it('reverse-translates canonical and old segments to the English route', () => {
    expect(reverseTranslateUrlPath('/pravni-informace', 'cs', tFor('cs'))).toBe('/legal-notice');
    expect(reverseTranslateUrlPath('/zasady-ochrany-osobnich-udaju', 'cs', tFor('cs'))).toBe('/privacy-policy');
    expect(reverseTranslateUrlPath('/impressum', 'de', tFor('de'))).toBe('/legal-notice');
    expect(reverseTranslateUrlPath('/mentions-legales', 'fr', tFor('fr'))).toBe('/legal-notice');
    expect(reverseTranslateUrlPath('/legal-notice', 'de', tFor('de'))).toBe('/legal-notice');
    // /impressum -> /en/impressum (language provider): the legal notice, not the 404 (review fix).
    expect(reverseTranslateUrlPath('/impressum', 'en', tFor('en'))).toBe('/legal-notice');
  });
});

describe('SEOMeta noindex', () => {
  afterEach(() => {
    document.head.querySelectorAll('meta[name="robots"]').forEach((m) => m.remove());
  });

  it('switches the existing robots tag to noindex while mounted and restores it', async () => {
    const tag = document.createElement('meta');
    tag.setAttribute('name', 'robots');
    tag.setAttribute('content', 'index,follow');
    document.head.appendChild(tag);
    const mounted = await render(createElement(HelmetProvider, null, createElement(SEOMeta, { title: 'x', noindex: true })));
    await act(async () => { await flush(); });
    expect(document.head.querySelectorAll('meta[name="robots"]').length).toBe(1);
    expect(tag.getAttribute('content')).toBe('noindex');
    mounted.unmount();
    expect(tag.getAttribute('content')).toBe('index,follow');
  });

  it('adds a tag when the shell has none and removes it again; without the prop it touches nothing', async () => {
    let mounted = await render(createElement(HelmetProvider, null, createElement(SEOMeta, { title: 'x', noindex: true })));
    await act(async () => { await flush(); });
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    mounted.unmount();
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
    mounted = await render(createElement(HelmetProvider, null, createElement(SEOMeta, { title: 'x' })));
    await act(async () => { await flush(); });
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
    mounted.unmount();
  });
});
