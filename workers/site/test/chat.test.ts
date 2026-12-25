// /api/chat on microns-site (src/api/chat.ts, roadmap WP 3.2): off = an unknown path; the checks before microns-ops.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpsCall } from '../../shared/src/http/rpc';
import { BODY_MAX_BYTES, ipKeyOf, networkOf } from '../src/api/chat';
import type { Env } from '../src/env';
import worker from '../src/index';
import { installUpstream, type Upstream } from './gate-support';
import { MemoryKV, TestContext } from './helpers/kv';

const URL_ = 'https://www.micronshub.eu/api/chat';
const FORWARD = 'https://forward.example.test';
const SECRET = ['chat', 'test', 'value'].join('-');
const IP = '203.0.113.9';
const BODY = { message: 'How thin can a wall be?', lang: 'en', page: '/en/blog/walls' };

let up: Upstream;
let kv: MemoryKV;
let calls: Array<{ request: Request; body: string; call: OpsCall }>;
let limited: string[];
let logs: string[];
let answer: () => Response;

const env = (extra: Partial<Env> = {}): Env => ({
  SITE_ORIGIN: 'https://www.micronshub.eu',
  API_FORWARD_ORIGIN: FORWARD,
  FLAGS: kv.asBinding(),
  TURNSTILE_SECRET_KEY: SECRET,
  API_RATE_LIMIT_MAIL: { limit: async ({ key }: { key: string }) => { limited.push(key); return { success: true }; } },
  OPS: { handle: async (request: Request, call: OpsCall) => { calls.push({ request, body: await request.text(), call }); return answer(); } },
  ...extra,
} as unknown as Env);

const post = (body: unknown = BODY, headers: Record<string, string | null> = {}, method = 'POST'): Request => {
  const h = new Headers({ 'Content-Type': 'application/json', Origin: 'https://www.micronshub.eu', 'Sec-Fetch-Site': 'same-origin', 'CF-Connecting-IP': IP, 'X-Turnstile-Token': 'token', Cookie: 'a=b', Authorization: 'Bearer x' });
  for (const [k, v] of Object.entries(headers)) if (v === null) h.delete(k); else h.set(k, v);
  return new Request(URL_, { method, headers: h, ...(method === 'GET' || method === 'HEAD' ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
};
const send = (request: Request, e = env()): Promise<Response> => worker.fetch(request, e, new TestContext() as unknown as ExecutionContext);
const on = (): void => { kv.store.set('agent.chat', JSON.stringify({ enabled: true, value: { pages: 'all' } })); };
const code = async (r: Response): Promise<[number, unknown]> => [r.status, ((await r.json()) as { error?: unknown }).error];

beforeEach(async () => {
  up = await installUpstream();
  up.siteverify.answer = { success: true, action: 'chat', hostname: 'www.micronshub.eu', challenge_ts: new Date().toISOString() };
  kv = new MemoryKV();
  calls = [];
  limited = [];
  logs = [];
  answer = () => new Response('event: done\ndata: {}\n\n', { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' } });
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('switched off', () => {
  it.each([['missing', null], ['off', '{"enabled":false}'], ['malformed', '{"enabled":"yes"}']])('flag %s: the same answer as an unknown path', async (_, flag) => {
    if (flag) kv.store.set('agent.chat', flag);
    for (const method of ['POST', 'GET', 'OPTIONS']) {
      const chat = await send(post(BODY, {}, method));
      const other = await send(new Request('https://www.micronshub.eu/api/no-such-path', post(BODY, {}, method)));
      expect(chat.status).toBe(other.status);
      expect([...chat.headers]).toEqual([...other.headers]);
      expect(await chat.text()).toBe(await other.text());
    }
    expect(calls).toEqual([]);
    expect(up.siteverifyCalls).toEqual([]);
  });

  it('microns-ops already reads it as off: the answer of an unknown path, and the text stays here', async () => {
    on();
    answer = () => new Response('Not Found', { status: 404 });
    const upstream = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response('gone', { status: 404 }));
    const siteverify = globalThis.fetch;
    vi.stubGlobal('fetch', (url: RequestInfo | URL, init?: RequestInit) => (String(url).startsWith(FORWARD) ? upstream(url, init) : siteverify(url, init)));
    const r = await send(post());
    expect([r.status, await r.text()]).toEqual([404, 'gone']);
    expect(upstream.mock.calls[0][1]?.body ?? null).toBeNull();
  });
});

describe('switched on', () => {
  beforeEach(on);

  it('passes a first message on after the robot check: body only, a keyed hash instead of the address', async () => {
    const r = await send(post());
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('event: done\ndata: {}\n\n');
    expect([...r.headers.keys()].filter((h) => h.startsWith('access-control'))).toEqual([]);
    expect(up.siteverifyCalls).toHaveLength(1);
    const [{ request, body, call }] = calls;
    expect([...request.headers.keys()]).toEqual(['content-type']);
    expect(JSON.parse(body)).toEqual(BODY);
    expect(call).toMatchObject({ endpoint: 'chat', principal: { class: 'ANON' }, chat: { verified: true } });
    expect(call.chat?.ipKey).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(call)).not.toContain(IP);
    expect(limited).toEqual([`chat:${IP}`]);
    expect(logs.join('\n')).not.toContain('wall');
  });

  it('a later message needs no new robot check and is not marked as verified', async () => {
    await send(post({ ...BODY, session: 'x' }, { 'X-Turnstile-Token': null }));
    expect(up.siteverifyCalls).toHaveLength(0);
    expect(calls[0].call.chat?.verified).toBe(false);
  });

  it.each([
    ['a failed check', { success: false }], ['another action', { success: true, action: 'quote', hostname: 'www.micronshub.eu' }], ['another host', { success: true, action: 'chat', hostname: 'evil.example' }],
  ])('refuses %s', async (_, verdict) => {
    up.siteverify.answer = { challenge_ts: new Date().toISOString(), ...verdict };
    expect(await code(await send(post()))).toEqual([403, 'turnstile_failed']);
    expect(await code(await send(post({ ...BODY, session: null })))).toEqual([403, 'turnstile_failed']);
    expect(calls).toEqual([]);
  });

  it('refuses when the robot check does not answer, also with the gates in report mode', async () => {
    up.failures.push({ match: /siteverify/, failure: 'network' });
    expect(await code(await send(post(), env({ API_GATES_MODE: 'report' } as Partial<Env>)))).toEqual([503, 'turnstile_unavailable']);
    expect(calls).toEqual([]);
  });

  it.each([
    ['another website', { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' }], ['no origin', { Origin: null }], ['an opaque origin', { Origin: 'null' }],
    ['a cross-site fetch', { 'Sec-Fetch-Site': 'cross-site' }],
  ])('refuses %s without any CORS grant', async (_, headers) => {
    const r = await send(post(BODY, headers));
    expect([...r.headers.keys()].filter((h) => h.startsWith('access-control'))).toEqual([]);
    expect(await code(r)).toEqual([403, 'forbidden']);
    expect(calls).toEqual([]);
    const allow = await send(post(BODY, headers), env({ API_CORS_MODE: 'allowlist' } as Partial<Env>));
    expect(allow.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('answers a preflight and other methods with 405', async () => {
    for (const method of ['OPTIONS', 'HEAD', 'PUT', 'DELETE']) {
      const r = await send(post(BODY, {}, method));
      expect(r.status).toBe(405);
      expect(r.headers.get('access-control-allow-origin')).toBeNull();
    }
  });

  it('GET: hands the page over and nothing about the visitor; another website, a burst and a missing service are refused', async () => {
    const get = (headers: Record<string, string> = {}, e = env({ API_RATE_LIMIT_BULK: { limit: async ({ key }: { key: string }) => { limited.push(key); return { success: true }; } } } as unknown as Partial<Env>)) =>
      send(new Request(`${URL_}?page=%2Fen%2Fblog%2Fwalls&x=1`, { headers: { 'CF-Connecting-IP': IP, Cookie: 'a=b', ...headers } }), e);
    answer = () => new Response('{"v":1,"questions":["How thin?"]}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });
    const r = await get({ 'Sec-Fetch-Site': 'same-origin' });
    expect([r.status, await r.json(), r.headers.get('cache-control')]).toEqual([200, { v: 1, questions: ['How thin?'] }, 'public, max-age=300']);
    const [{ request, call }] = calls;
    expect([request.method, new URL(request.url).search, [...request.headers.keys()]]).toEqual(['GET', '?page=%2Fen%2Fblog%2Fwalls', []]);
    expect(call).toMatchObject({ endpoint: 'chat', action: 'get', principal: { class: 'ANON' } });
    expect(call.chat).toBeUndefined();
    expect(limited).toEqual([`chat-questions:${IP}`]);
    expect(up.siteverifyCalls).toHaveLength(0);
    calls = [];
    expect((await get({ 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect((await get({ Origin: 'https://evil.example' })).status).toBe(403);
    expect((await get({}, env({ API_RATE_LIMIT_BULK: { limit: async () => ({ success: false }) } } as unknown as Partial<Env>))).status).toBe(429);
    expect((await get({}, env())).status).toBe(503);
    expect(calls).toEqual([]);
  });

  it('refuses a form post, broken JSON and a long body', async () => {
    expect((await send(post(BODY, { 'Content-Type': 'text/plain' }))).status).toBe(400);
    expect((await send(post('{'))).status).toBe(400);
    expect((await send(post('[]'))).status).toBe(400);
    expect(await code(await send(post({ message: 'a'.repeat(BODY_MAX_BYTES) })))).toEqual([413, 'payload_too_large']);
    expect(calls).toEqual([]);
  });

  it('fails closed: burst limit reached, broken or missing; key, address or service missing; service down', async () => {
    const limiter = (limit: () => Promise<{ success: boolean }>) => env({ API_RATE_LIMIT_MAIL: { limit } } as unknown as Partial<Env>);
    expect(await code(await send(post(), limiter(async () => ({ success: false }))))).toEqual([429, 'rate_limited']);
    expect(await code(await send(post(), limiter(async () => { throw new Error('x'); })))).toEqual([503, 'unavailable']);
    for (const missing of ['API_RATE_LIMIT_MAIL', 'TURNSTILE_SECRET_KEY', 'OPS'] as const) expect(await code(await send(post(), env({ [missing]: undefined })))).toEqual([503, 'unavailable']);
    expect((await send(post(BODY, { 'CF-Connecting-IP': null }))).status).toBe(503);
    expect(calls).toEqual([]);
    answer = () => { throw new Error('How thin can a wall be?'); };
    expect(await code(await send(post()))).toEqual([503, 'unavailable']);
    expect(logs.join('\n')).not.toContain('wall');
  });
});

describe('address key', () => {
  it('counts an IPv6 visitor by its /64 network', () => {
    expect(networkOf('203.0.113.9')).toBe('203.0.113.9');
    expect(networkOf('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(networkOf('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64');
    expect(networkOf('2001:0DB8:0001:0002:b:c:d:e')).toBe('2001:db8:1:2::/64');
    expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
  });

  it('changes with the day and the key', async () => {
    const a = await ipKeyOf(SECRET, IP, '2026-12-24');
    expect(await ipKeyOf(SECRET, IP, '2026-12-24')).toBe(a);
    expect(await ipKeyOf(SECRET, IP, '2026-12-25')).not.toBe(a);
    expect(await ipKeyOf(`${SECRET}2`, IP, '2026-12-24')).not.toBe(a);
  });
});
