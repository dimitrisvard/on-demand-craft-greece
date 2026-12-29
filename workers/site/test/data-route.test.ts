// Router step 3b and the site's in-process data handler (src/data/route.ts, src/data/inprocess.ts, src/index.ts),
// PHASE7_SPEC.md §4.13, §4.14, F7-1, F7-2 and F7-14:
//   - the five data-plane prefixes go to ops over OPS (or the Realtime stub) on www, tenant and preview hosts; /api/*,
//     SEO and asset paths are unaffected; a 101 is returned without finalise(); a throwing or missing OPS answers the
//     surface's 503 body (never the router's 500); /__t2/ takes the data path only under the T2 guard (otherwise it
//     continues to SEO and the assets as before); a request answered here (Realtime, a refused /__t2/) writes one line;
//   - in-process: /rest/v1 on the site's DB for the service and anonymous principals and for user bearers when the
//     site has AUTH_JWT_SECRET; a user bearer without the secret and every /auth/v1 request are forwarded to OPS;
//     public objects come from STORAGE_FILES (tenant buckets of active tenants only); every in-process request writes
//     one line `data <surface> <target> <method> <status> <ms>` without a query, header or path value (G7-8).
// Synthetic data; tokens and keys are built at run time.

import { tampered } from '../../shared/test/helpers/tamper';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signAccessToken } from '../../shared/src/auth/session-token';
import { INTERNAL_DATA_ORIGIN } from '../../shared/src/data/constants';
import { createDataFetch } from '../../shared/src/data/inprocess';
import { createFakeS3, type FakeS3 } from '../../shared/test/helpers/fake-s3';

vi.mock('../src/seo/handler', () => ({ handleSeo: vi.fn(async () => null) }));
vi.mock('../src/api/forward', () => ({ handleApi: vi.fn(async () => Response.json({ forwarded: true })) }));
vi.mock('../src/preview', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../src/preview')>();
  return { ...mod, finalise: vi.fn(mod.finalise) };
});

import worker from '../src/index';
import { handleApi } from '../src/api/forward';
import { handleSeo } from '../src/seo/handler';
import { createSiteDataHandler, installSiteData } from '../src/data/inprocess';
import { handleDataPlane, isDataPlanePath, isT2DataPath } from '../src/data/route';
import type { SiteDataEnv } from '../src/data/env';
import type { Env } from '../src/env';
import { finalise } from '../src/preview';

/** The node:sqlite D1 stand-in of workers/shared/test/helpers/sqlite-driver.ts. It is loaded by a computed specifier:
 *  that helper uses Node types, which are not part of this package's typecheck (workers-types only). */
interface SqliteD1 {
  readonly d1: D1Database;
  exec(sql: string): void;
  rows(sql: string, ...params: Array<string | number | null>): Array<Record<string, unknown>>;
  close(): void;
}
const SQLITE_HELPER = new URL('../../shared/test/helpers/sqlite-driver.ts', (import.meta as unknown as { url: string }).url).pathname;
const { createSqliteDriver } = (await import(/* @vite-ignore */ SQLITE_HELPER)) as { createSqliteDriver(): SqliteD1 };

const PROD = 'https://www.micronshub.eu';
const TENANT = 'https://acme.micronshub.eu';
const PREVIEW = 'https://microns-site.example.workers.dev';
const KEY = 'z'.repeat(44);
const SECRET = ['site', 'route', 'test', 'value'].join('-');
const UID = '7a000000-0000-4000-8000-000000000001';
const SID = '7b000000-0000-4000-8000-000000000001';

interface OpsFake { fetch: ReturnType<typeof vi.fn>; handle: ReturnType<typeof vi.fn>; seen: Array<{ url: string; method: string; body: string; auth: string | null }> }

function opsFake(answer: (r: Request) => Response | Promise<Response> = () => Response.json({ from: 'ops' })): OpsFake {
  const seen: OpsFake['seen'] = [];
  return {
    seen,
    handle: vi.fn(),
    fetch: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const r = input instanceof Request ? input : new Request(String(input), init);
      seen.push({ url: r.url, method: r.method, body: r.method === 'GET' || r.method === 'HEAD' ? '' : await r.clone().text(), auth: r.headers.get('authorization') });
      return answer(r);
    }),
  };
}

function baseEnv(o: Partial<SiteDataEnv> = {}): SiteDataEnv {
  return {
    ASSETS: { fetch: vi.fn(async () => new Response('<html>shell</html>', { headers: { 'content-type': 'text/html' } })) },
    SEO_CACHE: {},
    FLAGS: {},
    SUPABASE_URL: INTERNAL_DATA_ORIGIN,
    SUPABASE_ANON_KEY: 'microns-public-anon-key',
    SITE_ORIGIN: PROD,
    PREVIEW_HOSTNAMES: '',
    SEO_STRICT_404: 'false',
    API_FORWARD_ORIGIN: PROD,
    DIRECTORY_INDEX_EMULATION: 'false',
    SUPABASE_SERVICE_ROLE_KEY: KEY,
    ...o,
  } as unknown as SiteDataEnv;
}

const ctx = () => ({ waitUntil() {}, passThroughOnException() {}, props: {} }) as unknown as ExecutionContext;
let errors: string[];
let logs: string[];

/** The request lines of microns-site with the time replaced by <ms>. */
const dataLines = (): string[] => [...logs, ...errors].filter((l) => l.startsWith('[microns-site] data ')).map((l) => l.replace(/ \d+$/, ' <ms>'));

beforeEach(() => {
  errors = [];
  logs = [];
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void errors.push(a.map(String).join(' ')));
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
  vi.mocked(finalise).mockClear();
  vi.mocked(handleApi).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('isDataPlanePath and isT2DataPath', () => {
  it('the five prefixes; nothing else (/__t2/ is not one of them)', () => {
    for (const p of ['/rest/v1/rfqs', '/auth/v1/token', '/storage/v1/object/public/a/b', '/functions/v1/leads-api', '/realtime/v1/websocket']) expect(isDataPlanePath(p)).toBe(true);
    for (const p of ['/rest', '/rest/v1', '/rest/v2/x', '/api/rest/v1/x', '/en/rest/v1', '/auth', '/functions/v1', '/sitemap.xml', '/__t2/data', '/__t2/x']) expect(isDataPlanePath(p)).toBe(false);
  });

  it('/__t2/ only with T2_DATA_ADMIN = 1 on a loopback host without production bindings', () => {
    const t2 = baseEnv({ T2_DATA_ADMIN: '1' });
    expect(isT2DataPath(new URL('http://127.0.0.1:8787/__t2/data'), t2)).toBe(true);
    expect(isT2DataPath(new URL('http://localhost:8787/__t2/data'), t2)).toBe(true);
    expect(isT2DataPath(new URL('http://127.0.0.1:8787/__t2/data'), baseEnv())).toBe(false);
    expect(isT2DataPath(new URL(`${PROD}/__t2/data`), t2)).toBe(false);
    expect(isT2DataPath(new URL('http://127.0.0.1:8787/rest/v1/x'), t2)).toBe(false);
  });
});

describe('router step 3b', () => {
  it('forwards the four prefixes to OPS unchanged on www, tenant and preview hosts; the answer passes finalise()', async () => {
    for (const origin of [PROD, TENANT, PREVIEW]) {
      const ops = opsFake();
      const env = baseEnv({ OPS: ops as unknown as SiteDataEnv['OPS'], PREVIEW_HOSTNAMES: 'microns-site.example.workers.dev' });
      for (const path of ['/rest/v1/rfqs?select=id', '/auth/v1/token?grant_type=password', '/storage/v1/object/rfq-files/a.pdf', '/functions/v1/leads-api/stats']) {
        const r = await worker.fetch(new Request(`${origin}${path}`, { method: 'POST', body: '{"a":1}', headers: { authorization: 'Bearer x.y.z' } }), env as Env, ctx());
        expect(await r.json()).toEqual({ from: 'ops' });
        expect(r.headers.get('x-robots-tag')).toBe(origin === PREVIEW ? 'noindex' : null);
      }
      expect(ops.seen).toEqual(['/rest/v1/rfqs?select=id', '/auth/v1/token?grant_type=password', '/storage/v1/object/rfq-files/a.pdf', '/functions/v1/leads-api/stats'].map((p) => ({ url: `${origin}${p}`, method: 'POST', body: '{"a":1}', auth: 'Bearer x.y.z' })));
    }
    expect(handleApi).not.toHaveBeenCalled();
  });

  it('/api/*, language and asset paths are unaffected', async () => {
    const ops = opsFake();
    const env = baseEnv({ OPS: ops as unknown as SiteDataEnv['OPS'] });
    expect(await (await worker.fetch(new Request(`${PROD}/api/tenders`), env as Env, ctx())).json()).toEqual({ forwarded: true });
    vi.mocked(handleSeo).mockClear();
    await worker.fetch(new Request(`${TENANT}/en/services`), env as Env, ctx());
    expect(handleSeo).toHaveBeenCalledTimes(1);
    expect(await (await worker.fetch(new Request(`${PROD}/rest`), env as Env, ctx())).text()).toBe('<html>shell</html>');
    expect(await (await worker.fetch(new Request(`${PROD}/en/rest/v1/x`), env as Env, ctx())).text()).toBe('<html>shell</html>');
    expect(ops.fetch).not.toHaveBeenCalled();
  });

  it('a throwing or missing OPS binding: the surface 503 body for each prefix, never 500, one log line', async () => {
    const bodies: Record<string, unknown> = {
      '/rest/v1/rfqs': { code: 'PGRST000', details: null, hint: null, message: 'Database temporarily unavailable' },
      '/auth/v1/token?grant_type=refresh_token': { code: 'unexpected_failure', error_code: 'unexpected_failure', msg: 'Temporary failure, please retry', message: 'Temporary failure, please retry' },
      '/storage/v1/object/public/sitemaps/a.xml': { statusCode: '503', error: 'Unavailable', message: 'Temporarily unavailable' },
      '/functions/v1/leads-api': { error: 'Temporarily unavailable' },
    };
    const throwing = opsFake(() => {
      throw new Error('binding failure');
    });
    for (const env of [baseEnv({ OPS: throwing as unknown as SiteDataEnv['OPS'] }), baseEnv()]) {
      for (const [path, body] of Object.entries(bodies)) {
        const r = await worker.fetch(new Request(`${PROD}${path}`, { method: 'POST' }), env as Env, ctx());
        expect([r.status, await r.json()]).toEqual([503, body]);
      }
    }
    expect(errors.filter((l) => / - - 503 \d+$/.test(l)).map((l) => l.split(' ').slice(0, 3).join(' '))).toEqual(
      [...Array(2)].flatMap(() => ['[microns-site] data rest', '[microns-site] data auth', '[microns-site] data storage', '[microns-site] data functions']),
    );
  });

  it('a failing Realtime stub (no WebSocketPair in this runtime) answers 503 with no body, never 500', async () => {
    const r = await worker.fetch(new Request(`${PROD}/realtime/v1/websocket`, { headers: { Upgrade: 'websocket' } }), baseEnv() as Env, ctx());
    expect([r.status, await r.text()]).toEqual([503, '']);
    expect(errors.some((l) => /^\[microns-site\] data realtime - - 503 \d+$/.test(l))).toBe(true);
  });

  it('the auth surface keeps the session on a failed refresh: 503 with X-Supabase-Api-Version (auth-js keeps 5xx sessions)', async () => {
    const r = await handleDataPlane(new Request(`${PROD}/auth/v1/token?grant_type=refresh_token`, { method: 'POST' }), baseEnv(), ctx());
    expect([r.status, r.headers.get('x-supabase-api-version')]).toEqual([503, '2024-01-01']);
  });

  it('Realtime: a WebSocket upgrade is answered by the stub and returned without finalise(); no upgrade is 426 through finalise()', async () => {
    const RealResponse = Response;
    vi.stubGlobal('WebSocketPair', class {
      0 = { accept() {}, addEventListener() {}, send() {}, close() {} };
      1 = { accept() {}, addEventListener() {}, send() {}, close() {} };
    });
    vi.stubGlobal('Response', Object.assign(class {
      constructor(body: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
        if (init?.status === 101) return { status: 101, webSocket: init.webSocket, headers: new Headers() } as unknown as Response;
        return new RealResponse(body, init) as unknown as Response;
      }
    }, { json: RealResponse.json.bind(RealResponse) }));
    const ops = opsFake();
    const env = baseEnv({ OPS: ops as unknown as SiteDataEnv['OPS'] });
    const up = await worker.fetch(new Request(`${PROD}/realtime/v1/websocket?apikey=microns-public-anon-key&vsn=2.0.0`, { headers: { Upgrade: 'websocket' } }), env as Env, ctx());
    expect(up.status).toBe(101);
    expect(finalise).not.toHaveBeenCalled();
    const plain = await worker.fetch(new Request(`${PREVIEW}/realtime/v1/websocket`), baseEnv({ PREVIEW_HOSTNAMES: 'microns-site.example.workers.dev' }) as Env, ctx());
    expect([plain.status, plain.headers.get('x-robots-tag')]).toEqual([426, 'noindex']);
    expect(finalise).toHaveBeenCalledTimes(1);
    expect(ops.fetch).not.toHaveBeenCalled();
    // One line per answer, without the query (the anon key) or any header value.
    expect(dataLines()).toEqual(['[microns-site] data realtime - GET 101 <ms>', '[microns-site] data realtime - GET 426 <ms>']);
    expect(dataLines().join('\n')).not.toMatch(/anon-key|vsn|websocket/);
  });

  it('/__t2/ reaches ops only with T2_DATA_ADMIN = 1 on a loopback host without production bindings', async () => {
    const ops = opsFake();
    const t2 = baseEnv({ OPS: ops as unknown as SiteDataEnv['OPS'], T2_DATA_ADMIN: '1' });
    expect((await handleDataPlane(new Request(`${PROD}/__t2/data`, { method: 'POST' }), baseEnv({ OPS: ops as unknown as SiteDataEnv['OPS'] }), ctx())).status).toBe(404);
    expect((await handleDataPlane(new Request(`${PROD}/__t2/data`, { method: 'POST' }), t2, ctx())).status).toBe(404);
    expect(ops.fetch).not.toHaveBeenCalled();
    expect(dataLines()).toEqual(['[microns-site] data t2 data POST 404 <ms>', '[microns-site] data t2 data POST 404 <ms>']);
    const ok = await handleDataPlane(new Request('http://127.0.0.1:8787/__t2/data', { method: 'POST', body: '{}' }), t2, ctx());
    expect(await ok.json()).toEqual({ from: 'ops' });
    expect(ops.seen.map((s) => s.url)).toEqual(['http://127.0.0.1:8787/__t2/data']);
    const routed = await worker.fetch(new Request('http://127.0.0.1:8787/__t2/data', { method: 'POST', body: '{}' }), t2 as Env, ctx());
    expect(await routed.json()).toEqual({ from: 'ops' });
  });

  it('without the T2 guard the router never takes the data path for /__t2/: SEO and the assets answer as before', async () => {
    const ops = opsFake();
    for (const env of [baseEnv({ OPS: ops as unknown as SiteDataEnv['OPS'] }), baseEnv({ OPS: ops as unknown as SiteDataEnv['OPS'], T2_DATA_ADMIN: '1' })]) {
      vi.mocked(handleSeo).mockClear();
      const r = await worker.fetch(new Request(`${PROD}/__t2/data`), env as Env, ctx());
      expect([r.status, await r.text()]).toEqual([200, '<html>shell</html>']);
      expect(handleSeo).toHaveBeenCalledTimes(1);
    }
    expect(ops.fetch).not.toHaveBeenCalled();
    expect(dataLines()).toEqual([]);
  });

  it('installSiteData is a no-op outside workerd: the global fetch is untouched by a request', async () => {
    const before = globalThis.fetch;
    installSiteData(baseEnv());
    await worker.fetch(new Request(`${PROD}/rest/v1/x`), baseEnv({ OPS: opsFake() as unknown as SiteDataEnv['OPS'] }) as Env, ctx());
    expect(globalThis.fetch).toBe(before);
  });
});

describe('the site in-process handler', () => {
  let sqlite: SqliteD1;
  let s3: FakeS3;

  beforeEach(() => {
    sqlite = createSqliteDriver();
    s3 = createFakeS3([{ name: 'microns-storage', host: 'acct.eu.r2.cloudflarestorage.com', style: 'path', region: 'auto', accessKeyId: 'AKIDTEST', secretAccessKey: 'not-a-secret' }]);
  });

  afterEach(() => sqlite.close());

  function seedUser(): void {
    const later = new Date(Date.now() + 86_400_000).toISOString().replace('Z', '+00:00');
    sqlite.exec(`INSERT INTO auth_users (id, email, encrypted_password, created_at, updated_at) VALUES ('${UID}', 'member@example.test', 'x', '2026-12-01T00:00:00+00:00', '2026-12-01T00:00:00+00:00')`);
    sqlite.exec(`INSERT INTO auth_sessions (id, user_id, created_at, not_after) VALUES ('${SID}', '${UID}', '2026-12-01T00:00:00+00:00', '${later}')`);
    sqlite.exec(`INSERT INTO user_roles (user_id, role) VALUES ('${UID}', 'production_manager')`);
  }

  async function userToken(): Promise<string> {
    const iat = Math.floor(Date.now() / 1000);
    return (await signAccessToken(
      { sub: UID, email: 'member@example.test', sessionId: SID, appMetadata: {}, userMetadata: {}, amr: { method: 'password', timestamp: iat }, iat },
      { secret: SECRET, issuer: `${PROD}/auth/v1` },
    )).token;
  }

  function dataFetch(env: SiteDataEnv): typeof fetch {
    return createDataFetch({ handler: createSiteDataHandler(env), serviceKey: () => env.SUPABASE_SERVICE_ROLE_KEY }, async () => new Response('network', { status: 599 }));
  }

  it('/rest/v1 on the site DB: anonymous reads under the policies, the in-process key as the service principal', async () => {
    const ops = opsFake();
    const f = dataFetch(baseEnv({ DB: sqlite.d1, OPS: ops as unknown as SiteDataEnv['OPS'] }));
    const anon = await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/tenants?select=slug`, { headers: { apikey: 'microns-public-anon-key' } });
    expect(await anon.json()).toEqual([{ slug: 'micronshub' }]);
    expect((await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/tenders?select=id`, { headers: { apikey: 'microns-public-anon-key' } })).status).toBe(401);
    const service = await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/tenders?select=id`, { headers: { apikey: KEY, authorization: `Bearer ${KEY}` } });
    expect([service.status, await service.json()]).toEqual([200, []]);
    expect(ops.fetch).not.toHaveBeenCalled();
  });

  it('a user bearer without AUTH_JWT_SECRET is forwarded to ops on the public plane; with the secret it is verified here', async () => {
    seedUser();
    const token = await userToken();
    const ops = opsFake(() => Response.json([{ role: 'from-ops' }]));
    const remote = dataFetch(baseEnv({ DB: sqlite.d1, OPS: ops as unknown as SiteDataEnv['OPS'] }));
    const forwarded = await remote(`${INTERNAL_DATA_ORIGIN}/rest/v1/user_roles?select=role`, { headers: { apikey: KEY, authorization: `Bearer ${token}` } });
    expect(await forwarded.json()).toEqual([{ role: 'from-ops' }]);
    expect(ops.seen).toEqual([{ url: `${INTERNAL_DATA_ORIGIN}/rest/v1/user_roles?select=role`, method: 'GET', body: '', auth: `Bearer ${token}` }]);

    const ops2 = opsFake();
    const local = dataFetch(baseEnv({ DB: sqlite.d1, OPS: ops2 as unknown as SiteDataEnv['OPS'], AUTH_JWT_SECRET: SECRET }));
    const verified = await local(`${INTERNAL_DATA_ORIGIN}/rest/v1/user_roles?select=role`, { headers: { apikey: 'microns-public-anon-key', authorization: `Bearer ${token}` } });
    expect(await verified.json()).toEqual([{ role: 'production_manager' }]);
    const forged = await local(`${INTERNAL_DATA_ORIGIN}/rest/v1/user_roles?select=role`, { headers: { apikey: 'microns-public-anon-key', authorization: `Bearer ${tampered(token)}` } });
    expect([forged.status, ((await forged.json()) as { code: string }).code]).toEqual([401, 'PGRST301']);
    expect(ops2.fetch).not.toHaveBeenCalled();
  });

  it('every /auth/v1 request is forwarded to ops unchanged (also with the site secret); a throwing OPS is 503', async () => {
    const ops = opsFake(() => Response.json({ id: UID }));
    const f = dataFetch(baseEnv({ DB: sqlite.d1, OPS: ops as unknown as SiteDataEnv['OPS'], AUTH_JWT_SECRET: SECRET }));
    const user = await f(`${INTERNAL_DATA_ORIGIN}/auth/v1/user`, { headers: { apikey: KEY, authorization: 'Bearer a.b.c' } });
    expect(await user.json()).toEqual({ id: UID });
    expect(ops.seen.map((s) => [s.url, s.auth])).toEqual([[`${INTERNAL_DATA_ORIGIN}/auth/v1/user`, 'Bearer a.b.c']]);
    const broken = dataFetch(baseEnv({ OPS: opsFake(() => { throw new Error('down'); }) as unknown as SiteDataEnv['OPS'] }));
    const r = await broken(`${INTERNAL_DATA_ORIGIN}/auth/v1/user`, { headers: { authorization: 'Bearer a.b.c' } });
    expect([r.status, ((await r.json()) as { code: string }).code]).toEqual([503, 'unexpected_failure']);
  });

  it('public objects from STORAGE_FILES; tenant buckets of active tenants only; other storage calls 404', async () => {
    s3.seed('microns-storage', 'sitemaps/sitemap-complete.xml', '<urlset/>', { contentType: 'application/xml' });
    s3.seed('microns-storage', 'tenant-micronshub/logo/logo.png', 'png', { contentType: 'image/png' });
    s3.seed('microns-storage', 'tenant-sleepy/logo/logo.png', 'png', { contentType: 'image/png' });
    sqlite.exec("INSERT INTO tenants (id, slug, name, is_active) VALUES ('7c000000-0000-4000-8000-000000000001', 'sleepy', 'Sleepy', 0)");
    const f = dataFetch(baseEnv({ DB: sqlite.d1, STORAGE_FILES: s3.r2Binding('microns-storage') }));
    const sitemap = await f(`${INTERNAL_DATA_ORIGIN}/storage/v1/object/public/sitemaps/sitemap-complete.xml`);
    expect([sitemap.status, await sitemap.text(), sitemap.headers.get('x-content-type-options')]).toEqual([200, '<urlset/>', 'nosniff']);
    expect((await f(`${INTERNAL_DATA_ORIGIN}/storage/v1/object/public/tenant-micronshub/logo/logo.png`)).status).toBe(200);
    const inactive = await f(`${INTERNAL_DATA_ORIGIN}/storage/v1/object/public/tenant-sleepy/logo/logo.png`);
    expect([inactive.status, ((await inactive.json()) as { error: string }).error]).toEqual([404, 'Bucket not found']);
    expect((await f(`${INTERNAL_DATA_ORIGIN}/storage/v1/object/public/sitemaps/sitemap-complete.xml`, { method: 'POST', body: 'x' })).status).toBe(404);
    expect((await f(`${INTERNAL_DATA_ORIGIN}/storage/v1/object/rfq-files/a.pdf`)).status).toBe(404);
    expect((await f(`${INTERNAL_DATA_ORIGIN}/functions/v1/leads-api`)).status).toBe(404);
    const noStore = dataFetch(baseEnv({ DB: sqlite.d1 }));
    expect((await noStore(`${INTERNAL_DATA_ORIGIN}/storage/v1/object/public/sitemaps/sitemap-complete.xml`)).status).toBe(503);
  });

  it('every in-process request writes one line with surface, target, method, status and time; never a value', async () => {
    s3.seed('microns-storage', 'sitemaps/sitemap-private-name.xml', '<urlset/>', { contentType: 'application/xml' });
    const ops = opsFake(() => Response.json({ id: UID }));
    const f = dataFetch(baseEnv({ DB: sqlite.d1, OPS: ops as unknown as SiteDataEnv['OPS'], STORAGE_FILES: s3.r2Binding('microns-storage') }));
    await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/tenants?select=slug&slug=eq.private-slug`, { headers: { apikey: 'microns-public-anon-key', cookie: 'sb=cookie-value' } });
    await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/rpc/my_rfq_ids`, { method: 'POST', body: '{"p":"member@example.test"}', headers: { apikey: 'microns-public-anon-key', 'content-type': 'application/json' } });
    await f(`${INTERNAL_DATA_ORIGIN}/auth/v1/user`, { headers: { apikey: KEY, authorization: 'Bearer a.b.c' } });
    await f(`${INTERNAL_DATA_ORIGIN}/storage/v1/object/public/sitemaps/sitemap-private-name.xml`);
    await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/member%40example.test?select=id`, { headers: { apikey: 'microns-public-anon-key' } });
    const broken = dataFetch(baseEnv({ DB: sqlite.d1, OPS: opsFake(() => { throw new Error('down member@example.test'); }) as unknown as SiteDataEnv['OPS'] }));
    const r = await broken(`${INTERNAL_DATA_ORIGIN}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', body: '{"refresh_token":"r-value"}' });
    expect([r.status, ((await r.json()) as { code: string }).code]).toEqual([503, 'unexpected_failure']);
    expect(dataLines()).toEqual([
      '[microns-site] data rest tenants GET 200 <ms>',
      '[microns-site] data rest rpc/my_rfq_ids POST 404 <ms>',
      '[microns-site] data auth user GET 200 <ms>',
      '[microns-site] data storage object/public GET 200 <ms>',
      '[microns-site] data rest ? GET 404 <ms>',
      '[microns-site] data auth - - 503 <ms>',
    ]);
    expect(errors.filter((l) => l.startsWith('[microns-site] data '))).toHaveLength(1);
    expect([...logs, ...errors].join('\n')).not.toMatch(/private|example\.test|%40|cookie|a\.b\.c|r-value|microns-public-anon-key|z{44}|select=|grant_type/);
  });

  it('without DB: /rest/v1 answers 503 PGRST000 (never forwarded with the service marking)', async () => {
    const ops = opsFake();
    const f = dataFetch(baseEnv({ OPS: ops as unknown as SiteDataEnv['OPS'] }));
    const r = await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/tenders?select=id`, { headers: { apikey: KEY } });
    expect([r.status, ((await r.json()) as { code: string }).code]).toEqual([503, 'PGRST000']);
    expect(ops.fetch).not.toHaveBeenCalled();
  });
});
