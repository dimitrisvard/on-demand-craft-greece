import { describe, expect, it } from 'vitest';
import {
  articleIndexFromRows,
  blogFolder,
  compileLinks,
  compileLinksDetailed,
  contextFromRows,
  formatRef,
  hrefToRef,
  linkRefsOf,
  pagePath,
  parseRef,
  PAGE_KEYS,
  resolveLink,
} from '../../src/content/links';
import { linkPass } from '../../src/content/link-pass';

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const ROWS = [
  { translation_id: T1, language: 'en', slug: 'hemming-edges', status: 'published' },
  { translation_id: T1, language: 'fi', slug: 'reunojen-taitto', status: 'published' },
  { translation_id: T1, language: 'fr', slug: 'ourlage-des-bords', status: 'published' },
  { translation_id: T1, language: 'hu', slug: 'peremhajlitas', status: 'published' },
  { translation_id: T2, language: 'en', slug: 'laser-cutting', status: 'published' },
  { translation_id: T2, language: 'de', slug: 'laserschneiden', status: 'draft' },
];
const POOL = [
  { id: 'iso-2768-2026', url: 'https://www.iso.org/standard/1.html', urlByLang: { fr: 'https://www.iso.org/fr/standard/1.html' }, status: 'active' as const },
  { id: 'gone', url: 'https://example.org/gone', status: 'dead' as const },
];
const ctx = contextFromRows(ROWS, POOL);
const index = articleIndexFromRows(ROWS);

describe('references', () => {
  it('parses and formats every kind, refuses anything else', () => {
    for (const v of [`article:${T1}`, 'page:services/cnc-machining', 'page:blog/category/sheet-metal', 'material:aluminium-6061', 'src:iso-2768-2026']) {
      const r = parseRef(v);
      expect(r, v).not.toBeNull();
      expect(formatRef(r!)).toBe(v);
    }
    for (const v of ['article:abc', 'page:nowhere', 'material:unobtainium', 'src:Bad Id', 'http://x', '', null]) expect(parseRef(v as string)).toBeNull();
  });

  it('blog folders come from the route table', () => {
    expect([blogFolder('en'), blogFolder('fi'), blogFolder('sv'), blogFolder('nb'), blogFolder('hu')]).toEqual(['blog', 'blogi', 'blogg', 'blogg', 'blog']);
  });

  it('page keys resolve through the route table', () => {
    expect(pagePath('services/cnc-machining', 'fi')).toBe('/fi/palvelut/cnc-työstö');
    expect(pagePath('quote', 'de')).toMatch(/^\/de\//);
    expect(pagePath('home', 'cs')).toBe('/cs');
    expect(pagePath('blog/category/sheet-metal', 'nb')).toBe('/nb/blogg/category/sheet-metal');
  });
});

describe('resolveLink', () => {
  it('articles: the slug of that language and its blog folder; no version = no link (never another language)', () => {
    expect(resolveLink({ kind: 'article', id: T1 }, 'fi', ctx)).toEqual({ href: '/fi/blogi/reunojen-taitto', external: false });
    expect(resolveLink({ kind: 'article', id: T1 }, 'de', ctx)).toBeNull();
    expect(resolveLink({ kind: 'article', id: T2 }, 'de', ctx)).toBeNull(); // draft
  });

  it('sources: the language version when the pool has one, else the page with hreflang; dead ones resolve to nothing', () => {
    expect(resolveLink({ kind: 'src', id: 'iso-2768-2026' }, 'fr', ctx)).toEqual({ href: 'https://www.iso.org/fr/standard/1.html', external: true });
    expect(resolveLink({ kind: 'src', id: 'iso-2768-2026' }, 'hu', ctx)).toEqual({ href: 'https://www.iso.org/standard/1.html', external: true, hreflang: 'en' });
    expect(resolveLink({ kind: 'src', id: 'iso-2768-2026' }, 'en', ctx)).toEqual({ href: 'https://www.iso.org/standard/1.html', external: true, hreflang: undefined });
    expect(resolveLink({ kind: 'src', id: 'gone' }, 'en', ctx)).toBeNull();
  });
});

describe('service sub-page keys', () => {
  it('accepts services/<parent>/<sub> only for a sub-page of that parent', () => {
    expect(parseRef('page:services/sheet-metal/welding')).toEqual({ kind: 'page', key: 'services/sheet-metal/welding' });
    expect(parseRef('page:services/cnc-machining/welding')).toBeNull();
    expect(PAGE_KEYS.filter((k) => k.startsWith('services/') && k.split('/').length === 3)).toHaveLength(7);
  });

  it('resolves to the localized sub-page path in every language', () => {
    expect(pagePath('services/sheet-metal/welding', 'en')).toBe('/en/services/sheet-metal/welding');
    expect(pagePath('services/cnc-machining/cnc-milling', 'de')).toBe('/de/dienstleistungen/cnc-bearbeitung/cnc-fraesen');
    for (const l of ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs']) {
      expect(pagePath('services/surface-finishes/anodizing', l)).toMatch(new RegExp(`^/${l}/[^/]+/[^/]+/[a-z0-9-]+$`));
    }
  });
});

describe('compileLinks', () => {
  const src = `<p>See <a data-link="article:${T1}" class="x">hemming</a> and <a data-link="src:iso-2768-2026">ISO 2768:2026</a>.</p>`;

  it('internal links get href only; sources get rel and hreflang; other attributes are kept', () => {
    expect(compileLinks(src, 'hu', ctx)).toBe(
      `<p>See <a href="/hu/blog/peremhajlitas" data-link="article:${T1}" class="x">hemming</a> and <a href="https://www.iso.org/standard/1.html" rel="noopener" hreflang="en" data-link="src:iso-2768-2026">ISO 2768:2026</a>.</p>`,
    );
  });

  it('a target missing in the language becomes a span and comes back when it exists', () => {
    const de = compileLinksDetailed(src, 'de', ctx);
    expect(de.html).toContain(`<span data-link="article:${T1}" class="x">hemming</span>`);
    expect(de.unresolved).toEqual([`article:${T1}`]);
    expect(compileLinks(de.html, 'fi', ctx)).toContain(`<a href="/fi/blogi/reunojen-taitto" data-link="article:${T1}" class="x">hemming</a>`);
  });

  it('drops target, rel and a stale href written by hand; idempotent', () => {
    const stale = `<p><a href="/fi/blog/old" target="_blank" rel="nofollow" data-link="article:${T1}">x</a></p>`;
    const once = compileLinks(stale, 'fi', ctx);
    expect(once).toBe(`<p><a href="/fi/blogi/reunojen-taitto" data-link="article:${T1}">x</a></p>`);
    expect(compileLinks(once, 'fi', ctx)).toBe(once);
  });

  it('nested inline elements and tables are untouched', () => {
    const t = `<table><thead><tr><th scope="col">a</th></tr></thead><tbody><tr><td><strong><a data-link="page:quote">q</a></strong></td></tr></tbody></table>`;
    const out = compileLinks(t, 'en', ctx);
    expect(out.replace(/ href="[^"]*"/, '')).toBe(t);
    expect(linkRefsOf(out)).toEqual([{ kind: 'page', key: 'quote' }]);
  });
});

describe('hrefToRef', () => {
  it('maps every blog folder, English slugs under other languages and the old service slugs', () => {
    expect(hrefToRef('/fi/blog/reunojen-taitto', index)).toEqual({ kind: 'article', id: T1 });
    expect(hrefToRef('/sv/blogg/hemming-edges', index)).toEqual({ kind: 'article', id: T1 });
    expect(hrefToRef('https://www.micronshub.eu/en/blog/hemming-edges?x=1#y', index)).toEqual({ kind: 'article', id: T1 });
    expect(hrefToRef('/fi/palvelut/cnc-tyosto', index)).toEqual({ kind: 'page', key: 'services/cnc-machining' });
    expect(hrefToRef('/fi/palvelut/cnc-ty%C3%B6st%C3%B6', index)).toEqual({ kind: 'page', key: 'services/cnc-machining' });
    expect(hrefToRef('/en/services', index)).toEqual({ kind: 'page', key: 'services' });
    expect(hrefToRef('/de/services/sheet-metal', index)).toEqual({ kind: 'page', key: 'services/sheet-metal' });
    expect(hrefToRef('/en/injection-molding', index)).toEqual({ kind: 'page', key: 'services/injection-molding' });
    expect(hrefToRef('/cookie-policy', index)).toEqual({ kind: 'page', key: 'cookie-policy' });
    expect(hrefToRef('/en/materials/aluminium-6061', index)).toEqual({ kind: 'material', slug: 'aluminium-6061' });
    expect(hrefToRef('/fi/home', index)).toEqual({ kind: 'page', key: 'home' });
  });

  it('maps service sub-page addresses in every language to their sub-page key', () => {
    expect(hrefToRef('/en/services/cnc-machining/cnc-milling', index)).toEqual({ kind: 'page', key: 'services/cnc-machining/cnc-milling' });
    expect(hrefToRef('/de/dienstleistungen/cnc-bearbeitung/cnc-fraesen', index)).toEqual({ kind: 'page', key: 'services/cnc-machining/cnc-milling' });
    expect(hrefToRef('/fi/palvelut/cnc-ty%C3%B6st%C3%B6/cnc-jyrsinta', index)).toEqual({ kind: 'page', key: 'services/cnc-machining/cnc-milling' });
    expect(hrefToRef('/en/services/cnc-machining/welding', index)).toBeNull();
  });

  it('reports what it cannot map instead of guessing', () => {
    expect(hrefToRef('/en/blog/does-not-exist', index)).toBeNull();
    expect(hrefToRef('https://www.iso.org/x', index)).toBeNull();
  });
});

describe('linkPass', () => {
  it('turns legacy anchors into references, localises, unglues, drops target', () => {
    const html = `<p>Results,<a href="/en/blog/hemming-edges" target="_blank">hemming</a>and <a href="/en/services">our manufacturing services</a>.</p>`;
    const r = linkPass(html, 'fi', ctx, index);
    expect(r.html).toBe(`<p>Results, <a href="/fi/blogi/reunojen-taitto" data-link="article:${T1}">hemming</a> and <a href="/fi/palvelut" data-link="page:services">our manufacturing services</a>.</p>`);
    expect(r.converted).toBe(2);
    expect(r.changed).toBe(true);
    const again = linkPass(r.html, 'fi', ctx, index);
    expect(again.html).toBe(r.html);
    expect(again.changed).toBe(false);
  });

  it('an unmappable internal address is reported and kept (target removed); external hand-written links are reported', () => {
    const r = linkPass('<p><a href="/en/blog/nowhere" target="_blank">x</a> <a href="https://example.com">y</a></p>', 'en', ctx, index);
    expect(r.unmapped).toEqual(['/en/blog/nowhere']);
    expect(r.external).toEqual(['https://example.com']);
    expect(r.html).toBe('<p><a href="/en/blog/nowhere">x</a> <a href="https://example.com">y</a></p>');
  });
});
