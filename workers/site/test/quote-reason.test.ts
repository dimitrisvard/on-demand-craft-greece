// /api/quote-reason/<token> on microns-site: passed on to microns-ops with the path, the method and the language only,
// answered as it comes back; the token never reaches the call record.
import { describe, expect, it, vi } from 'vitest';
import type { OpsCall } from '../../shared/src/http/rpc';
import { handleQuoteReason } from '../src/api/quote-reason';
import type { Env } from '../src/env';
import worker from '../src/index';
import { MemoryKV, TestContext } from './helpers/kv';

const URL_ = 'https://www.micronshub.eu/api/quote-reason/a.b.c?utm=x';

function setup(over: Record<string, unknown> = {}) {
  const seen: Array<{ request: Request; call: OpsCall }> = [];
  const handle = vi.fn(async (request: Request, call: OpsCall) => {
    seen.push({ request, call });
    return new Response('page', { status: 200, headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private, no-store' } });
  });
  const env = { FLAGS: new MemoryKV().asBinding(), SEO_CACHE: new MemoryKV().asBinding(), SITE_ORIGIN: 'https://www.micronshub.eu', PREVIEW_HOSTNAMES: '', API_RATE_LIMIT: { limit: async () => ({ success: true }) }, OPS: { handle }, ...over } as unknown as Env;
  return { env, seen };
}

describe('quote reason route', () => {
  it('passes GET and POST on without cookies, address or query, also through the Worker', async () => {
    const { env, seen } = setup();
    for (const method of ['GET', 'POST']) {
      const res = await worker.fetch(new Request(URL_, { method, headers: { 'accept-language': 'de', cookie: 'a=b', 'cf-connecting-ip': '192.0.2.1' } }), env, new TestContext().asContext());
      expect([res.status, await res.text()]).toEqual([200, 'page']);
    }
    expect(seen.map((s) => s.request.method)).toEqual(['GET', 'POST']);
    expect(seen[0].request.url).toBe('https://www.micronshub.eu/api/quote-reason/a.b.c');
    expect(Object.fromEntries(seen[0].request.headers)).toEqual({ 'accept-language': 'de' });
    expect(seen[0].call).toMatchObject({ endpoint: 'agent', action: 'quote-reason', principal: { class: 'ANON' } });
    expect(JSON.stringify(seen[0].call)).not.toContain('a.b.c');
  });

  it('429 when one address asks too often', async () => {
    const { env, seen } = setup({ API_RATE_LIMIT: { limit: async () => ({ success: false }) } });
    expect((await handleQuoteReason(new Request(URL_), env)).status).toBe(429);
    expect(seen).toEqual([]);
  });

  it('503 without microns-ops or when it fails', async () => {
    expect((await handleQuoteReason(new Request(URL_), setup({ OPS: undefined }).env)).status).toBe(503);
    expect((await handleQuoteReason(new Request(URL_), setup({ OPS: { handle: async () => { throw new Error('x'); } } }).env)).status).toBe(503);
  });
});
