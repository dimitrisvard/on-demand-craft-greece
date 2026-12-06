// src/integrations/supabase/data-url.ts (PHASE7_SPEC.md §4.15.1, F7-7, F7-32): a page served over https on a
// micronshub host or a listed preview host talks to its own origin only in a build with VITE_DATA_SAME_ORIGIN = '1';
// every other build and host keeps VITE_SUPABASE_URL as given (the Vercel build never sets the variable).
// Globals: describe/it/expect/vi (tests/frontend-api/vitest.config.mjs).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PUBLIC_ANON_KEY,
  dataAnonKey,
  dataBaseUrl,
  isDataHost,
  previewHostsOf,
  resolveAnonKey,
  resolveDataUrl,
  usesSameOrigin,
  type DataEnv,
  type Loc,
} from '@/integrations/supabase/data-url';

const BUILD_URL = 'https://build-data.example.test';
const PREVIEW = 'staging-site.example-preview.test';

function loc(url: string): Loc {
  const u = new URL(url);
  return { protocol: u.protocol, hostname: u.hostname, origin: u.origin };
}

function env(over: Partial<DataEnv> = {}): DataEnv {
  return { VITE_SUPABASE_URL: BUILD_URL, VITE_SUPABASE_ANON_KEY: 'build-anon-key', VITE_DATA_SAME_ORIGIN: '1', VITE_DATA_PREVIEW_HOSTS: PREVIEW, ...over };
}

/** Moves the jsdom page to `url` (vitest exposes the JSDOM instance as the global `jsdom`). */
function servePageAt(url: string): void {
  (globalThis as unknown as { jsdom: { reconfigure(o: { url: string }): void } }).jsdom.reconfigure({ url });
}

describe('isDataHost', () => {
  it.each([
    ['micronshub.eu'],
    ['www.micronshub.eu'],
    ['acme.micronshub.eu'],
    ['acme-tools-2.micronshub.eu'],
    ['WWW.MicronsHub.EU'],
    ['www.micronshub.eu.'],
  ])('%s is a data host', (host) => {
    expect(isDataHost(host, [])).toBe(true);
  });

  it.each([
    ['a.b.micronshub.eu', 'two labels in front of the apex'],
    ['-acme.micronshub.eu', 'label starts with a dash'],
    ['acme-.micronshub.eu', 'label ends with a dash'],
    ['micronshub.eu.example.test', 'apex as a prefix of another domain'],
    ['evilmicronshub.eu', 'apex as a suffix of another label'],
    ['micronshub.com', 'other top-level domain'],
    ['localhost', 'local development'],
    ['', 'empty'],
    [`x${PREVIEW}`, 'preview host as a suffix'],
    [`sub.${PREVIEW}`, 'subdomain of a preview host'],
  ])('%s is not a data host (%s)', (host) => {
    expect(isDataHost(host, [PREVIEW])).toBe(false);
  });

  it('a listed preview host is a data host, an unlisted one is not', () => {
    expect(isDataHost(PREVIEW, [PREVIEW])).toBe(true);
    expect(isDataHost(PREVIEW.toUpperCase(), [` ${PREVIEW} `])).toBe(true);
    expect(isDataHost(PREVIEW, [])).toBe(false);
    expect(isDataHost('other-preview.example-preview.test', [PREVIEW])).toBe(false);
  });
});

describe('previewHostsOf', () => {
  it('splits the comma list, trims, lowers and drops empty entries', () => {
    expect(previewHostsOf(` ${PREVIEW.toUpperCase()} ,, second.example.test ,`)).toEqual([PREVIEW, 'second.example.test']);
    expect(previewHostsOf(undefined)).toEqual([]);
    expect(previewHostsOf('')).toEqual([]);
  });

  it.each([
    [`https://${PREVIEW}`, 'a URL'],
    [`https://${PREVIEW}/`, 'a URL with a trailing slash'],
    [`${PREVIEW}:443`, 'a host with a port'],
    [`https://${PREVIEW}:443/dashboard?x=1`, 'a URL with a port, a path and a query'],
    [`HTTPS://${PREVIEW.toUpperCase()}.`, 'upper case with a trailing dot'],
  ])('an entry written as %s counts by its hostname (%s)', (entry) => {
    expect(previewHostsOf(` ${entry} , second.example.test`)).toEqual([PREVIEW, 'second.example.test']);
    expect(isDataHost(PREVIEW, previewHostsOf(entry))).toBe(true);
    expect(isDataHost(PREVIEW, [entry])).toBe(true);
    expect(resolveDataUrl(env({ VITE_DATA_PREVIEW_HOSTS: entry }), loc(`https://${PREVIEW}/login`))).toBe(`https://${PREVIEW}`);
  });

  it('drops entries that do not parse as a host', () => {
    expect(previewHostsOf(`bad host, https://, ${PREVIEW}`)).toEqual([PREVIEW]);
    expect(isDataHost('bad host', ['bad host'])).toBe(false);
  });
});

describe('resolveDataUrl', () => {
  it.each([
    ['https://www.micronshub.eu/dashboard'],
    ['https://micronshub.eu/'],
    ['https://acme.micronshub.eu/quote'],
    [`https://${PREVIEW}/login`],
  ])('flag on, https and a data host -> the page origin (%s)', (page) => {
    expect(resolveDataUrl(env(), loc(page))).toBe(new URL(page).origin);
    expect(usesSameOrigin(env(), loc(page))).toBe(true);
  });

  it.each([
    ['flag unset (the Vercel build)', { VITE_DATA_SAME_ORIGIN: undefined }, 'https://www.micronshub.eu/'],
    ['flag empty (production build before the cutover)', { VITE_DATA_SAME_ORIGIN: '' }, 'https://www.micronshub.eu/'],
    ['flag "true" is not "1"', { VITE_DATA_SAME_ORIGIN: 'true' }, 'https://www.micronshub.eu/'],
    ['flag "0"', { VITE_DATA_SAME_ORIGIN: '0' }, 'https://www.micronshub.eu/'],
    ['http page (build-time prerender)', {}, 'http://localhost:19001/'],
    ['http page on a data host', {}, 'http://www.micronshub.eu/'],
    ['unlisted preview host', { VITE_DATA_PREVIEW_HOSTS: '' }, `https://${PREVIEW}/`],
    ['Vercel host', {}, 'https://on-demand-craft-greece.vercel.app/'],
    ['other site', {}, 'https://example.test/'],
  ])('%s -> VITE_SUPABASE_URL as given', (_name, over, page) => {
    expect(resolveDataUrl(env(over), loc(page))).toBe(BUILD_URL);
    expect(usesSameOrigin(env(over), loc(page))).toBe(false);
  });

  it('no window (server-side code) -> VITE_SUPABASE_URL', () => {
    expect(resolveDataUrl(env(), undefined)).toBe(BUILD_URL);
    expect(usesSameOrigin(env(), undefined)).toBe(false);
  });

  it('keeps VITE_SUPABASE_URL byte for byte (trailing slash included), as the replaced expressions did', () => {
    expect(resolveDataUrl(env({ VITE_DATA_SAME_ORIGIN: undefined, VITE_SUPABASE_URL: `${BUILD_URL}/` }), loc('https://www.micronshub.eu/'))).toBe(`${BUILD_URL}/`);
  });

  it('same origin needs no VITE_SUPABASE_URL', () => {
    expect(resolveDataUrl(env({ VITE_SUPABASE_URL: undefined }), loc('https://www.micronshub.eu/'))).toBe('https://www.micronshub.eu');
  });

  it('throws when neither the same origin nor VITE_SUPABASE_URL applies', () => {
    const missing = /Missing Supabase environment variables/;
    expect(() => resolveDataUrl(env({ VITE_SUPABASE_URL: undefined }), loc('http://localhost:8080/'))).toThrow(missing);
    expect(() => resolveDataUrl(env({ VITE_SUPABASE_URL: '' }), undefined)).toThrow(missing);
    expect(() => resolveDataUrl({}, loc('https://www.micronshub.eu/'))).toThrow(missing);
  });
});

describe('resolveAnonKey', () => {
  it('same origin: the build key when set, else the public constant', () => {
    expect(resolveAnonKey(env(), true)).toBe('build-anon-key');
    expect(resolveAnonKey(env({ VITE_SUPABASE_ANON_KEY: undefined }), true)).toBe(PUBLIC_ANON_KEY);
    expect(resolveAnonKey(env({ VITE_SUPABASE_ANON_KEY: '' }), true)).toBe(PUBLIC_ANON_KEY);
  });

  it('other origins: the build key, and a missing key throws as before', () => {
    expect(resolveAnonKey(env(), false)).toBe('build-anon-key');
    expect(() => resolveAnonKey(env({ VITE_SUPABASE_ANON_KEY: undefined }), false)).toThrow(/Missing Supabase environment variables/);
  });

  it('the public constant is the anon value of the data plane', () => {
    expect(PUBLIC_ANON_KEY).toBe('microns-public-anon-key');
  });

  // The server-side constant lives in workers/shared/src/data/constants.ts (written in wave 0).
  // A path string: the jsdom environment's URL class is not the one node:fs accepts.
  const constantsFile = resolve(dirname(fileURLToPath(import.meta.url)), '../../workers/shared/src/data/constants.ts');
  it.skipIf(!existsSync(constantsFile))('the public constant equals the server-side PUBLIC_ANON_KEY', () => {
    const text = readFileSync(constantsFile, 'utf8');
    const m = /PUBLIC_ANON_KEY\s*(?::[^=]+)?=\s*['"]([^'"]+)['"]/.exec(text);
    expect(m?.[1]).toBe(PUBLIC_ANON_KEY);
  });
});

describe('dataBaseUrl and dataAnonKey (build env and window.location, read per call)', () => {
  afterEach(() => {
    servePageAt('http://localhost:3000/');
  });

  it('do no work at import: the module loads without any build variable', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '');
    vi.resetModules();
    const fresh = await import('@/integrations/supabase/data-url');
    expect(typeof fresh.dataBaseUrl).toBe('function');
    expect(() => fresh.dataBaseUrl()).toThrow(/Missing Supabase environment variables/);
    expect(() => fresh.dataAnonKey()).toThrow(/Missing Supabase environment variables/);
  });

  it('follow the build env and the page host on every call', () => {
    vi.stubEnv('VITE_SUPABASE_URL', BUILD_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '');
    vi.stubEnv('VITE_DATA_PREVIEW_HOSTS', PREVIEW);

    servePageAt('https://www.micronshub.eu/dashboard/blog');
    expect(dataBaseUrl()).toBe(BUILD_URL);
    expect(() => dataAnonKey()).toThrow(/Missing Supabase environment variables/);

    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '1');
    expect(dataBaseUrl()).toBe('https://www.micronshub.eu');
    expect(dataAnonKey()).toBe(PUBLIC_ANON_KEY);

    servePageAt(`https://${PREVIEW}/dashboard/settings`);
    expect(dataBaseUrl()).toBe(`https://${PREVIEW}`);

    servePageAt('http://localhost:19001/');
    expect(dataBaseUrl()).toBe(BUILD_URL);

    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'build-anon-key');
    expect(dataAnonKey()).toBe('build-anon-key');
  });

  it('a same-origin build on an https host that is not a data host warns once and keeps VITE_SUPABASE_URL', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('VITE_SUPABASE_URL', BUILD_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'build-anon-key');
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '1');
    vi.stubEnv('VITE_DATA_PREVIEW_HOSTS', '');
    vi.resetModules();
    const fresh = await import('@/integrations/supabase/data-url');

    servePageAt(`https://${PREVIEW}/dashboard`);
    expect(fresh.dataBaseUrl()).toBe(BUILD_URL);
    expect(fresh.dataBaseUrl()).toBe(BUILD_URL);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain(`${PREVIEW} is not a data host`);
    expect(String(warn.mock.calls[0]?.[0])).not.toContain(BUILD_URL);
  });

  it('no warning without the flag, on an http page or on a data host', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('VITE_SUPABASE_URL', BUILD_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'build-anon-key');
    vi.stubEnv('VITE_DATA_PREVIEW_HOSTS', '');
    vi.resetModules();
    const fresh = await import('@/integrations/supabase/data-url');

    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '');
    servePageAt('https://example.test/');
    expect(fresh.dataBaseUrl()).toBe(BUILD_URL);
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '1');
    servePageAt('http://localhost:19001/');
    expect(fresh.dataBaseUrl()).toBe(BUILD_URL);
    servePageAt('https://www.micronshub.eu/');
    expect(fresh.dataBaseUrl()).toBe('https://www.micronshub.eu');
    expect(warn).not.toHaveBeenCalled();
  });
});
