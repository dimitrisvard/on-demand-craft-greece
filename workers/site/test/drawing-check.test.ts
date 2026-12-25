// /api/drawing-check on microns-site (roadmap WP 10.1): off = an unknown path; the checks before microns-ops, in order;
// nothing stored and nothing asked for a request that is refused.

import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECK_MAX_BYTES } from '../../shared/src/business/drawing-check';
import type { OpsCall } from '../../shared/src/http/rpc';
import { sample } from '../../shared/test/helpers/pictures';
import type { Env } from '../src/env';
import worker from '../src/index';
import { installUpstream, type Upstream } from './gate-support';
import { MemoryKV, TestContext } from './helpers/kv';

const BASE = 'https://www.micronshub.eu/api/drawing-check';
const SECRET = ['check', 'test', 'value'].join('-');
const IP = '203.0.113.9';
const OBJECT = 'drawing-check/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002.pdf';
const RESULT = { v: 1, token: 't', result: { is_drawing: true } };

let up: Upstream;
let kv: MemoryKV;
let calls: Array<{ action: string; body: Record<string, unknown>; headers: string[]; call: OpsCall }>;
let stored: Array<{ key: string; bytes: Uint8Array }>;
let limited: string[];
let logs: string[];
let answers: Record<string, () => Response>;
let limit: boolean;
let pdf: Uint8Array;

const env = (extra: Partial<Env> = {}): Env => ({
  SITE_ORIGIN: 'https://www.micronshub.eu', API_FORWARD_ORIGIN: 'https://forward.example.test', FLAGS: kv.asBinding(), TURNSTILE_SECRET_KEY: SECRET,
  API_RATE_LIMIT_MAIL: { limit: async ({ key }: { key: string }) => { limited.push(key); return { success: limit }; } },
  PRIVATE_FILES: { put: async (key: string, body: BodyInit) => { stored.push({ key, bytes: new Uint8Array(await new Response(body).arrayBuffer()) }); return { key }; } },
  OPS: { handle: async (request: Request, call: OpsCall) => { calls.push({ action: String(call.action), body: (await request.json()) as Record<string, unknown>, headers: [...request.headers.keys()], call }); return answers[String(call.action)](); } },
  ...extra,
} as unknown as Env);

const headersOf = (more: Record<string, string | null> = {}): Headers => {
  const h = new Headers({ Origin: 'https://www.micronshub.eu', 'Sec-Fetch-Site': 'same-origin', 'CF-Connecting-IP': IP, 'CF-IPCountry': 'DE', 'X-Turnstile-Token': 'token', Cookie: 'a=b', Authorization: 'Bearer x' });
  for (const [k, v] of Object.entries(more)) if (v === null) h.delete(k); else h.set(k, v);
  return h;
};
const upload = (bytes: Uint8Array = pdf, more: Record<string, string | null> = {}, query = '?lang=de', method = 'POST'): Request =>
  new Request(`${BASE}${query}`, { method, headers: headersOf({ 'Content-Length': String(bytes.byteLength), ...more }), ...(method === 'POST' ? { body: bytes as BodyInit } : {}) });
const mail = (body: unknown = { token: 't', email: 'a@example.com', marketing: false }): Request =>
  new Request(`${BASE}/mail`, { method: 'POST', headers: headersOf({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
const send = (request: Request, e = env()): Promise<Response> => worker.fetch(request, e, new TestContext() as unknown as ExecutionContext);
const code = async (r: Response): Promise<[number, unknown]> => [r.status, ((await r.json()) as { error?: unknown }).error];
const nothingHappened = (): void => {
  expect(calls).toEqual([]);
  expect(stored).toEqual([]);
};

beforeEach(async () => {
  up = await installUpstream();
  up.siteverify.answer = { success: true, action: 'drawing_check', hostname: 'www.micronshub.eu', challenge_ts: new Date().toISOString() };
  kv = new MemoryKV();
  [calls, stored, limited, logs, limit] = [[], [], [], [], true];
  answers = {
    begin: () => Response.json({ token: 'claim', object: OBJECT }), read: () => Response.json(RESULT), mail: () => Response.json({ ok: true }),
  };
  const doc = await PDFDocument.create();
  doc.addPage();
  pdf = await doc.save();
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('switched off', () => {
  it.each([['missing', null], ['off', '{"enabled":false}'], ['malformed', '{"enabled":"yes"}']])('flag %s: the same answer as an unknown path, nothing stored', async (_, flag) => {
    if (flag) kv.store.set('site.drawing_check', flag);
    for (const [make, path] of [[() => upload(), BASE], [() => upload(pdf, {}, '?lang=de', 'GET'), BASE], [() => upload(pdf, {}, '', 'OPTIONS'), BASE], [() => mail(), `${BASE}/mail`]] as const) {
      const mine = await send(make());
      const like = make();
      const other = await send(new Request(like.url.replace(path, 'https://www.micronshub.eu/api/no-such-path'), like));
      expect(mine.status).toBe(other.status);
      expect([...mine.headers]).toEqual([...other.headers]);
      expect(await mine.text()).toBe(await other.text());
    }
    nothingHappened();
    expect(up.siteverifyCalls).toEqual([]);
  });
});

describe('switched on', () => {
  beforeEach(() => { kv.store.set('site.drawing_check', JSON.stringify({ enabled: true, value: {} })); });

  it('checks the visitor, claims, stores under the name of microns-ops, reads', async () => {
    const r = await send(upload());
    expect([r.status, await r.json()]).toEqual([200, RESULT]);
    expect([...r.headers.keys()].filter((h) => h.startsWith('access-control'))).toEqual([]);
    expect(calls.map((c) => c.action)).toEqual(['begin', 'read']);
    expect(calls[0].body).toEqual({ lang: 'de', kind: 'pdf', file_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(calls[1].body).toEqual({ token: 'claim', stored: true });
    expect(calls[0].headers).toEqual(['content-type']);
    expect(calls[0].call).toMatchObject({ endpoint: 'drawing-check', principal: { class: 'ANON' }, drawingCheck: { country: 'DE' } });
    expect(JSON.stringify(calls)).not.toContain(IP);
    expect(stored).toEqual([{ key: OBJECT, bytes: pdf }]);
    expect(limited).toEqual([`drawing-check:${IP}`]);
  });

  it('a photo is stored without its hidden data', async () => {
    const photo = sample('jpeg');
    expect((await send(upload(photo))).status).toBe(200);
    expect(calls[0].body.kind).not.toBe('pdf');
    expect(stored[0].bytes.byteLength).toBeLessThanOrEqual(photo.byteLength);
  });

  it.each<[string, () => Request, number, string]>([
    ['GET', () => upload(pdf, {}, '?lang=de', 'GET'), 405, 'method_not_allowed'],
    ['no origin', () => upload(pdf, { Origin: null }), 403, 'forbidden'],
    ['another site', () => upload(pdf, { Origin: 'https://evil.example' }), 403, 'forbidden'],
    ['no robot check', () => upload(pdf, { 'X-Turnstile-Token': null }), 403, 'turnstile_missing'],
    ['an unknown language', () => upload(pdf, {}, '?lang=xx'), 400, 'invalid_request'],
    ['a declared size over the limit', () => upload(pdf, { 'Content-Length': String(CHECK_MAX_BYTES + 1) }), 413, 'payload_too_large'],
    ['more bytes than declared', () => upload(pdf, { 'Content-Length': '10' }), 400, 'invalid_request'],
    ['a page named like a drawing', () => upload(new TextEncoder().encode('<html>'), { 'Content-Type': 'application/pdf' }), 415, 'content_not_accepted'],
  ])('refuses %s before anything is stored or asked', async (_, make, status, error) => {
    const r = await send(make());
    const got = await code(r);
    expect(got[0]).toBe(status);
    if (error !== 'turnstile_missing') expect(got[1]).toBe(error);
    nothingHappened();
  });

  it('refuses when a safeguard is missing, also when the other gates only report', async () => {
    for (const missing of ['TURNSTILE_SECRET_KEY', 'API_RATE_LIMIT_MAIL', 'PRIVATE_FILES', 'OPS']) {
      expect(await code(await send(upload(), env({ [missing]: undefined, API_GATES_MODE: 'report' } as Partial<Env>))), missing).toEqual([503, 'unavailable']);
      expect((await send(mail(), env({ [missing]: undefined } as Partial<Env>))).status).toBe(503);
    }
    expect((await send(upload(pdf, { 'CF-Connecting-IP': null }))).status).toBe(503);
    nothingHappened();
  });

  it('refuses a token of another form, a failed check, and a check that does not answer', async () => {
    for (const verdict of [{ success: false }, { success: true, action: 'quote', hostname: 'www.micronshub.eu' }, { success: true, action: 'drawing_check', hostname: 'evil.example' }]) {
      up.siteverify.answer = { challenge_ts: new Date().toISOString(), ...verdict };
      expect((await send(upload())).status).toBe(403);
    }
    up.failures.push({ match: /siteverify/, failure: 'network' });
    expect((await send(upload())).status).toBe(503);
    nothingHappened();
  });

  it('too many in a short time: 429 before the robot check', async () => {
    limit = false;
    expect(await code(await send(upload()))).toEqual([429, 'rate_limited']);
    expect(up.siteverifyCalls).toEqual([]);
    nothingHappened();
  });

  it('a refusal of microns-ops reaches the visitor and nothing is stored', async () => {
    answers.begin = () => Response.json({ error: 'month_cap' }, { status: 503 });
    expect(await code(await send(upload()))).toEqual([503, 'month_cap']);
    expect(stored).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('a file that cannot be stored gives the claim back and is not read', async () => {
    answers.read = () => Response.json({ error: 'unavailable' }, { status: 503 });
    const r = await send(upload(), env({ PRIVATE_FILES: { put: async () => { throw new Error('r2'); } } } as unknown as Partial<Env>));
    expect(await code(r)).toEqual([503, 'unavailable']);
    expect(calls[1].body).toEqual({ token: 'claim', stored: false });
  });

  it('the mail: only its three fields go on, too long is refused', async () => {
    expect((await send(mail({ token: 't', email: 'a@example.com', marketing: true, lang: 'x', note: 'y' }))).status).toBe(200);
    expect(calls[0]).toMatchObject({ action: 'mail', body: { token: 't', email: 'a@example.com', marketing: true } });
    expect(Object.keys(calls[0].body)).toEqual(['token', 'email', 'marketing']);
    expect((await send(mail({ token: 'x'.repeat(3000) }))).status).toBe(413);
    expect(logs.join('\n')).not.toContain('a@example.com');
  });
});
