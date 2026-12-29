// The call button on microns-site (src/call-offer.ts, src/api/call.ts, roadmap WP 5.2): off = every page and /api/call as before; on = the
// head tag, the contact page and the microphone header; the checks of POST /api/call before microns-ops.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGES } from '../../../middleware/types';
import { renderFirstHeader } from '../../../middleware/renderers/firstHeader';
import { localizedPath } from '../../../middleware/slugs';
import type { OpsCall } from '../../shared/src/http/rpc';
import { VOICE_OPENING } from '../../shared/src/flags/registry';
import { callHead, MICROPHONE_POLICY, readCallOffer } from '../src/call-offer';
import { ipKeyOf } from '../src/api/chat';
import type { Env } from '../src/env';
import worker from '../src/index';
import { SECURITY_HEADERS } from '../src/preview';
import { installUpstream, type Upstream } from './gate-support';
import { MemoryKV, TestContext } from './helpers/kv';
import { firstDiff, runWorker } from './helpers/seo-harness';

const NUMBER = '+441632960011'; // made up
const VOICE = { enabled: true, value: { number: '+302100000000', opening_text: VOICE_OPENING } };
const button = (value: Record<string, unknown> = {}, enabled = true) => ({ enabled, value: { number: '+44 1632 960011', answered_by: 'person', ways: ['browser'], ...value } });
const flagsOf = (call: unknown, voice: unknown = VOICE): MemoryKV => {
  const kv = new MemoryKV();
  if (call) kv.store.set('site.call_button', typeof call === 'string' ? call : JSON.stringify(call));
  if (voice) kv.store.set('agent.voice', JSON.stringify(voice));
  return kv;
};
let logs: string[];
beforeEach(() => {
  logs = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('pages', () => {
  const headers = (r: { headers: Array<[string, string]> }) => r.headers.filter(([k]) => k !== 'x-seo-ms' && k !== 'server-timing');

  it.each(['/en/contact', '/de', '/en/materials', '/en/blog'])('%s is the same byte for byte while the switch is off, broken or without a number', async (path) => {
    const plain = (await runWorker(path, { flags: new MemoryKV() })).outcome!;
    const failing = flagsOf(button());
    failing.failGet = true;
    for (const flags of [flagsOf(button({}, false)), flagsOf('{'), flagsOf(button({ number: '' })), flagsOf(button({ answered_by: 'assistant' }), null), failing]) {
      const other = (await runWorker(path, { flags })).outcome!;
      expect(firstDiff(other.body, plain.body)).toBeNull();
      expect(headers(other)).toEqual(headers(plain));
    }
    expect(plain.body).not.toContain('mh-call');
    expect(plain.headers.map(([k]) => k)).not.toContain('permissions-policy');
  });

  it('on: every page gets one head tag and the words of the button in the header, and nothing else', async () => {
    const plain = (await runWorker('/en/materials')).outcome!;
    const on = (await runWorker('/en/materials', { flags: flagsOf(button({ ways: [] })) })).outcome!;
    const tag = callHead({ number: NUMBER, display: '+44 1632 960011', answers: 'person', browser: false });
    expect(on.body.split(tag)).toHaveLength(2);
    const header = (call: boolean) => renderFirstHeader('en', { path: '/en/materials', call });
    expect(on.body.split(header(true))).toHaveLength(2);
    expect(firstDiff(on.body.replace(`${tag}  `, '').replace(header(true), header(false)), plain.body)).toBeNull();
    expect(on.headers.map(([k]) => k)).not.toContain('permissions-policy');
  });

  it.each(LANGUAGES)('the contact page in %s says who answers and shows the number', async (lang) => {
    const { body } = (await runWorker(localizedPath(lang, 'contact'), { flags: flagsOf(button({ answered_by: 'assistant', ways: [] })) })).outcome!;
    const block = body.slice(body.indexOf('<section id="direct">'), body.indexOf(`<a href="tel:${NUMBER}">+44 1632 960011</a>`));
    expect(block.length).toBeGreaterThan(20);
    expect(block).toMatch(/AI|KI|IA|MI|teko/);
    // no structured data with this number: FACTS.md has no line that allows it
    for (const [, json] of body.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) expect(json).not.toContain('1632');
  });

  it('the microphone is allowed for this site only, and only where a call from the browser is offered', async () => {
    const policy = async (flags: MemoryKV) => (await runWorker('/en/contact', { flags })).outcome!.headers.find(([k]) => k === 'permissions-policy')?.[1];
    expect(MICROPHONE_POLICY).toBe('camera=(), microphone=(self), geolocation=(), interest-cohort=()');
    expect(await policy(flagsOf(button()))).toBe(MICROPHONE_POLICY);
    expect(await policy(flagsOf(button({ ways: [] })))).toBeUndefined();
    expect(await policy(flagsOf(button(), { ...VOICE, enabled: false }))).toBeUndefined();
    expect(await policy(flagsOf(button(), null))).toBeUndefined();
    expect(Object.fromEntries(SECURITY_HEADERS)['Permissions-Policy']).toContain('microphone=()');
  });

  it('without a readable record of the assistant nothing is offered: its number must not be called a person', async () => {
    const offer = (voice: unknown) => readCallOffer({ FLAGS: flagsOf(button({ number: VOICE.value.number, ways: [] }), voice).asBinding(), SITE_ORIGIN: 'https://www.micronshub.eu', PREVIEW_HOSTNAMES: '' }, new URL('https://www.micronshub.eu/en'));
    expect(await offer(VOICE)).toMatchObject({ answers: 'assistant' });
    for (const voice of [null, 'x', { enabled: true }, { enabled: true, value: 'x' }, { ...VOICE, enabled: false }]) expect(await offer(voice), JSON.stringify(voice)).toBeNull();
  });

  it("not on a tenant's domain", async () => {
    const env = { FLAGS: flagsOf(button()).asBinding(), SITE_ORIGIN: 'https://www.micronshub.eu', PREVIEW_HOSTNAMES: '' };
    expect(await readCallOffer(env, new URL('https://www.micronshub.eu/en'))).toMatchObject({ number: NUMBER });
    expect(await readCallOffer(env, new URL('https://parts.example.com/en'))).toBeNull();
  });
});

describe('POST /api/call', () => {
  const URL_ = 'https://www.micronshub.eu/api/call';
  const FORWARD = 'https://forward.example.test';
  const SECRET = ['call', 'test', 'value'].join('-');
  const IP = '203.0.113.9';
  let up: Upstream;
  let kv: MemoryKV;
  let calls: Array<{ request: Request; call: OpsCall }>;
  let limited: string[];
  let answer: () => Response;

  const env = (extra: Partial<Env> = {}): Env => ({
    SITE_ORIGIN: 'https://www.micronshub.eu', API_FORWARD_ORIGIN: FORWARD, FLAGS: kv.asBinding(), TURNSTILE_SECRET_KEY: SECRET,
    API_RATE_LIMIT_MAIL: { limit: async ({ key }: { key: string }) => { limited.push(key); return { success: true }; } },
    OPS: { handle: async (request: Request, call: OpsCall) => { calls.push({ request, call }); return answer(); } },
    ...extra,
  } as unknown as Env);
  const post = (headers: Record<string, string | null> = {}, method = 'POST', url = URL_): Request => {
    const h = new Headers({ Origin: 'https://www.micronshub.eu', 'Sec-Fetch-Site': 'same-origin', 'CF-Connecting-IP': IP, 'X-Turnstile-Token': 'token', Cookie: 'a=b' });
    for (const [k, v] of Object.entries(headers)) if (v === null) h.delete(k); else h.set(k, v);
    return new Request(url, { method, headers: h });
  };
  const send = (request: Request, e = env()): Promise<Response> => worker.fetch(request, e, new TestContext() as unknown as ExecutionContext);
  const code = async (r: Response): Promise<[number, unknown]> => [r.status, ((await r.json()) as { error?: unknown }).error];

  beforeEach(async () => {
    up = await installUpstream();
    up.siteverify.answer = { success: true, action: 'call', hostname: 'www.micronshub.eu', challenge_ts: new Date().toISOString() };
    kv = flagsOf(button());
    calls = [];
    limited = [];
    answer = () => new Response('{"token":"t"}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  });

  it.each([['missing', null, VOICE], ['off', button({}, false), VOICE], ['malformed', '{', VOICE], ['number only', button({ ways: [] }), VOICE], ['assistant off', button(), { ...VOICE, enabled: false }]])(
    '%s: the same answer as an unknown path', async (_, call, voice) => {
      kv = flagsOf(call, voice);
      for (const method of ['POST', 'GET', 'OPTIONS']) {
        const [a, b] = [await send(post({}, method)), await send(post({}, method, 'https://www.micronshub.eu/api/no-such-path'))];
        expect([a.status, [...a.headers], await a.text()]).toEqual([b.status, [...b.headers], await b.text()]);
      }
      expect([calls, up.siteverifyCalls, limited]).toEqual([[], [], []]);
    });

  it('passes the request on after the robot check, with nothing but a keyed hash of the address', async () => {
    const r = await send(post());
    expect([r.status, await r.text(), r.headers.get('cache-control')]).toEqual([200, '{"token":"t"}', 'no-store']);
    expect([...r.headers.keys()].filter((h) => h.startsWith('access-control'))).toEqual([]);
    const [{ request, call }] = calls;
    expect([[...request.headers.keys()], await request.text()]).toEqual([[], '']);
    const day = new Date().toISOString().slice(0, 10);
    expect(call).toMatchObject({ endpoint: 'call', principal: { class: 'ANON' }, chat: { verified: true, ipKey: await ipKeyOf(SECRET, IP, day, 'call-ip') } });
    expect(call.chat?.ipKey).not.toBe(await ipKeyOf(SECRET, IP, day));
    expect(JSON.stringify(call) + logs.join('')).not.toContain(IP);
    expect(limited).toEqual([`call:${IP}`]);
  });

  it('refuses without a passed check for this action', async () => {
    for (const verdict of [{ success: false }, { success: true, action: 'chat', hostname: 'www.micronshub.eu' }, { success: true, action: 'call', hostname: 'evil.example' }]) {
      up.siteverify.answer = { challenge_ts: new Date().toISOString(), ...verdict };
      expect(await code(await send(post()))).toEqual([403, 'turnstile_failed']);
    }
    up.failures.push({ match: /siteverify/, failure: 'network' });
    expect(await code(await send(post(), env({ API_GATES_MODE: 'report' } as Partial<Env>)))).toEqual([503, 'turnstile_unavailable']);
    expect(calls).toEqual([]);
  });

  it('refuses another website, another method, too many requests, and everything while something is missing', async () => {
    for (const h of <Array<Record<string, string | null>>>[{ Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' }, { Origin: null }, { 'Sec-Fetch-Site': 'same-site' }]) expect(await code(await send(post(h)))).toEqual([403, 'forbidden']);
    expect((await send(post({}, 'GET'))).status).toBe(405);
    expect(await code(await send(post(), env({ API_RATE_LIMIT_MAIL: { limit: async () => ({ success: false }) } } as unknown as Partial<Env>)))).toEqual([429, 'rate_limited']);
    for (const missing of ['API_RATE_LIMIT_MAIL', 'TURNSTILE_SECRET_KEY', 'OPS'] as const) expect(await code(await send(post(), env({ [missing]: undefined })))).toEqual([503, 'unavailable']);
    expect((await send(post({ 'CF-Connecting-IP': null }))).status).toBe(503);
    expect(calls).toEqual([]);
    answer = () => { throw new Error('down'); };
    expect(await code(await send(post()))).toEqual([503, 'unavailable']);
  });

  it('microns-ops already reads it as off: the answer of an unknown path', async () => {
    answer = () => new Response('Not Found', { status: 404 });
    const siteverify = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => (String(url).startsWith(FORWARD) ? new Response('gone', { status: 404 }) : siteverify(url, init)));
    const r = await send(post());
    expect([r.status, await r.text()]).toEqual([404, 'gone']);
  });
});
