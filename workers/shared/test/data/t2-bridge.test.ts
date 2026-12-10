// T2 seams and their runtime guard (src/data/t2-bridge.ts), PHASE7_SPEC.md G7-9 and §5.5: every seam is refused
// when a production-only binding is bound or the host is not loopback (logged once per isolate); the stub bridge
// uses T2_DATA_STUB_URL only when it is a loopback http URL with a port, asks the stub for a canned answer of
// /rest/v1, /auth/v1 and /storage/v1 calls (credentials only as "<present>", no body) and otherwise leaves the call
// to the real handler.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INTERNAL_DATA_ORIGIN } from '../../src/data/constants';
import type { InProcessHandler } from '../../src/data/inprocess';
import { resetT2BridgeLog, t2SeamsAllowed, t2StubUrl, withT2StubBridge } from '../../src/data/t2-bridge';

const STUB = 'http://127.0.0.1:43210';
const KEY = 'q'.repeat(40);

let warn: { mock: { calls: unknown[][] }; mockRestore(): void };

beforeEach(() => {
  resetT2BridgeLog();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

const lines = () => warn.mock.calls.map((c: unknown[]) => String(c[0]));

describe('t2SeamsAllowed', () => {
  it('true only for a loopback host (127.0.0.1, localhost) without production-only bindings', () => {
    expect(t2SeamsAllowed({}, new URL('http://127.0.0.1:8787/__t2/data'))).toBe(true);
    expect(t2SeamsAllowed({ T2_DATA_ADMIN: '1' }, new URL('http://localhost:8787/__t2/data'))).toBe(true);
    expect(t2SeamsAllowed({}, new URL('https://www.micronshub.eu/__t2/data'))).toBe(false);
    expect(t2SeamsAllowed({}, new URL('http://127.0.0.2:8787/__t2/data'))).toBe(false);
    expect(t2SeamsAllowed({}, new URL('http://[::1]:8787/__t2/data'))).toBe(false);
    expect(t2SeamsAllowed({}, new URL('http://localhost.example.test/__t2/data'))).toBe(false);
  });

  it('false when AI, QUOTES_INDEX or BROWSER is bound, whatever the host', () => {
    const local = new URL('http://127.0.0.1:8787/');
    for (const name of ['AI', 'QUOTES_INDEX', 'BROWSER']) expect(t2SeamsAllowed({ [name]: {} }, local)).toBe(false);
    expect(t2SeamsAllowed({ AI: undefined, QUOTES_INDEX: null }, local)).toBe(true);
  });

  it('logs "t2 seam refused" once per isolate, with a reason and nothing else', () => {
    t2SeamsAllowed({ AI: {} }, new URL('http://127.0.0.1:1/'));
    t2SeamsAllowed({}, new URL('https://www.micronshub.eu/'));
    expect(lines()).toEqual(['[microns-ops] data t2 seam refused reason=binding']);
  });
});

describe('t2StubUrl', () => {
  it('a loopback http URL with a port is the stub origin', () => {
    expect(t2StubUrl({ T2_DATA_STUB_URL: `${STUB}/` })?.toString()).toBe(`${STUB}/`);
    expect(t2StubUrl({ T2_DATA_STUB_URL: 'http://localhost:9999/x?y=1' })?.toString()).toBe('http://localhost:9999/');
  });

  it('any other value is ignored: https, no port, a foreign host, userinfo, garbage, absent; or a production binding', () => {
    for (const raw of ['https://127.0.0.1:9999', 'http://127.0.0.1', 'http://stub.example.test:9999', 'http://u:p@127.0.0.1:9999', 'not a url', '']) {
      expect(t2StubUrl({ T2_DATA_STUB_URL: raw })).toBeNull();
    }
    expect(t2StubUrl({})).toBeNull();
    expect(t2StubUrl({ T2_DATA_STUB_URL: STUB, BROWSER: {} })).toBeNull();
  });
});

describe('withT2StubBridge', () => {
  function realHandler(): { handler: InProcessHandler; calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      handler: async (request) => {
        calls.push(`${request.method} ${new URL(request.url).pathname}`);
        return new Response('engine', { status: 200 });
      },
    };
  }

  function stubFetch(answer: (body: { method: string; path: string; headers: Record<string, string> }) => Response | Error) {
    const seen: Array<{ url: string; body: { method: string; path: string; headers: Record<string, string> } }> = [];
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string; path: string; headers: Record<string, string> };
      seen.push({ url: String(input), body });
      const a = answer(body);
      if (a instanceof Error) throw a;
      return a;
    }) as typeof fetch;
    return { fetch: f, seen };
  }

  it('without T2_DATA_STUB_URL the handler is returned unchanged', () => {
    const { handler } = realHandler();
    expect(withT2StubBridge(handler, {})).toBe(handler);
  });

  it('a registration answers in place of the engine; the stub is told the method, path and query and masked credentials', async () => {
    const real = realHandler();
    const stub = stubFetch(() => new Response(JSON.stringify({ code: 401, msg: 'invalid JWT' }), { status: 401, headers: { 'x-t2-override': '1', 'content-type': 'application/json' } }));
    const bridged = withT2StubBridge(real.handler, { T2_DATA_STUB_URL: STUB }, stub.fetch);
    const r = await bridged(new Request(`${INTERNAL_DATA_ORIGIN}/auth/v1/user?x=1`, { headers: { apikey: KEY, authorization: 'Bearer a.b.c', accept: 'application/json' } }), { service: false });
    expect([r.status, r.headers.get('x-t2-override'), await r.json()]).toEqual([401, null, { code: 401, msg: 'invalid JWT' }]);
    expect(real.calls).toEqual([]);
    expect(stub.seen).toEqual([{ url: `${STUB}/__stub/data-override`, body: { method: 'GET', path: '/auth/v1/user?x=1', headers: { accept: 'application/json', apikey: '<present>', authorization: '<present>' } } }]);
    expect(JSON.stringify(stub.seen)).not.toContain(KEY);
  });

  it('no registration, an unreachable stub or an older stub without the endpoint: the engine answers', async () => {
    const real = realHandler();
    const answers = [new Response(null, { status: 204 }), new Error('connection refused'), new Response('{"error":"unknown stub control path"}', { status: 404 })];
    const stub = stubFetch(() => answers.shift() as Response | Error);
    const bridged = withT2StubBridge(real.handler, { T2_DATA_STUB_URL: STUB }, stub.fetch);
    for (let i = 0; i < 3; i++) {
      const r = await bridged(new Request(`${INTERNAL_DATA_ORIGIN}/rest/v1/rfqs?select=id`, { method: 'POST', body: '{}' }), { service: true });
      expect(await r.text()).toBe('engine');
    }
    expect(real.calls).toEqual(['POST /rest/v1/rfqs', 'POST /rest/v1/rfqs', 'POST /rest/v1/rfqs']);
    expect(stub.seen).toHaveLength(3);
  });

  it('only /rest/v1, /auth/v1 and /storage/v1 are bridged; a non-loopback stub URL or a production binding is never asked', async () => {
    const real = realHandler();
    const stub = stubFetch(() => new Response('canned', { headers: { 'x-t2-override': '1' } }));
    await withT2StubBridge(real.handler, { T2_DATA_STUB_URL: STUB }, stub.fetch)(new Request(`${INTERNAL_DATA_ORIGIN}/functions/v1/leads-api`), { service: false });
    await withT2StubBridge(real.handler, { T2_DATA_STUB_URL: 'http://stub.example.test:9' }, stub.fetch)(new Request(`${INTERNAL_DATA_ORIGIN}/rest/v1/rfqs`), { service: false });
    await withT2StubBridge(real.handler, { T2_DATA_STUB_URL: STUB, AI: {} }, stub.fetch)(new Request(`${INTERNAL_DATA_ORIGIN}/rest/v1/rfqs`), { service: false });
    expect(stub.seen).toEqual([]);
    expect(real.calls).toEqual(['GET /functions/v1/leads-api', 'GET /rest/v1/rfqs', 'GET /rest/v1/rfqs']);
    const storage = await withT2StubBridge(real.handler, { T2_DATA_STUB_URL: STUB }, stub.fetch)(new Request(`${INTERNAL_DATA_ORIGIN}/storage/v1/object/public/sitemaps/a.xml`), { service: false });
    expect(await storage.text()).toBe('canned');
  });
});
