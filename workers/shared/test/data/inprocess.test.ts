// The in-process interceptor (src/data/inprocess.ts), PHASE7_SPEC.md §4.13, F7-3 and F7-5: only the in-process and
// legacy origins are answered in-process (re-addressed to the in-process origin, same path and query), every other
// URL reaches the real fetch; the service flag follows F7-5 exactly; the global interceptor is never active in Node
// unless a test forces it. The request log line of the in-process handlers (G7-8): surface and target from the path,
// method, status, time; a throw answers the surface's 503 with `data <surface> - - 503 <ms>`; never a value.
// Keys and tokens are built at run time.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { INTERNAL_DATA_ORIGIN, LEGACY_DATA_ORIGINS } from '../../src/data/constants';
import {
  createDataFetch,
  dataRequestLine,
  describeDataPath,
  installDataInterceptor,
  isDataOrigin,
  isServiceRequest,
  uninstallDataInterceptor,
  withDataRequestLog,
  type InProcessHandler,
} from '../../src/data/inprocess';

const KEY = 'k'.repeat(16) + 'e'.repeat(16) + 'y'.repeat(8); // 40 characters, built at run time
const LEGACY = LEGACY_DATA_ORIGINS[0];

interface Seen { url: string; method: string; service: boolean; body: string; apikey: string | null }

function recorder(): { handler: InProcessHandler; seen: Seen[] } {
  const seen: Seen[] = [];
  const handler: InProcessHandler = async (request, o) => {
    seen.push({ url: request.url, method: request.method, service: o.service, body: await request.text(), apikey: request.headers.get('apikey') });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { handler, seen };
}

function fallbackRecorder(): { fetch: typeof fetch; urls: string[] } {
  const urls: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    urls.push(input instanceof Request ? input.url : String(input));
    return new Response('network', { status: 200 });
  }) as typeof fetch;
  return { fetch: f, urls };
}

afterEach(() => {
  uninstallDataInterceptor();
  vi.unstubAllGlobals();
});

describe('isDataOrigin', () => {
  it('matches the in-process origin and the legacy project origin only', () => {
    expect(isDataOrigin(`${INTERNAL_DATA_ORIGIN}/rest/v1/rfqs?select=*`)).toBe(true);
    expect(isDataOrigin(`${LEGACY}/storage/v1/object/public/sitemaps/sitemap.xml`)).toBe(true);
    expect(isDataOrigin('https://DATA.microns.internal:443/rest/v1/x')).toBe(true);
    expect(isDataOrigin('http://data.microns.internal/rest/v1/x')).toBe(false);
    expect(isDataOrigin('https://data.microns.internal:8443/rest/v1/x')).toBe(false);
    expect(isDataOrigin('https://other.supabase.co/rest/v1/x')).toBe(false);
    expect(isDataOrigin('https://www.micronshub.eu/rest/v1/x')).toBe(false);
    expect(isDataOrigin('not a url')).toBe(false);
  });
});

describe('isServiceRequest (F7-5)', () => {
  const headers = (h: Record<string, string>) => new Headers(h);

  it('grants service for the key as apikey with no Authorization or a bearer of the same key', () => {
    expect(isServiceRequest(headers({ apikey: KEY }), KEY)).toBe(true);
    expect(isServiceRequest(headers({ apikey: KEY, authorization: `Bearer ${KEY}` }), KEY)).toBe(true);
    expect(isServiceRequest(headers({ apikey: KEY, authorization: `bearer ${KEY}` }), KEY)).toBe(true);
  });

  it('a 31-character key never grants service; exactly 32 does', () => {
    const short = 'x'.repeat(31);
    expect(isServiceRequest(headers({ apikey: short }), short)).toBe(false);
    const min = 'x'.repeat(32);
    expect(isServiceRequest(headers({ apikey: min }), min)).toBe(true);
  });

  it('a user bearer next to the service apikey is not service; a wrong or missing apikey is not service', () => {
    expect(isServiceRequest(headers({ apikey: KEY, authorization: 'Bearer aaa.bbb.ccc' }), KEY)).toBe(false);
    expect(isServiceRequest(headers({ apikey: KEY, authorization: `Basic ${KEY}` }), KEY)).toBe(false);
    expect(isServiceRequest(headers({ apikey: `${KEY.slice(0, -1)}X` }), KEY)).toBe(false);
    expect(isServiceRequest(headers({ apikey: `${KEY}X` }), KEY)).toBe(false);
    expect(isServiceRequest(headers({ authorization: `Bearer ${KEY}` }), KEY)).toBe(false);
    expect(isServiceRequest(headers({ apikey: KEY }), undefined)).toBe(false);
    expect(isServiceRequest(headers({ apikey: '' }), '')).toBe(false);
  });
});

describe('createDataFetch', () => {
  it('answers the in-process origin in-process; every other URL goes to the fallback', async () => {
    const { handler, seen } = recorder();
    const net = fallbackRecorder();
    const f = createDataFetch({ handler, serviceKey: () => KEY }, net.fetch);
    const r = await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/articles?select=id&status=eq.published`, { headers: { apikey: 'microns-public-anon-key' } });
    expect(await r.json()).toEqual({ ok: true });
    expect(seen).toEqual([{ url: `${INTERNAL_DATA_ORIGIN}/rest/v1/articles?select=id&status=eq.published`, method: 'GET', service: false, body: '', apikey: 'microns-public-anon-key' }]);
    expect(await (await f('https://api.example.test/v1/x')).text()).toBe('network');
    expect(net.urls).toEqual(['https://api.example.test/v1/x']);
  });

  it('re-addresses the legacy origin to the in-process origin with the same path and query', async () => {
    const { handler, seen } = recorder();
    const net = fallbackRecorder();
    const f = createDataFetch({ handler, serviceKey: () => KEY }, net.fetch);
    await f(new URL(`${LEGACY}/storage/v1/object/public/sitemaps/sitemap-complete.xml?download=1`));
    await f(new Request(`${LEGACY}/rest/v1/rpc/my_rfq_ids`, { method: 'POST', body: '{}', headers: { apikey: KEY, 'content-type': 'application/json' } }));
    expect(seen.map((s) => [s.url, s.method, s.service, s.body])).toEqual([
      [`${INTERNAL_DATA_ORIGIN}/storage/v1/object/public/sitemaps/sitemap-complete.xml?download=1`, 'GET', false, ''],
      [`${INTERNAL_DATA_ORIGIN}/rest/v1/rpc/my_rfq_ids`, 'POST', true, '{}'],
    ]);
    expect(net.urls).toEqual([]);
  });

  it('passes the F7-5 decision: service key and bearer → service; service apikey with a user bearer → not service', async () => {
    const { handler, seen } = recorder();
    const f = createDataFetch({ handler, serviceKey: () => KEY });
    await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/x`, { headers: { apikey: KEY, authorization: `Bearer ${KEY}` } });
    await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/x`, { headers: { apikey: KEY, authorization: 'Bearer aaa.bbb.ccc' } });
    await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/x`, { headers: { apikey: 'x'.repeat(31) } });
    const short = createDataFetch({ handler, serviceKey: () => 'x'.repeat(31) });
    await short(`${INTERNAL_DATA_ORIGIN}/rest/v1/x`, { headers: { apikey: 'x'.repeat(31) } });
    const none = createDataFetch({ handler, serviceKey: () => undefined });
    await none(`${INTERNAL_DATA_ORIGIN}/rest/v1/x`, { headers: { apikey: KEY } });
    expect(seen.map((s) => s.service)).toEqual([true, false, false, false, false]);
  });

  it('honours the caller signal: an aborted or timed-out call rejects like fetch', async () => {
    const never: InProcessHandler = () => new Promise<Response>(() => undefined);
    const f = createDataFetch({ handler: never, serviceKey: () => KEY });
    const controller = new AbortController();
    controller.abort();
    await expect(f(`${INTERNAL_DATA_ORIGIN}/rest/v1/x`, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    await expect(f(`${INTERNAL_DATA_ORIGIN}/rest/v1/x`, { signal: AbortSignal.timeout(20) })).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('a handler failure rejects the call (the caller sees a network-style error)', async () => {
    const f = createDataFetch({ handler: async () => { throw new Error('boom'); }, serviceKey: () => KEY });
    await expect(f(`${INTERNAL_DATA_ORIGIN}/rest/v1/x`)).rejects.toThrow('boom');
  });
});

describe('installDataInterceptor', () => {
  it('is never active in Node without force', async () => {
    const net = fallbackRecorder();
    vi.stubGlobal('fetch', net.fetch);
    const { handler, seen } = recorder();
    installDataInterceptor({ handler, serviceKey: () => KEY });
    expect(globalThis.fetch).toBe(net.fetch);
    await fetch(`${INTERNAL_DATA_ORIGIN}/rest/v1/x`);
    expect(seen).toEqual([]);
    expect(net.urls).toEqual([`${INTERNAL_DATA_ORIGIN}/rest/v1/x`]);
  });

  it('is active in workerd (navigator.userAgent) and idempotent: the latest options win, the real fetch is wrapped once', async () => {
    const net = fallbackRecorder();
    vi.stubGlobal('fetch', net.fetch);
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
    const first = recorder();
    const second = recorder();
    installDataInterceptor({ handler: first.handler, serviceKey: () => KEY });
    const patched = globalThis.fetch;
    expect(patched).not.toBe(net.fetch);
    installDataInterceptor({ handler: second.handler, serviceKey: () => KEY });
    expect(globalThis.fetch).toBe(patched);
    await fetch(`${LEGACY}/rest/v1/x`, { headers: { apikey: KEY } });
    await fetch('https://api.example.test/y');
    expect(first.seen).toEqual([]);
    expect(second.seen.map((s) => [s.url, s.service])).toEqual([[`${INTERNAL_DATA_ORIGIN}/rest/v1/x`, true]]);
    expect(net.urls).toEqual(['https://api.example.test/y']);
    uninstallDataInterceptor();
    expect(globalThis.fetch).toBe(net.fetch);
  });

  it('force installs in Node (tests); createDataFetch without a fallback then uses the real fetch, not the interceptor', async () => {
    const net = fallbackRecorder();
    vi.stubGlobal('fetch', net.fetch);
    const global = recorder();
    installDataInterceptor({ handler: global.handler, serviceKey: () => KEY, force: true });
    const seam = recorder();
    const f = createDataFetch({ handler: seam.handler, serviceKey: () => KEY });
    await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/a`);
    await f('https://api.example.test/b');
    expect(seam.seen.map((s) => s.url)).toEqual([`${INTERNAL_DATA_ORIGIN}/rest/v1/a`]);
    expect(global.seen).toEqual([]);
    expect(net.urls).toEqual(['https://api.example.test/b']);
  });
});

describe('request log lines (G7-8)', () => {
  it('describeDataPath: the surface and an identifier from the path only; anything else is ?', () => {
    const cases: Array<[string, string, string]> = [
      ['/rest/v1/rfqs', 'rest', 'rfqs'],
      ['/rest/v1/rpc/create_public_rfq', 'rest', 'rpc/create_public_rfq'],
      ['/rest/v1/rpc/Bad%20Name', 'rest', 'rpc/?'],
      ['/rest/v1/member%40example.test', 'rest', '?'],
      ['/auth/v1/token', 'auth', 'token'],
      ['/auth/v1/admin/users/abc', 'auth', 'admin'],
      ['/storage/v1/object/public/tenant-a/logo/private-name.png', 'storage', 'object/public'],
      ['/storage/v1/object/rfq-files/private-name.pdf', 'storage', 'object'],
      ['/storage/v1/bucket', 'storage', 'bucket'],
      ['/functions/v1/leads-api/stats', 'functions', 'leads-api'],
      ['/realtime/v1/websocket', 'realtime', '-'],
      ['/__t2/data', 't2', 'data'],
      ['/__t2/other', 't2', '?'],
      ['/elsewhere', 'other', '-'],
    ];
    for (const [path, surface, target] of cases) expect([path, describeDataPath(path)]).toEqual([path, { surface, target }]);
  });

  it('dataRequestLine: prefix, surface, target, method (letters only), status and whole milliseconds', () => {
    expect(dataRequestLine('[microns-site]', 'rest', 'rfqs', 'GET', 200, 3.6)).toBe('[microns-site] data rest rfqs GET 200 4');
    expect(dataRequestLine('[microns-mail]', 'rest', '-', '-', 503, -2)).toBe('[microns-mail] data rest - - 503 0');
    expect(dataRequestLine('[microns-site]', 'auth', 'user', 'G E\nT', 200, 1)).toBe('[microns-site] data auth user ? 200 1');
  });

  it('withDataRequestLog: one line per request; a throw answers the surface 503 and logs `- - 503`; no value is logged', async () => {
    const lines: string[] = [];
    const capture = (...a: unknown[]) => void lines.push(a.map(String).join(' '));
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
    const inner: InProcessHandler = async (request) => {
      if (new URL(request.url).pathname.startsWith('/auth/')) throw new Error('down for member@example.test');
      return new Response('[]', { status: 200 });
    };
    const handler = withDataRequestLog(inner, '[microns-test]');
    const ok = await handler(new Request(`${INTERNAL_DATA_ORIGIN}/rest/v1/customers?email=eq.member@example.test`, { headers: { apikey: KEY, cookie: 'sb=private-cookie' } }), { service: true });
    expect(ok.status).toBe(200);
    const failed = await handler(new Request(`${INTERNAL_DATA_ORIGIN}/auth/v1/token?grant_type=password`, { method: 'POST', body: '{"password":"private-pass"}' }), { service: false });
    expect([failed.status, await failed.json()]).toEqual([503, { code: 'unexpected_failure', error_code: 'unexpected_failure', msg: 'Temporary failure, please retry', message: 'Temporary failure, please retry' }]);
    expect(lines.map((l) => l.replace(/ \d+$/, ' <ms>'))).toEqual(['[microns-test] data rest customers GET 200 <ms>', '[microns-test] data auth - - 503 <ms>']);
    expect(lines.join('\n')).not.toMatch(/example\.test|private|password|grant_type|eq\.|k{16}/);
    vi.restoreAllMocks();
  });
});
