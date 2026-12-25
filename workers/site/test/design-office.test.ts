// POST /api/design-office on microns-site (roadmap WP 10.8): off = an unknown path; the checks before microns-ops, in order;
// what is handed over; and one answer for a stored application, a known address and a robot.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpsCall } from '../../shared/src/http/rpc';
import type { Env } from '../src/env';
import worker from '../src/index';
import { installUpstream, type Upstream } from './gate-support';
import { MemoryKV, TestContext } from './helpers/kv';

const URL_ = 'https://www.micronshub.eu/api/design-office';
const FORM = { company: 'Example Design', country: 'DE', contact: 'Ada Example', email: 'ada@example.test', website: '', message: 'Hello', language: 'de' };
const IP = '203.0.113.9';

let up: Upstream;
let kv: MemoryKV;
let calls: Array<{ body: string; headers: string[]; call: OpsCall }>;
let limited: string[];
let limit: boolean;
let logs: string[];
let answer: () => Response;

const env = (extra: Partial<Env> = {}): Env => ({
  SITE_ORIGIN: 'https://www.micronshub.eu', API_FORWARD_ORIGIN: 'https://forward.example.test', FLAGS: kv.asBinding(), TURNSTILE_SECRET_KEY: ['office', 'test', 'value'].join('-'),
  API_RATE_LIMIT_MAIL: { limit: async ({ key }: { key: string }) => { limited.push(key); return { success: limit }; } },
  OPS: { handle: async (request: Request, call: OpsCall) => { calls.push({ body: await request.text(), headers: [...request.headers.keys()], call }); return answer(); } },
  ...extra,
} as unknown as Env);
const request = (o: { body?: unknown; method?: string; headers?: Record<string, string | null>; url?: string } = {}): Request => {
  const headers = new Headers({ Origin: 'https://www.micronshub.eu', 'Sec-Fetch-Site': 'same-origin', 'CF-Connecting-IP': IP, 'X-Turnstile-Token': 'token', 'Content-Type': 'application/json', Cookie: 'a=b', Authorization: 'Bearer x' });
  for (const [k, v] of Object.entries(o.headers ?? {})) if (v === null) headers.delete(k); else headers.set(k, v);
  const method = o.method ?? 'POST';
  return new Request(o.url ?? URL_, { method, headers, ...(method === 'POST' ? { body: typeof o.body === 'string' ? o.body : JSON.stringify(o.body ?? FORM) } : {}) });
};
const send = (r: Request, e = env()): Promise<Response> => worker.fetch(r, e, new TestContext() as unknown as ExecutionContext);
const seen = async (r: Response): Promise<[number, unknown]> => [r.status, await r.json()];

beforeEach(async () => {
  up = await installUpstream();
  up.siteverify.answer = { success: true, action: 'design_office', hostname: 'www.micronshub.eu', challenge_ts: new Date().toISOString() };
  kv = new MemoryKV();
  kv.store.set('portal.design_office', '{"enabled":true,"value":{}}');
  [calls, limited, logs, limit] = [[], [], [], true];
  answer = () => Response.json({ ok: true });
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(logs.join('\n')).not.toMatch(/ada@|Example Design|203\.0\.113/);
});

it.each([['missing', null], ['off', '{"enabled":false}'], ['malformed', '{"enabled":"yes"}']])('flag %s: the same answer as an unknown path', async (_, flag) => {
  kv.store.clear();
  if (flag) kv.store.set('portal.design_office', flag);
  for (const method of ['POST', 'GET', 'OPTIONS']) {
    const [mine, other] = [await send(request({ method })), await send(request({ method, url: 'https://www.micronshub.eu/api/no-such-path' }))];
    expect(mine.status).toBe(other.status);
    expect([...mine.headers]).toEqual([...other.headers]);
    expect(await mine.text()).toBe(await other.text());
  }
  expect([calls, up.siteverifyCalls, limited]).toEqual([[], [], []]);
});

it('hands over the cleaned fields and a keyed hash of the visitor, no cookie, credential or address', async () => {
  const r = await send(request({ body: { ...FORM, status: 'approved', terms_note: 'x' } }));
  expect([r.headers.get('cache-control'), r.headers.get('x-robots-tag')]).toEqual(['no-store', 'noindex']);
  expect(await seen(r)).toEqual([200, { ok: true }]);
  expect(calls).toHaveLength(1);
  expect(JSON.parse(calls[0].body)).toEqual({ ...FORM, website: null });
  expect(calls[0].headers).toEqual(['content-type']);
  expect(calls[0].call).toMatchObject({ endpoint: 'design-office', principal: { class: 'ANON' }, chat: { ipKey: expect.stringMatching(/^[0-9a-f]{64}$/), verified: true } });
  expect(JSON.stringify(calls)).not.toContain(IP);
});

it('refuses in this order, and microns-ops hears of none of it', async () => {
  expect((await send(request({ method: 'GET' }))).status).toBe(405);
  for (const headers of [{ Origin: 'https://evil.example' }, { Origin: null }, { 'Sec-Fetch-Site': 'cross-site' }] as Array<Record<string, string | null>>) expect(await seen(await send(request({ headers })))).toEqual([403, { error: 'forbidden' }]);
  expect([limited, up.siteverifyCalls]).toEqual([[], []]);
  limit = false;
  expect(await seen(await send(request()))).toEqual([429, { error: 'rate_limited' }]);
  limit = true;
  up.siteverify.answer = { success: false };
  expect((await send(request())).status).toBe(403);
  // A token of another form of the site.
  up.siteverify.answer = { success: true, action: 'contact', hostname: 'www.micronshub.eu', challenge_ts: new Date().toISOString() };
  expect((await send(request())).status).toBe(403);
  expect((await send(request({ headers: { 'X-Turnstile-Token': null } }))).status).toBe(403);
  up.siteverify.answer = { success: true, action: 'design_office', hostname: 'www.micronshub.eu', challenge_ts: new Date().toISOString() };
  expect(await seen(await send(request({ body: 'x'.repeat(9000) })))).toEqual([413, { error: 'payload_too_large' }]);
  expect(await seen(await send(request({ body: '{' })))).toEqual([422, { error: 'invalid', fields: ['company', 'country', 'contact', 'email'] }]);
  expect(await seen(await send(request({ body: { ...FORM, email: 'x' } })))).toEqual([422, { error: 'invalid', fields: ['email'] }]);
  for (const missing of [{ OPS: undefined }, { TURNSTILE_SECRET_KEY: undefined }, { API_RATE_LIMIT_MAIL: undefined }]) expect((await send(request(), env(missing as Partial<Env>))).status).toBe(503);
  expect(calls).toEqual([]);
});

it('the hidden field: the normal answer, and nothing is handed over', async () => {
  const [robot, person] = [await send(request({ body: { ...FORM, second_contact: 'x' } })), await send(request())];
  expect([robot.status, [...robot.headers]]).toEqual([person.status, [...person.headers]]);
  expect(await robot.text()).toBe(await person.text());
  expect(calls).toHaveLength(1);
});

it('microns-ops failing: 503; reading the switch as off: the answer of an unknown path', async () => {
  answer = () => { throw new Error('ada@example.test'); };
  expect(await seen(await send(request()))).toEqual([503, { error: 'unavailable' }]);
  answer = () => new Response('Not Found', { status: 404 });
  const unknown = await send(request({ url: 'https://www.micronshub.eu/api/no-such-path' }));
  expect((await send(request())).status).toBe(unknown.status);
});
