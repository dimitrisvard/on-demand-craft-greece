// /api/nda at the edge (src/nda.ts, roadmap WP 2.5): off unless the flag is on, who may post, the limits, the security
// check, and what ops gets to see.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpsCall } from '../../shared/src/http/rpc';
import type { Env } from '../src/env';
import { handleNda } from '../src/nda';

const calls: Array<{ request: Request; call: OpsCall }> = [];
let status: number;
let limited: Set<string>;
let on: string[];

const limiter = { limit: async ({ key }: { key: string }) => ({ success: !limited.has(key) }) };
const env = (o: Record<string, unknown> = {}) => ({
  API_RATE_LIMIT: limiter,
  API_RATE_LIMIT_MAIL: limiter,
  FLAGS: { get: async (keys: string[]) => new Map(keys.map((k) => [k, on.includes(k) ? '{"enabled":true,"value":{}}' : null])) },
  SITE_ORIGIN: 'https://www.micronshub.eu',
  PREVIEW_HOSTNAMES: '',
  OPS: { handle: async (request: Request, call: OpsCall) => { calls.push({ request, call }); return new Response('{"v":1}', { status }); } },
  ...o,
}) as unknown as Env;
const visit = (init: RequestInit = {}, e = env(), path = '/api/nda?lang=de') => {
  const url = new URL(`https://www.micronshub.eu${path}`);
  return handleNda(new Request(url, { ...init, headers: { 'CF-Connecting-IP': '203.0.113.9', ...(init.headers as Record<string, string>) } }), url, e);
};
const post = (headers: Record<string, string> = {}, body = '{"id":"x"}', e = env()) => visit({ method: 'POST', body, headers: { 'Content-Type': 'application/json', Origin: 'https://www.micronshub.eu', 'Sec-Fetch-Site': 'same-origin', ...headers } }, e);

beforeEach(() => {
  calls.length = 0;
  status = 200;
  limited = new Set();
  on = ['quote.nda'];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('/api/nda', () => {
  it('is answered as before while the flag is off or there is no text', async () => {
    on = [];
    expect([await visit(), await post()]).toEqual([null, null]);
    expect(calls).toEqual([]);
    on = ['quote.nda'];
    status = 404;
    expect(await visit()).toBeNull();
    expect((await post())?.status).toBe(503);
    expect(await visit({ method: 'DELETE' })).toBeNull();
  });

  it('asks ops as ANON without the session of the browser', async () => {
    expect((await visit({ headers: { Authorization: 'Bearer x' } }))?.status).toBe(200);
    expect((await post({ Authorization: 'Bearer x' }))?.status).toBe(200);
    expect(calls.map((c) => [c.call.functionUrl, c.call.principal])).toEqual([['/nda-public?lang=de', { class: 'ANON' }], ['/nda-public', { class: 'ANON' }]]);
    expect(calls.some((c) => c.request.headers.has('authorization') || c.request.headers.has('cookie'))).toBe(false);
    expect(await calls[1].request.text()).toBe('{"id":"x"}');
  });

  it('refuses a post from another site, one that is not JSON, a large one, and one over the limit', async () => {
    for (const h of [{ Origin: 'https://evil.test' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Content-Type': 'text/plain' }] as Array<Record<string, string>>) expect((await post(h))?.status).toBe(400);
    expect((await post({}, 'x'.repeat(8193)))?.status).toBe(400);
    limited.add('form:203.0.113.9');
    expect((await post())?.status).toBe(429);
    expect((await visit())?.status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it('a long body without a declared length is not kept: 400, and ops is not asked', async () => {
    let pulled = 0;
    const chunk = new Uint8Array(1024);
    const text = vi.spyOn(Request.prototype, 'text');
    const stream = new ReadableStream<Uint8Array>({ pull: (c) => { if (pulled++ < 200) c.enqueue(chunk); else c.close(); } });
    expect((await visit({ method: 'POST', body: stream, duplex: 'half', headers: { 'Content-Type': 'application/json' } } as RequestInit))?.status).toBe(400);
    expect(text).not.toHaveBeenCalled();
    // The limit counts bytes, not characters.
    expect((await post({}, 'é'.repeat(4097)))?.status).toBe(400);
    expect(calls).toEqual([]);
    expect((await post({}, 'é'.repeat(4096)))?.status).toBe(200);
  });

  it('without a limiter nothing is accepted', async () => {
    expect((await post({}, '{}', env({ API_RATE_LIMIT: undefined, API_RATE_LIMIT_MAIL: undefined })))?.status).toBe(503);
    expect(calls).toEqual([]);
  });

  it('while the security check is on, a post needs a valid token', async () => {
    on = ['quote.nda', 'quote.turnstile_enforce'];
    let result: Record<string, unknown> = { success: true, action: 'quote', hostname: 'www.micronshub.eu', challenge_ts: new Date().toISOString() };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json' } }));
    const e = env({ TURNSTILE_SECRET_KEY: 'turnstile-test-value' });
    expect((await post({}, '{}', e))?.status).toBe(403);
    expect((await post({ 'X-Turnstile-Token': 'tok' }, '{}', e))?.status).toBe(200);
    result = { success: false };
    expect((await post({ 'X-Turnstile-Token': 'tok' }, '{}', e))?.status).toBe(403);
    expect((await post({ 'X-Turnstile-Token': 'tok' }, '{}'))?.status).toBe(503);
    expect(calls).toHaveLength(1);
  });
});
