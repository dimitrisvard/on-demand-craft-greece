// /quote/shared on microns-site (flag portal.quote_share, roadmap WP 9.4): the 404 page while the flag is off, and the door to
// microns-ops while it is on: nothing of the visitor goes on, the token is in no call record and no log line.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpsCall } from '../../shared/src/http/rpc';
import type { Env } from '../src/env';
import worker from '../src/index';
import { MemoryKV, TestContext } from './helpers/kv';

const TOKEN = 'T'.repeat(43);
const URL_ = 'https://www.micronshub.eu/quote/shared?lang=de&utm_source=x';
const SHELL = '<!doctype html><html lang="en"><head><title>x</title></head><body><div id="root"></div></body></html>';
const lines: string[] = [];

beforeEach(() => {
  lines.length = 0;
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(' ')); });
});
afterEach(() => {
  vi.restoreAllMocks();
  expect(lines.join('\n')).not.toContain(TOKEN);
});

async function setup(on: boolean, over: Record<string, unknown> = {}, answer: () => Response = () => new Response('page', { headers: { 'X-Shared-Quote': '1', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' } })) {
  const seen: Array<{ request: Request; body: string; call: OpsCall }> = [];
  const flags = new MemoryKV();
  await flags.asBinding().put('portal.quote_share', JSON.stringify({ enabled: on, value: {}, rev: 1 }));
  const env = {
    FLAGS: flags.asBinding(), SEO_CACHE: new MemoryKV().asBinding(), SITE_ORIGIN: 'https://www.micronshub.eu', PREVIEW_HOSTNAMES: '', API_RATE_LIMIT: { limit: async () => ({ success: true }) },
    ASSETS: { fetch: async () => new Response(SHELL, { headers: { 'Content-Type': 'text/html' } }) },
    OPS: { handle: async (request: Request, call: OpsCall) => { seen.push({ request, body: await request.clone().text(), call }); return answer(); } }, ...over,
  } as unknown as Env;
  const go = (init: RequestInit = {}) => worker.fetch(new Request(URL_, init), env, new TestContext().asContext());
  return { go, seen };
}
const post = (headers: Record<string, string> = {}, body = TOKEN): RequestInit => ({ method: 'POST', body, headers: { 'Content-Type': 'text/plain', ...headers } });

describe('/quote/shared', () => {
  it('off: the English 404 page for every method, and ops is not asked', async () => {
    const { go, seen } = await setup(false);
    for (const init of [{}, { method: 'HEAD' }, post(), { method: 'PUT' }]) expect((await go(init)).status).toBe(404);
    const res = await go();
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(await res.text()).toContain('<html');
    expect(seen).toEqual([]);
  });

  it('on: passes the language and the token on, and nothing of the visitor', async () => {
    const { go, seen } = await setup(true);
    const headers = { cookie: 'a=b', authorization: 'Bearer x', 'cf-connecting-ip': '192.0.2.1', origin: 'https://www.micronshub.eu', 'sec-fetch-site': 'same-origin' };
    const res = await go({ headers });
    expect([res.status, res.headers.get('referrer-policy'), res.headers.get('cache-control')]).toEqual([200, 'no-referrer', 'private, no-store']);
    expect((await go(post(headers))).status).toBe(200);
    expect(seen.map((s) => [s.request.method, s.request.url, s.body, Object.fromEntries(s.request.headers)])).toEqual([
      ['GET', 'https://www.micronshub.eu/quote/shared?lang=de', '', {}], ['POST', 'https://www.micronshub.eu/quote/shared?lang=de', TOKEN, { 'content-type': 'text/plain' }],
    ]);
    expect(seen[1].call).toMatchObject({ action: 'quote-share', principal: { class: 'ANON' } });
    expect(JSON.stringify(seen.map((s) => s.call))).not.toContain(TOKEN);
  });

  it('refuses another site, a long body, other methods and too many requests', async () => {
    const { go, seen } = await setup(true);
    expect((await go(post({ origin: 'https://example.test' }))).status).toBe(400);
    expect((await go(post({ 'sec-fetch-site': 'cross-site' }))).status).toBe(400);
    expect((await go(post({}, 'x'.repeat(200)))).status).toBe(400);
    expect((await go({ method: 'DELETE' })).status).toBe(405);
    expect(seen).toEqual([]);
    const limited = await setup(true, { API_RATE_LIMIT: { limit: async () => ({ success: false }) } });
    const res = await limited.go(post());
    expect([res.status, res.headers.get('referrer-policy'), res.headers.get('x-robots-tag')]).toEqual([429, 'no-referrer', 'noindex']);
    expect(limited.seen).toEqual([]);
  });

  it('503 without ops, without a limiter or when ops fails; the 404 page when ops has the flag off already', async () => {
    for (const over of [{ OPS: undefined }, { API_RATE_LIMIT: undefined }, { OPS: { handle: async () => { throw new Error('x'); } } }]) expect((await (await setup(true, over)).go(post())).status).toBe(503);
    const off = await setup(true, {}, () => new Response(null, { status: 404 }));
    expect(await (await off.go()).text()).toContain('<html');
    const wrong = await setup(true, {}, () => new Response('invalid link', { status: 404, headers: { 'X-Shared-Quote': '1' } }));
    expect(await (await wrong.go(post())).text()).toBe('invalid link');
  });
});
