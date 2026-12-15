import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Dependency stubs: the router is tested independently of the SEO handler and the /api forward.
vi.mock('../src/seo/handler', () => ({
  handleSeo: vi.fn(),
}));
vi.mock('../src/api/forward', () => ({
  handleApi: vi.fn(),
}));
// Real implementations, wrapped so calls can be counted or a throw injected.
vi.mock('../src/sitemap', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../src/sitemap')>();
  return { ...mod, handleSitemap: vi.fn(mod.handleSitemap) };
});
vi.mock('../src/preview', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../src/preview')>();
  return { ...mod, finalise: vi.fn(mod.finalise) };
});

import worker from '../src/index';
import { handleApi } from '../src/api/forward';
import type { Env } from '../src/env';
import { finalise } from '../src/preview';
import { handleSeo } from '../src/seo/handler';
import { handleSitemap } from '../src/sitemap';

const PREVIEW = 'https://microns-site.example.workers.dev';
const PROD = 'https://www.micronshub.eu';
const LANG_PATH = /^\/(en|de|fr|es|it|nl|pl|pt|sv|da|fi|nb|hu|cs)(\/.*)?$/;
const SHELL = '<!doctype html><html><body><div id="root"></div></body></html>';
const SITEMAP_LANG_BLOB = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset><url><loc>https://www.micronshub.eu/en</loc></url></urlset>';

// dist/ stand-in for env.ASSETS with not_found_handling "single-page-application" and html_handling "none".
const FILES: Record<string, { body: string; type: string }> = {
  '/index.html': { body: SHELL, type: 'text/html' },
  '/robots.txt': { body: 'User-agent: *\n', type: 'text/plain' },
  '/zohoverify/index.html': { body: 'zoho', type: 'text/html' },
  '/en/index.html': { body: 'prerendered en', type: 'text/html' },
  '/en/services/index.html': { body: 'prerendered en/services (Helmet head, no #seo-content)', type: 'text/html' },
};

function makeAssets() {
  return {
    fetch: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      const { pathname } = new URL(request.url);
      const file = FILES[pathname === '/' ? '/index.html' : pathname] ?? FILES['/index.html'];
      const etag = `"${file === FILES['/index.html'] ? 'shell' : pathname}"`;
      return new Response(request.method === 'HEAD' ? null : file.body, {
        status: 200,
        headers: { 'Content-Type': file.type, ETag: etag },
      });
    }),
  };
}

let assets: ReturnType<typeof makeAssets>;
let env: Env;
let pending: Promise<unknown>[];
let errorSpy: ReturnType<typeof vi.spyOn>;

const ctx = () =>
  ({
    waitUntil: (p: Promise<unknown>) => {
      pending.push(p);
    },
    passThroughOnException: () => {},
    props: {},
  }) as unknown as ExecutionContext;

function call(path: string, init: RequestInit = {}, origin = PREVIEW): Promise<Response> {
  return worker.fetch(new Request(new URL(path, origin), init), env, ctx());
}

beforeEach(() => {
  assets = makeAssets();
  env = {
    ASSETS: assets,
    SEO_CACHE: {},
    FLAGS: {},
    SUPABASE_URL: 'https://cfjrtmtaitwzggzpkhxi.supabase.co',
    SUPABASE_ANON_KEY: 'test-anon-key-not-a-secret',
    SITE_ORIGIN: PROD,
    PREVIEW_HOSTNAMES: '',
    SEO_STRICT_404: 'false',
    API_FORWARD_ORIGIN: PROD,
    DIRECTORY_INDEX_EMULATION: 'true',
  } as unknown as Env;
  pending = [];
  vi.mocked(handleSeo).mockReset();
  vi.mocked(handleSeo).mockImplementation(async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (!LANG_PATH.test(pathname) || pathname.endsWith('/index.html')) return null;
    return new Response(request.method === 'HEAD' ? null : `<html>seo ${pathname}</html>`, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'X-Seo-Source': 'i18n',
      },
    });
  });
  vi.mocked(handleApi).mockReset();
  vi.mocked(handleApi).mockImplementation(async () => Response.json({ forwarded: true }));
  vi.mocked(handleSitemap).mockClear();
  vi.mocked(finalise).mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.endsWith('/sitemaps/sitemap-en.xml')) return new Response(SITEMAP_LANG_BLOB);
      throw new Error(`unexpected fetch ${url}`);
    }),
  );
  vi.stubGlobal('caches', undefined);
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  errorSpy.mockRestore();
});

describe('router order', () => {
  it('1: a redirect source inside a language path redirects before the SEO handler', async () => {
    const res = await call('/en/dawycena?x=1');
    expect(res.status).toBe(308);
    expect(res.headers.get('Location')).toBe('/pl/wycena?x=1');
    expect(handleSitemap).not.toHaveBeenCalled();
    expect(handleSeo).not.toHaveBeenCalled();
    expect(assets.fetch).not.toHaveBeenCalled();
  });

  it('1: redirects every method', async () => {
    for (const method of ['GET', 'HEAD', 'POST', 'OPTIONS']) {
      const res = await call('/deorcamento', { method });
      expect(res.status).toBe(308);
      expect(res.headers.get('Location')).toBe('/de/angebot');
    }
  });

  it('2: sitemap paths are answered before /api and the SEO handler', async () => {
    const res = await call('/sitemap-en.xml');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/xml; charset=utf-8');
    expect(await res.text()).toBe(SITEMAP_LANG_BLOB);
    expect(handleApi).not.toHaveBeenCalled();
    expect(handleSeo).not.toHaveBeenCalled();
  });

  it('2: /api/sitemap is handled locally (not forwarded) and still gets the /api CORS headers', async () => {
    const res = await call('/api/sitemap?type=lang&lang=en');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(SITEMAP_LANG_BLOB);
    expect(handleApi).not.toHaveBeenCalled();
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('GET,OPTIONS,PATCH,DELETE,POST,PUT');
  });

  it('3: other /api/* paths are forwarded, with CORS from finalise', async () => {
    const res = await call('/api/emails?action=contact', { method: 'OPTIONS' });
    expect(handleApi).toHaveBeenCalledTimes(1);
    expect(vi.mocked(handleApi).mock.calls[0][0].method).toBe('OPTIONS');
    expect(await res.json()).toEqual({ forwarded: true });
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(handleSeo).not.toHaveBeenCalled();
  });

  it('3: /api without a slash and /apix are not /api/*', async () => {
    await call('/api');
    await call('/apix/y');
    expect(handleApi).not.toHaveBeenCalled();
    expect(assets.fetch).toHaveBeenCalled();
  });

  it('4: language paths go to the SEO handler', async () => {
    const res = await call('/en/services');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('<html>seo /en/services</html>');
    expect(res.headers.get('X-Seo-Source')).toBe('i18n');
    expect(handleSeo).toHaveBeenCalledTimes(1);
    expect(assets.fetch).not.toHaveBeenCalled();
  });

  it('4 -> 6: null from the SEO handler falls through to static', async () => {
    const res = await call('/en/index.html');
    expect(handleSeo).toHaveBeenCalledTimes(1);
    expect(await res.text()).toBe('prerendered en');
  });

  it('6: non-language paths reach static (asset or SPA shell with 200)', async () => {
    const robots = await call('/robots.txt');
    expect(await robots.text()).toBe('User-agent: *\n');
    const unknown = await call('/zz-parity-404');
    expect(unknown.status).toBe(200);
    expect(await unknown.text()).toBe(SHELL);
    // SEO work order 2026-12-15 (Phase 3.1): / is a 301 to /en, before the SEO handler.
    const root = await call('/');
    expect(root.status).toBe(301);
    expect(root.headers.get('Location')).toBe('/en');
    expect(handleSeo).toHaveBeenCalledTimes(2);
    expect(handleApi).not.toHaveBeenCalled();
  });

  it('5: directory index emulation when DIRECTORY_INDEX_EMULATION is "true"', async () => {
    expect(await (await call('/zohoverify/')).text()).toBe('zoho');
    expect(await (await call('/zohoverify')).text()).toBe('zoho');
  });

  it('5: no directory index emulation when DIRECTORY_INDEX_EMULATION is "false"', async () => {
    env.DIRECTORY_INDEX_EMULATION = 'false';
    expect(await (await call('/zohoverify/')).text()).toBe(SHELL);
    expect(assets.fetch).toHaveBeenCalledTimes(1);
    expect(new URL((assets.fetch.mock.calls[0][0] as Request).url).pathname).toBe('/zohoverify/');
  });
});

describe('finalise', () => {
  it('is applied exactly once per request on every step', async () => {
    const paths = ['/en/dawycena', '/sitemap-en.xml', '/api/emails', '/en/services', '/zz', '/zohoverify/'];
    for (const path of paths) {
      vi.mocked(finalise).mockClear();
      const res = await call(path);
      expect(finalise, path).toHaveBeenCalledTimes(1);
      expect(res.headers.get('X-Robots-Tag'), path).toBe('noindex');
    }
  });

  it('adds no X-Robots-Tag on the production host', async () => {
    const res = await call('/en/services', {}, PROD);
    expect(res.headers.has('X-Robots-Tag')).toBe(false);
  });
});

describe('Phase 3.1: canonical addresses, strict 404, app routes', () => {
  it('301s in one hop, query kept', async () => {
    for (const [from, to] of [
      ['/EN/', '/en'], ['/en/home', '/en'], ['/fi/blog/x?y=1', '/fi/blogi/x?y=1'], ['/sv/blog', '/sv/blogg'], ['/nb/blog/category/cnc', '/nb/blogg/category/cnc'],
      ['/cookie-policy', '/en/cookie-policy'], ['/quote-request', '/en/quote'], ['/services/', '/en/services'], ['/blog/some-slug', '/en/blog/some-slug'],
      ['/en/services/cnc-machining/', '/en/services/cnc-machining'], ['/fi/palvelut/cnc-tyosto', '/fi/palvelut/cnc-ty%C3%B6st%C3%B6'], ['/en/injection-molding', '/en/services/injection-molding'],
    ]) {
      const res = await call(from);
      expect(res.status, from).toBe(301);
      expect(res.headers.get('Location'), from).toBe(to);
    }
    expect((await call('/en', { method: 'POST' })).status).not.toBe(301);
  });

  it('strict: an unknown language-less path is a 404 with noindex; files and app routes are not', async () => {
    env.SEO_STRICT_404 = 'true';
    const res = await call('/zz-parity-404');
    expect(res.status).toBe(404);
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    expect((await call('/robots.txt')).status).toBe(200);
    // On the production host (preview hosts get noindex on every answer anyway).
    expect((await call('/en/services', {}, PROD)).headers.get('X-Robots-Tag')).toBeNull();
    const login = await call('/dashboard/blog', {}, PROD);
    expect(login.status).toBe(200);
    expect(await login.text()).toBe(SHELL);
    expect(login.headers.get('X-Robots-Tag')).toBe('noindex');
  });

  it('flag off: the unknown path keeps the shell with 200', async () => {
    const res = await call('/zz-parity-404');
    expect(res.status).toBe(200);
  });
});

describe('HEAD', () => {
  it.each(['/en/services', '/sitemap-en.xml', '/zz', '/robots.txt', '/api/sitemap?type=lang&lang=en'])(
    'HEAD %s: same status and headers as GET, empty body',
    async (path) => {
      const get = await call(path);
      const head = await call(path, { method: 'HEAD' });
      expect(head.status).toBe(get.status);
      // On the wire GET also carries Content-Length (the runtime sets it from the body); HEAD of a static file
      // carries it explicitly (headFromAssets), so it is compared against the GET body length instead.
      const withoutLength = (h: Headers) => [...h.entries()].filter(([name]) => name !== 'content-length');
      expect(withoutLength(head.headers)).toEqual(withoutLength(get.headers));
      const getBytes = new TextEncoder().encode(await get.text()).byteLength;
      if (head.headers.has('Content-Length')) expect(head.headers.get('Content-Length')).toBe(String(getBytes));
      expect(head.body).toBeNull();
      expect(await head.text()).toBe('');
    },
  );

  it.each(['/zz', '/robots.txt', '/zohoverify/', '/index.html'])(
    'HEAD %s (static step): Content-Length is the GET body length, assets read as GET',
    async (path) => {
      const get = await call(path);
      const getBytes = new TextEncoder().encode(await get.text()).byteLength;
      assets.fetch.mockClear();
      const head = await call(path, { method: 'HEAD' });
      expect(head.headers.get('Content-Length')).toBe(String(getBytes));
      expect(head.body).toBeNull();
      const methods = assets.fetch.mock.calls.map(([input, init]) =>
        (input instanceof Request ? input : new Request(String(input), init)).method);
      expect(methods.at(-1)).toBe('GET');
    },
  );

  it('HEAD on a language path (SEO step) is not given a Content-Length by the router', async () => {
    const head = await call('/en/services', { method: 'HEAD' });
    expect(head.headers.has('Content-Length')).toBe(false);
  });
});

describe('errors', () => {
  it('a throw in the sitemap step on a public sitemap URL answers 500 (Vercel: crashing Function), never the shell', async () => {
    for (const path of ['/sitemap.xml', '/sitemap-complete.xml', '/sitemap-de.xml']) {
      vi.mocked(handleSitemap).mockRejectedValueOnce(new Error('boom'));
      vi.mocked(finalise).mockClear();
      const res = await call(path);
      expect(res.status, path).toBe(500);
      expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
      expect(await res.text()).toBe('Internal Server Error');
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
      expect(finalise).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(`[microns-site] router step sitemap failed: GET ${path}`, expect.any(Error));
    }
    expect(handleSeo).not.toHaveBeenCalled();
    expect(handleApi).not.toHaveBeenCalled();
    expect(assets.fetch).not.toHaveBeenCalled();
  });

  it('a throw in the sitemap step on /api/sitemap is logged and falls through to the /api forward', async () => {
    vi.mocked(handleSitemap).mockRejectedValueOnce(new Error('boom'));
    const res = await call('/api/sitemap?type=index');
    expect(handleApi).toHaveBeenCalledTimes(1);
    expect(await res.json()).toEqual({ forwarded: true });
    expect(errorSpy).toHaveBeenCalledWith('[microns-site] router step sitemap failed: GET /api/sitemap', expect.any(Error));
  });

  it('a throw in the SEO step answers 500 (Vercel MIDDLEWARE_INVOCATION_FAILED), never the prerendered file (H-8)', async () => {
    for (const path of ['/en/services', '/en']) {
      vi.mocked(handleSeo).mockRejectedValueOnce(new Error('boom'));
      vi.mocked(finalise).mockClear();
      const res = await call(path);
      expect(res.status, path).toBe(500);
      expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
      expect(await res.text()).toBe('Internal Server Error');
      expect(finalise).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(`[microns-site] router step seo failed: GET ${path}`, expect.any(Error));
    }
    expect(assets.fetch).not.toHaveBeenCalled();
  });

  it('null (not a throw) from the SEO handler on a prerendered language path still reaches static', async () => {
    vi.mocked(handleSeo).mockResolvedValueOnce(null);
    expect(await (await call('/en/services')).text()).toBe('prerendered en/services (Helmet head, no #seo-content)');
  });

  it('a throw in the static step answers 500 text/plain, still finalised once', async () => {
    assets.fetch.mockRejectedValue(new Error('assets down'));
    vi.mocked(finalise).mockClear();
    const res = await call('/zz');
    expect(res.status).toBe(500);
    expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(await res.text()).toBe('Internal Server Error');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(finalise).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('[microns-site] router step static failed: GET /zz', expect.any(Error));
  });

  it('a throw in the /api step answers 500', async () => {
    vi.mocked(handleApi).mockRejectedValueOnce(new Error('boom'));
    const res = await call('/api/emails');
    expect(res.status).toBe(500);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
});
