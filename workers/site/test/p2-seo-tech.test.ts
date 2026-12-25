// Rebuild Phase 2, technical SEO (docs/rebuild/notes/p2-seo-tech.md): real 404s behind seo.strict_404, one source
// of head tags, structured data, the quote-request redirect, security headers, /llms.txt, the web manifest and
// robots.txt.

import { parseBlogPage } from '../../../middleware/blog';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import repoIndexHtml from '../../../index.html?raw';
import robotsTxt from '../../../public/robots.txt?raw';
import llmsTxt from '../../../public/llms.txt?raw';
import manifestRaw from '../../../public/manifest.webmanifest?raw';
import seoMetaSource from '../../../src/components/SEOMeta.tsx?raw';
import servicePageSource from '../../../src/pages/ServicePage.tsx?raw';
import servicesSource from '../../../src/pages/Services.tsx?raw';
import blogPostSource from '../../../src/pages/BlogPost.tsx?raw';
import { LANGUAGES } from '../../../middleware/types';
import { localizedPath, quoteRequestRedirectTarget } from '../../../middleware/slugs';
import { buildLlmsTxt } from '../../../middleware/llms';
import { NOT_FOUND_COPY } from '../../../middleware/labels/notFoundLabels';
import { articleSchema, contentPageSchemaFromRow, organizationSchema, serviceSchema, serviceSchemaFromRow, websiteSchemaFromRow, ORGANIZATION_ID } from '../../../middleware/schema';
import { renderNotFound, notFoundLinks } from '../../../middleware/renderers/notFound';
import { articleDocumentTitle, rowTitle, staticPageTitle } from '../../../middleware/titles';
import { getMeta } from '../../../middleware/meta';
import { finalise, FILE_CONTENT_TYPES, SECURITY_HEADERS } from '../src/preview';
import { parseRoute } from '../src/seo/handler';
import { AssetsStub, CASES, runMiddleware, runWorker } from './helpers/seo-harness';
import { MemoryKV } from './helpers/kv';
import type { Env } from '../src/env';

const ARTICLE = 'spot-welding-vs-riveting-strength-comparisons-for-assembly';
const processEnv = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

function flagsOn(): MemoryKV {
  const kv = new MemoryKV();
  kv.store.set('seo.strict_404', JSON.stringify({ enabled: true }));
  return kv;
}

// The repository's index.html as the SPA fallback for every path (no real files).
function realShell(): AssetsStub {
  const binding = {
    requests: [] as Array<{ method: string; url: string }>,
    fetch: async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const request = new Request(input instanceof URL ? input.href : input, init);
      binding.requests.push({ method: request.method, url: request.url });
      return new Response(request.method === 'HEAD' ? null : repoIndexHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', etag: '"repo-shell"' } });
    },
    asBinding(): Fetcher {
      return { fetch: binding.fetch, connect: () => { throw new Error('not supported'); } } as unknown as Fetcher;
    },
  };
  return binding as unknown as AssetsStub;
}

function head(html: string): string {
  return html.slice(0, html.indexOf('</head>'));
}

function jsonLd(html: string): Array<Record<string, unknown>> {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]) as Record<string, unknown>);
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('real 404s (seo.strict_404)', () => {
  // One probe per class the brief names: unknown path, unknown blog slug, unknown service, an unknown page
  // (/en/careers), deeper paths, and the localized forms.
  const PROBES = [
    '/en/careers', '/de/karriere', '/en/zz-unknown', '/en/zz/zz', '/en/zz/zz/zz',
    '/en/services/zz-unknown', '/de/dienstleistungen/zz-unknown', '/fi/palvelut/zz-unknown',
    '/en/blog/zz-missing-article', '/sv/blogg/zz-missing-article', `/en/blog/${ARTICLE}/zz`,
  ];

  it('flag off (default): null (soft 404) for every probe', async () => {
    for (const path of PROBES) {
      const run = await runWorker(path, { emptyForUnknown: true });
      expect(run.result, path).toBeNull();
    }
  });

  it('flag on: 404 with the localized not-found body, links, robots noindex, no canonical or hreflang', async () => {
    for (const path of PROBES) {
      const run = await runWorker(path, { emptyForUnknown: true, flags: flagsOn(), assets: realShell() });
      const lang = path.split('/')[1] as keyof typeof NOT_FOUND_COPY;
      expect(run.outcome?.status, path).toBe(404);
      const body = run.outcome!.body;
      expect(body).toContain(`<html lang="${lang}"`);
      expect(body).toContain(`<h1>${NOT_FOUND_COPY[lang].h1}</h1>`);
      expect(body).toContain(`<title>${NOT_FOUND_COPY[lang].title} | Microns Hub</title>`);
      expect(body).toContain('<meta name="robots" content="noindex" />');
      for (const href of [localizedPath(lang, 'services-index'), localizedPath(lang, 'quote'), localizedPath(lang, 'blog-index')]) {
        expect(body, `${path} links ${href}`).toContain(`href="${href}"`);
      }
      expect(body).not.toContain('rel="canonical"');
      expect(body).not.toContain('hreflang=');
      expect(jsonLd(body)).toEqual([]);
    }
  });

  it('a missing article answers not-found (404), never a redirect to the blog index', async () => {
    const run = await runWorker('/en/blog/zz-missing-article', { emptyForUnknown: true, flags: flagsOn() });
    expect(run.outcome?.status).toBe(404);
    expect(run.outcome?.headers.some(([k]) => k === 'location')).toBe(false);
    // React: BlogPost renders NotFound instead of navigating to the index.
    expect(blogPostSource).not.toMatch(/navigate\(`\/\$\{currentLang\}\/\$\{getBlogSlug\(currentLang\)\}`\);\s*\/\/ Redirect/);
    expect(blogPostSource).toContain('<NotFound />');
  });

  it('existing documents and client routes are unchanged with the flag on', async () => {
    for (const path of ['/en', '/en/services', '/en/services/cnc-machining', '/en/blog', `/en/blog/${ARTICLE}`, '/en/about', '/fi/meista', '/en/quote']) {
      const run = await runWorker(path, { flags: flagsOn() });
      expect(run.outcome?.status, path).toBe(200);
    }
    for (const path of ['/en/login', '/en/quote/success', '/de/angebot/success', '/en/contact/success']) {
      const run = await runWorker(path, { emptyForUnknown: true, flags: flagsOn() });
      expect(run.outcome?.status ?? 200, path).toBe(200);
    }
  });

  it('middleware.ts mirrors the 404 document when SEO_STRICT_404=true, and stays soft by default', async () => {
    const saved = processEnv.SEO_STRICT_404;
    try {
      delete processEnv.SEO_STRICT_404;
      const off = await runMiddleware('/en/careers', { emptyForUnknown: true });
      expect(off.outcome).toBeNull();
      processEnv.SEO_STRICT_404 = 'true';
      for (const path of ['/en/careers', '/en/blog/zz-missing-article', '/en/services/zz-unknown']) {
        const mw = await runMiddleware(path, { emptyForUnknown: true });
        const wk = await runWorker(path, { emptyForUnknown: true, flags: flagsOn() });
        expect(mw.outcome?.status, path).toBe(404);
        expect(mw.outcome!.body, path).toBe(wk.outcome!.body);
      }
      expect((await runMiddleware('/en/login', { emptyForUnknown: true })).outcome).toBeNull();
      // Review: a failed lookup (no anon key, so Supabase cannot be asked) is not a missing page: stay soft.
      for (const path of ['/en/blog/zz-lookup-failed-article', '/en/education', '/en/privacy-policy']) {
        expect((await runMiddleware(path, { emptyForUnknown: true, anonKey: null })).outcome, path).toBeNull();
      }
      expect((await runMiddleware('/en/about.html', { emptyForUnknown: true })).outcome).toBeNull();
    } finally {
      if (saved === undefined) delete processEnv.SEO_STRICT_404;
      else processEnv.SEO_STRICT_404 = saved;
    }
  });

  it('renderNotFound has copy for all 14 languages', () => {
    for (const lang of LANGUAGES) {
      const nf = renderNotFound(lang);
      expect(nf.bodyHtml).toContain(`<h1>${NOT_FOUND_COPY[lang].h1}</h1>`);
      expect(new Set(Object.values(NOT_FOUND_COPY[lang])).size).toBeGreaterThanOrEqual(6);
      // Review: H2 of the popular-pages list (same as React NotFound), links to home, quote and five popular pages.
      expect(nf.bodyHtml).toContain(`<h2 id="nf-popular">${NOT_FOUND_COPY[lang].listHeading}</h2>`);
      expect((nf.bodyHtml.match(/<h2[ >]/g) ?? []).length).toBe(1);
      const { home, quote, popular } = notFoundLinks(lang);
      expect(popular).toHaveLength(5);
      for (const href of [home, quote, ...popular.map((p) => p.href)]) expect(nf.bodyHtml).toContain(`href="${href}"`);
    }
  });
});

describe('/{lang}/quote-request -> /{lang}/<quote>', () => {
  it('301 with the query string kept, same answer on both implementations', async () => {
    for (const lang of LANGUAGES) {
      const path = `/${lang}/quote-request?utm_source=x&a=1`;
      const wk = await runWorker(path);
      const mw = await runMiddleware(path);
      expect(wk.outcome?.status).toBe(301);
      expect(wk.outcome?.headers).toEqual([['location', `${localizedPath(lang, 'quote')}?utm_source=x&a=1`]]);
      expect(mw.outcome).toEqual(wk.outcome);
    }
    expect(quoteRequestRedirectTarget('/en/quote-request/')).toBe('/en/quote');
    expect(quoteRequestRedirectTarget('/en/quote-request/x')).toBeNull();
    expect(quoteRequestRedirectTarget('/quote-request')).toBeNull();
  });
});

describe('one source of head tags', () => {
  const documents = CASES.filter((c) => c.expect === 'document');

  it('every Worker document has exactly one canonical, unique hreflang links incl. x-default, one robots, one Organization', async () => {
    for (const c of documents) {
      const run = await runWorker(c.path, { overrides: c.overrides, assets: realShell() });
      const html = run.outcome!.body;
      const h = head(html);
      expect(h.match(/rel="canonical"/g)?.length, c.path).toBe(1);
      const langs = [...h.matchAll(/hreflang="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(langs).size, `${c.path} duplicate hreflang`).toBe(langs.length);
      // page 2+ of a blog listing has no hreflang on purpose (rebuild Phase 2 item 8: page counts differ per language)
      const paged = parseBlogPage(new URL(c.path, 'https://x').search).page > 1;
      if (paged) expect(langs, c.path).toEqual([]);
      else expect(langs, c.path).toContain('x-default');
      const route = parseRoute(new URL(c.path, 'https://x').pathname);
      if (route?.type !== 'blog-article' && !paged) expect(langs.length, c.path).toBe(15);
      expect(h.match(/<meta name="robots"/g)?.length, c.path).toBe(1);
      const nodes = jsonLd(html);
      expect(nodes.filter((n) => n['@type'] === 'Organization').length, c.path).toBe(1);
      expect(nodes.filter((n) => n['@type'] === 'BreadcrumbList').length, c.path).toBe(1);
      expect(html, c.path).not.toContain('SearchAction');
      expect(html, c.path).not.toMatch(/4-9 day/);
    }
  });

  it('the shell carries no structured data, canonical or hreflang of its own, and links the manifest', () => {
    expect(head(repoIndexHtml)).not.toContain('application/ld+json');
    expect(head(repoIndexHtml)).not.toContain('rel="canonical"');
    expect(head(repoIndexHtml)).not.toContain('hreflang');
    expect(repoIndexHtml).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(repoIndexHtml).not.toMatch(/platform connects you|leading on-demand/);
  });

  it('React adds no canonical, hreflang, robots or JSON-LD on Worker-rendered routes', () => {
    for (const [name, src] of [['SEOMeta', seoMetaSource], ['ServicePage', servicePageSource], ['Services', servicesSource], ['BlogPost', blogPostSource]] as const) {
      // hrefLang on an <a> (the outbound source links of an article, SEO audit Phase 2.4) is a link attribute, not
      // an alternate: only <link ... hrefLang> would compete with the Worker's head tags.
      expect(src, name).not.toMatch(/rel="canonical"|<link[^>]*hrefLang=|ld\+json/);
    }
    for (const [name, src] of [['ServicePage', servicePageSource], ['Services', servicesSource], ['BlogPost', blogPostSource]] as const) {
      expect(src, name).not.toMatch(/name="robots"/);
    }
    // p4-misc-pages: SEOMeta changes the one robots tag in place, only behind the explicit `noindex` prop (not-found,
    // terms placeholder, quote confirmation); it never adds a second tag and never touches indexable routes.
    expect(seoMetaSource).toContain('useNoindex(noindex)');
    expect(seoMetaSource).toContain("noindex = false");
    expect(servicePageSource).not.toContain('/en/services/${slug}');
  });

  it('review: meta descriptions without unconfirmed claims (quote time, platform positioning)', () => {
    for (const lang of LANGUAGES) {
      for (const type of ['quote', 'about'] as const) {
        const d = getMeta({ lang, type, pathAfterLang: type }).description;
        expect(d, `${lang} ${type}`).toBeTruthy();
        expect(d, `${lang} ${type}`).not.toMatch(/24|platform|plattform|plateforme|plataforma|piattaforma|platforma/i);
      }
    }
  });

  it('titles: the shared helpers give the Worker title', () => {
    for (const lang of LANGUAGES) {
      expect(getMeta({ lang, type: 'homepage', pathAfterLang: '' }).title).toBe(staticPageTitle('homepage', lang));
      expect(getMeta({ lang, type: 'blog-index', pathAfterLang: 'blog' }).title).toBe(staticPageTitle('blog-index', lang));
      expect(staticPageTitle('homepage', lang)).not.toContain('Welcome to');
    }
    expect(rowTitle('CNC machining')).toBe('CNC machining | Microns Hub');
    expect(rowTitle('About Microns Hub')).toBe('About Microns Hub');
    expect(articleDocumentTitle({ meta_title: null, title: 'A' })).toBe('A');
    expect(articleDocumentTitle({ meta_title: 'M', title: 'A' })).toBe('M');
  });
});

describe('structured data', () => {
  it('Organization: legal name, logo, full address, VAT, contact point, Europe; no lead time, no sameAs', () => {
    const org = JSON.parse(organizationSchema()) as Record<string, any>;
    expect(org['@id']).toBe(ORGANIZATION_ID);
    expect(org.legalName).toBe('MICRONS HUB DV Ε.Ε.');
    expect(org.logo.url).toBe('https://www.micronshub.eu/logo.png');
    expect(org.address).toEqual({
      '@type': 'PostalAddress', streetAddress: 'Industrial Area, Street B 4', postalCode: '71601',
      addressLocality: 'Heraklion', addressRegion: 'Crete', addressCountry: 'GR',
    });
    expect(org.vatID).toBe('EL803129638');
    expect(org.contactPoint).toMatchObject({ telephone: '+30 697 007 7401', email: 'info@micronshub.eu' });
    expect(org.areaServed).toEqual({ '@type': 'Place', name: 'Europe' });
    expect(org.sameAs).toBeUndefined();
    expect(JSON.stringify(org)).not.toMatch(/day|ISO 9001|certif|network|marketplace/i);
  });

  it('Service: provider by @id, areaServed, serviceType, offer catalog from the row capabilities, no InStock offer', () => {
    const row = { h1: 'CNC machining', meta_description: 'd', capabilities: [{ label: '5-axis milling', detail: 'x' }, { label: 'Turning', detail: '' }] };
    const svc = JSON.parse(serviceSchemaFromRow(row, 'https://www.micronshub.eu/en/services/cnc-machining', 'en')) as Record<string, any>;
    expect(svc.provider).toEqual({ '@id': ORGANIZATION_ID });
    expect(svc.serviceType).toBe('CNC machining');
    expect(svc.areaServed).toEqual({ '@type': 'Place', name: 'Europe' });
    expect(svc.hasOfferCatalog.itemListElement.map((o: any) => o.itemOffered.name)).toEqual(['5-axis milling', 'Turning']);
    expect(svc.offers).toBeUndefined();
    expect(JSON.stringify(svc)).not.toContain('InStock');
    const fallback = JSON.parse(serviceSchema('de', 'sheet-metal')) as Record<string, any>;
    expect(fallback.offers).toBeUndefined();
    expect(fallback.provider).toEqual({ '@id': ORGANIZATION_ID });
  });

  it('Article: real headline, Person author only when named, image only when real, dateModified from updated_at', () => {
    const base = { lang: 'en' as const, headline: 'Spot welding vs riveting', description: 'd', createdAt: '2026-01-01T00:00:00Z', url: 'u' };
    const a = JSON.parse(articleSchema({ ...base, updatedAt: '2026-03-04T00:00:00Z', image: null })) as Record<string, any>;
    expect(a.headline).toBe('Spot welding vs riveting');
    // Named author (owner request 18-19 Dec 2026): a Person with the LinkedIn profile, working for the Organization.
    expect(a.author).toMatchObject({ '@type': 'Person', name: 'Dimitris Vardalachakis', worksFor: { '@id': ORGANIZATION_ID } });
    expect(a.author.sameAs[0]).toMatch(/^https:\/\/www\.linkedin\.com\/in\//);
    expect(a.image).toBeUndefined();
    expect(a.dateModified).toBe('2026-03-04T00:00:00Z');
    const b = JSON.parse(articleSchema({ ...base, updatedAt: null, image: 'https://www.micronshub.eu/logo.png', authorName: 'Jane Doe' })) as Record<string, any>;
    expect(b.author).toEqual({ '@type': 'Person', name: 'Jane Doe' });
    expect(b.image).toBeUndefined();
    expect(b.dateModified).toBe(base.createdAt);
  });

  it('the article page uses the article title as headline and carries a breadcrumb', async () => {
    const run = await runWorker(`/en/blog/${ARTICLE}`);
    const nodes = jsonLd(run.outcome!.body);
    const article = nodes.find((n) => n['@type'] === 'TechArticle')!;
    const title = run.outcome!.body.match(/<h1>([^<]*)<\/h1>/)![1];
    expect(article.headline).toBe(title.replace(/&amp;/g, '&'));
    const crumbs = nodes.find((n) => n['@type'] === 'BreadcrumbList') as { itemListElement: unknown[] };
    // Home > Blog > category > article (rebuild Phase 2 item 8 added the category level).
    expect(crumbs.itemListElement).toHaveLength(4);
  });

  it('WebSite has no SearchAction; content pages point at the Organization instead of a second one', () => {
    expect(websiteSchemaFromRow(null)).not.toContain('SearchAction');
    const about = JSON.parse(contentPageSchemaFromRow({
      language: 'en', title: 'About', meta_description: 'd', schema_type: 'AboutPage',
      structured_data: { organization: { name: 'X', numberOfEmployees: 50 } },
    }, 'u')) as Record<string, any>;
    expect(about.mainEntity).toEqual({ '@id': ORGANIZATION_ID });
    const odd = JSON.parse(contentPageSchemaFromRow({ language: 'en', title: 'T', meta_description: 'd', schema_type: 'Organization' }, 'u'));
    expect(odd['@type']).toBe('WebPage');
  });
});

describe('response headers', () => {
  function env(extra: Partial<Env> = {}): Env {
    return { SITE_ORIGIN: 'https://www.micronshub.eu', PREVIEW_HOSTNAMES: '', ...extra } as Env;
  }

  it('security headers on pages, assets, API answers and tenant hosts; HSTS only behind HSTS_VALUE', () => {
    for (const url of ['https://www.micronshub.eu/en', 'https://www.micronshub.eu/assets/x.js', 'https://www.micronshub.eu/api/x', 'https://laserkritis.micronshub.eu/', 'https://custom-domain.example/']) {
      const res = finalise(new Response('x'), new Request(url), env());
      for (const [name, value] of SECURITY_HEADERS) expect(res.headers.get(name), `${url} ${name}`).toBe(value);
      expect(res.headers.get('Strict-Transport-Security'), url).toBeNull();
    }
    const hsts = finalise(new Response('x'), new Request('https://www.micronshub.eu/en'), env({ HSTS_VALUE: 'max-age=31536000' }));
    expect(hsts.headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
    const tenant = finalise(new Response('x'), new Request('https://laserkritis.micronshub.eu/'), env({ HSTS_VALUE: 'max-age=31536000' }));
    expect(tenant.headers.get('Strict-Transport-Security')).toBeNull();
  });

  it('a handler CSP (storage objects) is not overwritten', () => {
    const res = finalise(new Response('x', { headers: { 'Content-Security-Policy': "default-src 'none'; sandbox" } }), new Request('https://www.micronshub.eu/storage/v1/object/public/a.svg'), env());
    expect(res.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
  });

  it('content types of /llms.txt and /manifest.webmanifest (200 only)', () => {
    for (const [path, type] of FILE_CONTENT_TYPES) {
      const ok = finalise(new Response('x', { headers: { 'Content-Type': 'application/octet-stream' } }), new Request(`https://www.micronshub.eu${path}`), env());
      expect(ok.headers.get('Content-Type')).toBe(type);
      const missing = finalise(new Response('x', { status: 404, headers: { 'Content-Type': 'text/html' } }), new Request(`https://www.micronshub.eu${path}`), env());
      expect(missing.headers.get('Content-Type')).toBe('text/html');
    }
  });
});

describe('site files', () => {
  it('public/llms.txt is generated from middleware/llms.ts and lists the key URLs of every language', () => {
    expect(llmsTxt).toBe(buildLlmsTxt());
    expect(llmsTxt).toContain('direct manufacturer');
    expect(llmsTxt).not.toMatch(/supplier network|marketplace|no markups/i);
    for (const lang of LANGUAGES) {
      for (const type of ['homepage', 'services-index', 'quote', 'blog-index'] as const) {
        expect(llmsTxt).toContain(`(https://www.micronshub.eu${localizedPath(lang, type)})`);
      }
    }
  });

  it('manifest: name, existing icons, theme and background colours', () => {
    const m = JSON.parse(manifestRaw) as { name: string; theme_color: string; background_color: string; icons: Array<{ src: string; sizes: string }> };
    expect(m.name).toBe('Microns Hub');
    expect(m.theme_color).toBe('#23282B');
    expect(m.background_color).toBe('#FFFFFF');
    expect(m.icons.map((i) => i.src)).toEqual(['/icons/icon-192.png', '/icons/icon-512.png']);
  });

  it('robots.txt keeps the old rules and blocks the portals and the data plane', () => {
    for (const rule of ['Disallow: /dashboard', 'Disallow: /api/', 'Disallow: /login', 'Sitemap: https://www.micronshub.eu/sitemap-complete.xml',
      'Disallow: /customer', 'Disallow: /partner', 'Disallow: /rest/', 'Disallow: /auth/', 'Disallow: /storage/', 'Disallow: /functions/']) {
      expect(robotsTxt.split('\n')).toContain(rule);
    }
    // the calculator pages read it in the browser (roadmap WP 7.6)
    expect(robotsTxt.split('\n')).toContain('Allow: /api/tools');
  });
});
