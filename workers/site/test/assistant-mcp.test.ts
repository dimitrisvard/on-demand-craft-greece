// The public quote tool for AI assistants on microns-site (roadmap WP 9.2): off = two unknown addresses and the file
// /llms.txt; the protocol rules of the endpoint; nothing reaches microns-ops that is not a complete call of the one tool.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCapabilities } from '../../../middleware/capabilities';
import { buildLlmsTxt } from '../../../middleware/llms';
import type { OpsCall } from '../../shared/src/http/rpc';
import { LEGACY_VERSIONS, MCP_BODY_MAX } from '../src/api/assistant-mcp';
import type { Env } from '../src/env';
import worker from '../src/index';
import { installUpstream } from './gate-support';
import { MemoryKV, TestContext } from './helpers/kv';

const HOST = 'https://www.micronshub.eu';
const MCP = `${HOST}/api/assistants/mcp`;
const NOW = '2026-07-28';
const IP = '203.0.113.9';
const ASK = { email: 'anna@werk-beispiel.de', description: 'Bracket, 80 x 40 x 5 mm, two holes of 6 mm', quantity: 25 };
const FILE = 'the file of today';

let kv: MemoryKV;
let calls: Array<{ body: unknown; headers: string[]; call: OpsCall }>;
let answer: () => Response;
let allow: { bulk: boolean; calls: boolean };
let limited: string[];
let logs: string[];

const env = (extra: Partial<Env> = {}): Env => ({
  SITE_ORIGIN: HOST, API_FORWARD_ORIGIN: 'https://forward.example.test', FLAGS: kv.asBinding(), TURNSTILE_SECRET_KEY: ['a', 'test', 'value'].join('-'),
  ASSETS: { fetch: async (r: Request) => (new URL(r.url).pathname === '/llms.txt' ? new Response(FILE, { headers: { 'Content-Type': 'text/plain', ETag: '"1"' } }) : new Response('shell', { status: 404 })) },
  API_RATE_LIMIT_BULK: { limit: async ({ key }: { key: string }) => { limited.push(`bulk ${key}`); return { success: allow.bulk }; } },
  API_RATE_LIMIT: { limit: async ({ key }: { key: string }) => { limited.push(`call ${key}`); return { success: allow.calls }; } },
  OPS: { handle: async (request: Request, call: OpsCall) => { calls.push({ body: await request.json(), headers: [...request.headers.keys()], call }); return answer(); } },
  ...extra,
} as unknown as Env);
const fetchSite = (request: Request, e = env()): Promise<Response> => worker.fetch(request, e, new TestContext() as unknown as ExecutionContext);

const meta = { 'io.modelcontextprotocol/protocolVersion': NOW, 'io.modelcontextprotocol/clientCapabilities': {} };
type H = Record<string, string | null>;
function modern(method: string, params: Record<string, unknown> = {}, more: H = {}, id: unknown = 1): Request {
  const h = new Headers({ 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': NOW, 'Mcp-Method': method, 'CF-Connecting-IP': IP, Cookie: 'a=b', Authorization: 'Bearer x' });
  if (typeof params.name === 'string') h.set('Mcp-Name', params.name);
  for (const [k, v] of Object.entries(more)) if (v === null) h.delete(k); else h.set(k, v);
  return new Request(MCP, { method: 'POST', headers: h, body: JSON.stringify({ jsonrpc: '2.0', id, method, params: { _meta: meta, ...params } }) });
}
const raw = (body: string, more: H = {}): Request => new Request(modern('tools/list', {}, more), { body, method: 'POST' });
const legacy = (method: string, params?: unknown, more: H = {}): Request => raw(JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }), { 'MCP-Protocol-Version': '2025-11-25', 'Mcp-Method': null, ...more });
const call = (args: unknown = ASK, name = 'request_quote', more: H = {}): Request => modern('tools/call', { name, arguments: args }, more);
const read = async (r: Response) => ({ status: r.status, body: (await r.json()) as { id?: unknown; error?: { code: number; message: string; data?: unknown }; result?: Record<string, unknown> } });
const code = async (request: Request, e?: Env): Promise<[number, number | undefined]> => { const r = await read(await fetchSite(request, e)); return [r.status, r.body.error?.code]; };

beforeEach(async () => {
  await installUpstream();
  kv = new MemoryKV();
  [calls, limited, logs, allow] = [[], [], [], { bulk: true, calls: true }];
  answer = () => Response.json({ ok: true, request_number: 'RFQ-12012027-1' });
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('switched off', () => {
  it.each([['missing', null], ['off', '{"enabled":false}'], ['malformed', '{"enabled":"yes"}']])('flag %s: unknown addresses, and /llms.txt is the file', async (_, flag) => {
    if (flag) kv.store.set('site.ai_quote_tool', flag);
    const pairs: Array<[Request, string]> = [
      [call(), '/api/no-such-path'], [new Request(MCP), '/api/no-such-path'], [new Request(MCP, { method: 'DELETE' }), '/api/no-such-path'],
      [new Request(`${HOST}/capabilities.json`), '/no-such-file.json'], [new Request(`${HOST}/capabilities.json`, { method: 'HEAD' }), '/no-such-file.json'],
    ];
    for (const [request, path] of pairs) {
      const other = await fetchSite(new Request(`${HOST}${path}`, request.clone()));
      const mine = await fetchSite(request);
      expect(mine.status).toBe(other.status);
      expect([...mine.headers]).toEqual([...other.headers]);
      expect(await mine.text()).toBe(await other.text());
    }
    const llms = await fetchSite(new Request(`${HOST}/llms.txt`));
    expect([llms.headers.get('ETag'), await llms.text()]).toEqual(['"1"', FILE]);
    expect(calls).toEqual([]);
  });
});

describe('what may be read', () => {
  beforeEach(() => { kv.store.set('site.ai_quote_tool', '{"enabled":true,"value":{}}'); });

  it('/llms.txt is the file of today and one section more', async () => {
    const r = await fetchSite(new Request(`${HOST}/llms.txt`));
    const text = await r.text();
    expect(r.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    const [before, after] = text.split(/## For AI assistants[\s\S]*?\n\n(?=## )/);
    expect(before + after).toBe(buildLlmsTxt());
    expect(text).toContain(`${HOST}/capabilities.json`);
    expect(text).toContain(MCP);
  });

  it('/capabilities.json has confirmed facts only', async () => {
    const r = await fetchSite(new Request(`${HOST}/capabilities.json`));
    expect([r.status, r.headers.get('Content-Type'), r.headers.get('X-Robots-Tag')]).toEqual([200, expect.stringContaining('application/json'), 'noindex']);
    const text = await r.text();
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(buildCapabilities())));
    // no certificate, price, time, tolerance, size or number of anything
    const own = text.replace(/https?:\/\/[^"]+|\+30[\d ]+|"version":\s*1/g, '').replace(/3d-printing|3D printing/g, '');
    expect(own).not.toMatch(/\d/);
    expect(own).not.toMatch(/\bISO\b|certif|€|EUR\b|hour|days|within|tolerance|cheap|guarantee|supplier|network/i);
  });

  it('the pages it names exist', () => {
    const c = buildCapabilities();
    expect(c.services.map((s) => s.page.replace(HOST, ''))).toEqual(['/en/services/cnc-machining', '/en/services/sheet-metal', '/en/services/3d-printing', '/en/services/injection-molding', '/en/services/surface-finishes']);
    expect(c.request_a_quote.form).toBe(`${HOST}/en/quote`);
  });
});

describe('the endpoint', () => {
  beforeEach(() => { kv.store.set('site.ai_quote_tool', '{"enabled":true,"value":{}}'); });

  it('takes a call, passes on the five values and nothing of the caller, and returns the number', async () => {
    const r = await fetchSite(call({ ...ASK, material: 'steel' }));
    expect([...r.headers.keys()].filter((h) => h.startsWith('access-control') || h === 'mcp-session-id' || h === 'set-cookie')).toEqual([]);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    const { body } = await read(r);
    expect(body.result).toMatchObject({ resultType: 'complete', structuredContent: { request_number: 'RFQ-12012027-1', status: 'waiting_for_person' } });
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({ ...ASK, material: 'steel', file_url: null });
    expect(calls[0].headers).toEqual(['content-type']);
    expect(calls[0].call).toMatchObject({ endpoint: 'assistant-quote', principal: { class: 'ANON' }, assistantQuote: { ipKey: expect.stringMatching(/^[0-9a-f]{64}$/) } });
    expect(JSON.stringify([calls[0].call, logs])).not.toMatch(/203\.0\.113|anna/);
    expect(limited).toEqual([`bulk assistant-tool:${IP}`, `call assistant-tool:${IP}`]);
  });

  it('server/discover and tools/list of the newest revision', async () => {
    const d = (await read(await fetchSite(modern('server/discover')))).body.result!;
    expect(d).toMatchObject({ resultType: 'complete', supportedVersions: [NOW, ...LEGACY_VERSIONS], capabilities: { tools: {} }, cacheScope: 'public', ttlMs: expect.any(Number) });
    const l = (await read(await fetchSite(modern('tools/list')))).body.result!;
    expect((l.tools as Array<{ name: string }>).map((t) => t.name)).toEqual(['request_quote']);
    expect(l).toMatchObject({ resultType: 'complete', cacheScope: 'public', _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'microns-hub-quote' } } });
  });

  it('the handshake of the older revisions, without a session; an unknown one gets the newest of them', async () => {
    for (const [asked, got] of [['2025-06-18', '2025-06-18'], ['2025-11-25', '2025-11-25'], ['2025-03-26', '2025-11-25'], ['2099-01-01', '2025-11-25']]) {
      const r = await fetchSite(legacy('initialize', { protocolVersion: asked, capabilities: {}, clientInfo: { name: 'c', version: '1' } }, { 'MCP-Protocol-Version': null }));
      expect(r.headers.has('mcp-session-id')).toBe(false);
      expect((await read(r)).body.result).toMatchObject({ protocolVersion: got, capabilities: { tools: {} } });
    }
    expect((await read(await fetchSite(legacy('ping')))).body.result).toEqual({});
    expect(await code(legacy('resources/list'))).toEqual([200, -32601]);
    const done = await fetchSite(raw('{"jsonrpc":"2.0","method":"notifications/initialized"}', { 'MCP-Protocol-Version': '2025-11-25' }));
    expect([done.status, await done.text()]).toEqual([202, '']);
  });

  it.each<[string, () => Request, number, number]>([
    ['a name in the header that is not the one of the message', () => call(ASK, 'request_quote', { 'Mcp-Name': 'other' }), 400, -32020],
    ['no name header', () => call(ASK, 'request_quote', { 'Mcp-Name': null }), 400, -32020],
    ['another method in the header', () => modern('tools/list', {}, { 'Mcp-Method': 'tools/call' }), 400, -32020],
    ['another version in the header', () => modern('tools/list', {}, { 'MCP-Protocol-Version': '2025-11-25' }), 400, -32020],
    ['no version header', () => modern('tools/list', {}, { 'MCP-Protocol-Version': null }), 400, -32020],
    ['no version at all', () => legacy('tools/list', undefined, { 'MCP-Protocol-Version': null }), 400, -32020],
    ['a message without its version', () => legacy('tools/list', undefined, { 'MCP-Protocol-Version': NOW }), 400, -32602],
    ['an unknown version', () => legacy('tools/list', undefined, { 'MCP-Protocol-Version': '2099-01-01' }), 400, -32022],
    ['no client capabilities', () => modern('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': NOW } }), 400, -32602],
    ['an unknown method', () => modern('resources/list'), 404, -32601],
    ['the handshake in the newest revision', () => modern('initialize'), 404, -32601],
    ['a batch', () => raw(JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'tools/list' }])), 400, -32600],
    ['no JSON', () => raw('{"jsonrpc":'), 400, -32700],
    ['no JSON-RPC', () => raw('{"id":1,"method":"tools/list"}'), 400, -32600],
    ['an answer instead of a question', () => raw('{"jsonrpc":"2.0","id":1,"result":{}}'), 400, -32600],
    ['a call without id', () => raw('{"jsonrpc":"2.0","method":"tools/call","params":{"name":"request_quote"}}'), 400, -32600],
    ['an id of null', () => modern('tools/list', {}, {}, null), 400, -32600],
    ['a body that is too long', () => raw(JSON.stringify({ x: 'a'.repeat(MCP_BODY_MAX) })), 413, -32600],
    ['another content type', () => modern('tools/list', {}, { 'Content-Type': 'text/plain' }), 415, -32600],
    ['GET', () => new Request(MCP, { headers: { 'CF-Connecting-IP': IP } }), 405, -32601],
    ['DELETE', () => new Request(MCP, { method: 'DELETE' }), 405, -32601],
    ['OPTIONS', () => new Request(MCP, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), 405, -32601],
  ])('refuses %s', async (_, make, status, error) => {
    expect(await code(make())).toEqual([status, error]);
    expect(calls).toEqual([]);
  });

  it('refuses a page of another site by its Origin; a name written in base64 is read', async () => {
    for (const origin of ['https://evil.example', 'null']) expect((await fetchSite(call(ASK, 'request_quote', { Origin: origin }))).status).toBe(403);
    expect(calls).toEqual([]);
    expect((await fetchSite(call(ASK, 'request_quote', { Origin: HOST, 'Mcp-Name': `=?base64?${btoa('request_quote')}?=` }))).status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it('knows no tool of the staff, however it is asked', async () => {
    for (const name of ['mcp_status', 'list_rfqs', 'get_order', '__proto__', 'constructor', '', 'REQUEST_QUOTE']) {
      expect(await code(call({}, name)), name).toEqual([200, -32602]);
      expect(await code(legacy('tools/call', { name, arguments: {} })), name).toEqual([200, -32602]);
    }
    expect(calls).toEqual([]);
  });

  it('a wrong value: a result the assistant can act on, without the value, and nothing passed on', async () => {
    const { status, body } = await read(await fetchSite(call({ ...ASK, email: 'user@example.com', marketing_opt_in: true })));
    expect(status).toBe(200);
    expect(body.result).toMatchObject({ isError: true, content: [{ type: 'text', text: expect.stringMatching(/^Nothing was sent\. .*email: /) }] });
    expect(JSON.stringify(body)).not.toContain('user@example.com');
    expect(calls).toEqual([]);
  });

  it('too many: 429; a safeguard that is missing: 503', async () => {
    allow = { bulk: false, calls: true };
    expect(await code(modern('tools/list'))).toEqual([429, -32603]);
    allow = { bulk: true, calls: false };
    expect(await code(call())).toEqual([429, -32603]);
    allow = { bulk: true, calls: true };
    for (const name of ['TURNSTILE_SECRET_KEY', 'API_RATE_LIMIT', 'API_RATE_LIMIT_BULK', 'OPS']) expect(await code(call(), env({ [name]: undefined } as Partial<Env>)), name).toEqual([503, -32603]);
    expect(calls).toEqual([]);
  });

  it('answers of microns-ops: the limit names the form, a failure has no detail, off there is an unknown path', async () => {
    const text = async () => ((await read(await fetchSite(call()))).body.result?.content as Array<{ text: string }>)[0].text;
    answer = () => Response.json({ ok: false, reason: 'limit' });
    expect(await text()).toContain(`${HOST}/en/quote`);
    answer = () => new Response('stack trace of D1', { status: 503 });
    expect(await text()).toMatch(/^The request could not be stored/);
    answer = () => { throw new Error('D1 detail'); };
    const failed = await fetchSite(call());
    expect([failed.status, (await failed.text()).includes('D1')]).toEqual([503, false]);
    answer = () => new Response('Not Found', { status: 404 });
    const off = await fetchSite(call());
    const other = await fetchSite(new Request(`${HOST}/api/no-such-path`, call()));
    expect([off.status, await off.text()]).toEqual([other.status, await other.text()]);
  });
});
