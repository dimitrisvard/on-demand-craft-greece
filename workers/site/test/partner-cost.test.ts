// The partner cost page at the edge (src/partner-cost.ts, roadmap WP 4.1): which paths reach ops, as whom, the limits,
// and that every other path goes on as before.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpsCall } from '../../shared/src/http/rpc';
import type { Env } from '../src/env';
import worker from '../src/index';
import { handlePartnerCostPage, PARTNER_BODY_MAX_BYTES } from '../src/partner-cost';

const TOKEN = `${'0a'.repeat(16)}-${'A'.repeat(43)}`;
const calls: Array<{ request: Request; call: OpsCall }> = [];
let status: number;
let limited: Set<string>;
let error: ReturnType<typeof vi.spyOn>;

const limiter = { limit: async ({ key }: { key: string }) => ({ success: !limited.has(key) }) };
const env = (o: Record<string, unknown> = {}) =>
  ({
    API_RATE_LIMIT: limiter,
    API_RATE_LIMIT_BULK: limiter,
    OPS: {
      handle: async (request: Request, call: OpsCall) => {
        calls.push({ request, call });
        return new Response('page', { status });
      },
    },
    ...o,
  }) as unknown as Env;
const visit = (path: string, init: RequestInit = {}, e = env()) => {
  const url = new URL(`https://www.micronshub.eu${path}`);
  return handlePartnerCostPage(new Request(url, { ...init, headers: { 'CF-Connecting-IP': '203.0.113.9', ...(init.headers as Record<string, string>) } }), url, e);
};

beforeEach(() => {
  calls.length = 0;
  status = 200;
  limited = new Set();
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('partner cost page', () => {
  it('asks ops as ANON, without the session of the browser', async () => {
    const res = await visit(`/partner/cost/${TOKEN}?lang=el`, { headers: { Authorization: 'Bearer x', 'X-Test': '1' } });
    expect(await res?.text()).toBe('page');
    expect(calls[0].call).toMatchObject({ v: 1, endpoint: 'agent', action: 'partner-page', functionUrl: `/partner-cost-page/${TOKEN}?lang=el`, principal: { class: 'ANON' } });
    expect(new URL(calls[0].request.url).pathname).toBe(`/partner-cost-page/${TOKEN}`);
    expect(calls[0].request.headers.get('Authorization')).toBeNull();
    await visit(`/partner/cost/sample-${'b'.repeat(43)}/file/2`);
    expect(new URL(calls[1].request.url).pathname).toBe(`/partner-cost-page/sample-${'b'.repeat(43)}/file/2`);
  });

  it('hands the form over', async () => {
    status = 303;
    expect((await visit(`/partner/cost/${TOKEN}`, { method: 'POST', body: 'c_1_0=5' }))?.status).toBe(303);
    expect(await calls[0].request.text()).toBe('c_1_0=5');
  });

  it.each(['/partner', '/partner/cost', '/partner/cost/sample', `/partner/cost/${TOKEN}x`, `/partner/cost/${TOKEN}/`, `/partner/cost/${TOKEN}/file/x`, `/en/partner/cost/${TOKEN}`])('%s goes on as before and asks nobody', async (path) => {
    expect(await visit(path)).toBeNull();
    expect(calls).toEqual([]);
  });

  it('a signature ops did not make goes on as before; so does a missing binding', async () => {
    status = 404;
    expect(await visit(`/partner/cost/${TOKEN}`)).toBeNull();
    expect(await visit(`/partner/cost/${TOKEN}`, {}, env({ OPS: undefined }))).toBeNull();
    expect((await visit(`/partner/cost/${TOKEN}`, { method: 'POST', body: 'a=1' }))?.status).toBe(404);
  });

  it('limits pages and files apart, and the size of a form', async () => {
    limited.add('partner:203.0.113.9');
    const res = await visit(`/partner/cost/${TOKEN}`);
    expect([res?.status, res?.headers.get('X-Robots-Tag')]).toEqual([429, 'noindex']);
    expect((await visit(`/partner/cost/${TOKEN}/file/1`))?.status).toBe(200);
    limited.clear();
    expect((await visit(`/partner/cost/${TOKEN}`, { method: 'POST', body: 'x'.repeat(PARTNER_BODY_MAX_BYTES + 1) }))?.status).toBe(413);
  });

  it('a connection lost while the form is sent answers 500; no log line of the whole Worker has the token', async () => {
    const body = new ReadableStream({ pull: (c) => c.error(new Error('Network connection lost.')) });
    const request = new Request(`https://www.micronshub.eu/partner/cost/${TOKEN}`, { method: 'POST', body, duplex: 'half' } as RequestInit);
    const lines = (['log', 'warn'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const res = await worker.fetch(request, env(), { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);
    expect(res.status).toBe(500);
    expect(calls).toEqual([]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([error, ...lines].map((l) => l.mock.calls))).not.toContain(TOKEN);
  });

  it('a failure answers 500 and logs neither path nor token', async () => {
    const res = await visit(`/partner/cost/${TOKEN}`, {}, env({ OPS: { handle: async () => { throw new Error('down'); } } }));
    expect(res?.status).toBe(500);
    expect(JSON.stringify(error.mock.calls)).not.toContain(TOKEN);
  });
});
